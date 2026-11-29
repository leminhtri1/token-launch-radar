// Preview a screenshot as the judge sees it: area-average down to 1024 px on the long side, standard library only.
//   node tools/down1024.mjs <in.png> <out.png>
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync, crc32 } from 'node:zlib';

const [inp, outp] = process.argv.slice(2), buf = readFileSync(inp), cs = [];
for (let i = 8; i < buf.length;) { const len = buf.readUInt32BE(i); cs.push({ type: buf.toString('latin1', i + 4, i + 8), data: buf.subarray(i + 8, i + 8 + len) }); i += 12 + len; }
const ih = cs[0].data, w = ih.readUInt32BE(0), h = ih.readUInt32BE(4), color = ih[9], bpp = { 2: 3, 6: 4, 3: 1 }[color];
const raw = inflateSync(Buffer.concat(cs.filter((c) => c.type === 'IDAT').map((c) => c.data))), stride = w * bpp, px = Buffer.alloc(stride * h);
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
for (let y = 0; y < h; y++) {
  const f = raw[y * (stride + 1)], s = y * (stride + 1) + 1, r = y * stride;
  for (let x = 0; x < stride; x++) {
    const a = x >= bpp ? px[r + x - bpp] : 0, b = y ? px[r - stride + x] : 0, c = y && x >= bpp ? px[r - stride + x - bpp] : 0, v = raw[s + x];
    px[r + x] = (f === 0 ? v : f === 1 ? v + a : f === 2 ? v + b : f === 3 ? v + ((a + b) >> 1) : v + paeth(a, b, c)) & 255;
  }
}
const pal = color === 3 ? cs.find((c) => c.type === 'PLTE').data : null;
const rgb = (x, y, k) => { const i = y * stride + x * bpp; return pal ? pal[px[i] * 3 + k] : px[i + k]; };
const sc = 1024 / Math.max(w, h), W = Math.round(w * sc), H = Math.round(h * sc), o = Buffer.alloc((W * 3 + 1) * H);
for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
  const x0 = X / sc, x1 = (X + 1) / sc, y0 = Y / sc, y1 = (Y + 1) / sc, acc = [0, 0, 0];
  let wt = 0;
  for (let y = Math.floor(y0); y < Math.ceil(y1); y++) for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
    const a = (Math.min(x + 1, x1) - Math.max(x, x0)) * (Math.min(y + 1, y1) - Math.max(y, y0));
    for (let k = 0; k < 3; k++) acc[k] += a * rgb(x, y, k);
    wt += a;
  }
  for (let k = 0; k < 3; k++) o[Y * (W * 3 + 1) + 1 + X * 3 + k] = Math.round(acc[k] / wt);
}
const chunk = (t, d) => { const hd = Buffer.alloc(8); hd.writeUInt32BE(d.length, 0); hd.write(t, 4, 'latin1'); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([hd.subarray(4), d])) >>> 0, 0); return Buffer.concat([hd, d, c]); };
const IH = Buffer.alloc(13); IH.writeUInt32BE(W, 0); IH.writeUInt32BE(H, 4); IH[8] = 8; IH[9] = 2;
writeFileSync(outp, Buffer.concat([buf.subarray(0, 8), chunk('IHDR', IH), chunk('IDAT', deflateSync(o)), chunk('IEND', Buffer.alloc(0))]));
