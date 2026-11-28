// Lossless PNG re-encoder for the dossier screenshots, standard library only.
//   node tools/pngopt.mjs <file.png> [...]
// Decodes an 8-bit RGB/RGBA PNG, then writes the same pixels back smaller: an indexed palette when the image
// holds 256 colours or fewer, else RGB; per-row filter chosen by least sum of absolute bytes; deflate level 9.
// Deterministic: the same pixels always give the same bytes.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync, crc32 } from 'node:zlib';

function chunks(buf) {
  const out = [];
  for (let i = 8; i < buf.length;) {
    const len = buf.readUInt32BE(i), type = buf.toString('latin1', i + 4, i + 8);
    out.push({ type, data: buf.subarray(i + 8, i + 8 + len) });
    i += 12 + len;
  }
  return out;
}
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
/** Undo the five PNG filters: raw scanlines -> pixel bytes. */
function unfilter(raw, w, h, bpp) {
  const stride = w * bpp, px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[row + x - bpp] : 0, b = y ? px[up + x] : 0, c = y && x >= bpp ? px[up + x - bpp] : 0, v = raw[src + x];
      px[row + x] = (f === 0 ? v : f === 1 ? v + a : f === 2 ? v + b : f === 3 ? v + ((a + b) >> 1) : v + paeth(a, b, c)) & 255;
    }
  }
  return px;
}
/** Filter each row five ways and keep the one with the least sum of absolute (signed) bytes. */
function refilter(px, w, h, bpp) {
  const stride = w * bpp, out = Buffer.alloc((stride + 1) * h), cand = Array.from({ length: 5 }, () => Buffer.alloc(stride));
  for (let y = 0; y < h; y++) {
    const row = y * stride, up = row - stride;
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      let s = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? px[row + x - bpp] : 0, b = y ? px[up + x] : 0, c = y && x >= bpp ? px[up + x - bpp] : 0, v = px[row + x];
        const o = (v - (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c))) & 255;
        cand[f][x] = o;
        s += o < 128 ? o : 256 - o;
      }
      if (s < bestSum) { bestSum = s; best = f; }
    }
    out[y * (stride + 1)] = best;
    cand[best].copy(out, y * (stride + 1) + 1);
  }
  return out;
}

/**
 * --quantize: lossy, for flat UI screenshots. Keep the 256 most frequent colours (ties by value) and move every
 * other pixel to its nearest kept colour in RGB. Flat fills keep their exact colour; only anti-aliased edges move.
 */
const QUANT = process.argv.includes('--quantize');
function quantize(src) {
  const freq = new Map();
  for (let i = 0; i < src.length; i += 3) { const k = src.readUIntBE(i, 3); freq.set(k, (freq.get(k) || 0) + 1); }
  const keep = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 256).map((e) => e[0]);
  const kr = keep.map((k) => [k >> 16, (k >> 8) & 255, k & 255]), memo = new Map();
  for (let i = 0; i < src.length; i += 3) {
    const k = src.readUIntBE(i, 3);
    let m = memo.get(k);
    if (m === undefined) {
      const r = k >> 16, g = (k >> 8) & 255, b = k & 255;
      let best = 0, bd = Infinity;
      kr.forEach((c, j) => { const d = 3 * (c[0] - r) ** 2 + 4 * (c[1] - g) ** 2 + 2 * (c[2] - b) ** 2; if (d < bd) { bd = d; best = j; } });
      m = keep[best];
      memo.set(k, m);
    }
    src.writeUIntBE(m, i, 3);
  }
}

for (const file of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
  const buf = readFileSync(file), cs = chunks(buf), ih = cs[0].data;
  const w = ih.readUInt32BE(0), h = ih.readUInt32BE(4), depth = ih[8], color = ih[9];
  if (depth !== 8 || (color !== 2 && color !== 6) || ih[12] !== 0) { process.stdout.write(`${file}: left as is (not 8-bit RGB/RGBA, non-interlaced)\n`); continue; }
  const bpp = color === 6 ? 4 : 3, px = unfilter(inflateSync(Buffer.concat(cs.filter((c) => c.type === 'IDAT').map((c) => c.data))), w, h, bpp);
  // RGB pixels (alpha dropped only when every pixel is opaque)
  const opaque = bpp === 3 || px.every((v, i) => i % 4 !== 3 || v === 255);
  let rgb = px;
  if (bpp === 4 && opaque) { rgb = Buffer.alloc(w * h * 3); for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; } }
  const n = bpp === 4 && !opaque ? 4 : 3, src = n === 4 ? px : rgb;
  const index = new Map();
  for (let i = 0; i < src.length && index.size <= 256; i += n) { const k = src.readUIntBE(i, n); if (!index.has(k)) index.set(k, index.size); }
  if (QUANT && n === 3 && index.size > 256) {
    quantize(src);
    index.clear();
    for (let i = 0; i < src.length; i += 3) { const k = src.readUIntBE(i, 3); if (!index.has(k)) index.set(k, index.size); }
  }
  let ihdr = Buffer.from(ih), idat, plte = null;
  if (n === 3 && index.size <= 256) {
    // indexed: palette sorted by colour value so the bytes do not depend on scan order
    const keys = [...index.keys()].sort((a, b) => a - b), at = new Map(keys.map((k, i) => [k, i]));
    plte = Buffer.alloc(keys.length * 3);
    keys.forEach((k, i) => plte.writeUIntBE(k, i * 3, 3));
    const ip = Buffer.alloc(w * h);
    for (let i = 0, j = 0; j < ip.length; i += 3, j++) ip[j] = at.get(src.readUIntBE(i, 3));
    ihdr[9] = 3;
    idat = deflateSync(refilter(ip, w, h, 1), { level: 9, memLevel: 9 });
  } else {
    ihdr[9] = n === 4 ? 6 : 2;
    idat = deflateSync(refilter(src, w, h, n), { level: 9, memLevel: 9 });
  }
  const outBuf = Buffer.concat([buf.subarray(0, 8), chunk('IHDR', ihdr), plte ? chunk('PLTE', plte) : Buffer.alloc(0), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
  if (outBuf.length < buf.length) writeFileSync(file, outBuf);
  process.stdout.write(`${file}: ${w}x${h}, ${index.size > 256 ? '>256' : index.size} colours, ${buf.length} -> ${Math.min(buf.length, outBuf.length)} bytes\n`);
}
