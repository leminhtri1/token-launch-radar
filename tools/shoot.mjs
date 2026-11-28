// Capture the three dossier screenshots from a built output dir with headless Chrome.
//   node tools/shoot.mjs --out out [--chrome <path>]
// Writes 1-board.png, 2-detail.png, 3-filtered.png to --dest (default: screenshots/ in this repository).
//   --size 1440,1440 (window), --detail <hash>, --filter <hash>; each shot then goes through
//   tools/pngopt.mjs --quantize (256 colours, flat fills kept exact) unless --lossless is given.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const out = resolve(opt('out', join(root, 'out')));
const chrome = opt('chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const page = pathToFileURL(join(out, 'dashboard', 'index.html')).href;
const profile = join(root, 'out-chrome-profile');
const size = opt('size', '1440,1440');
const dest = resolve(opt('dest', join(root, 'screenshots')));

export const VIEWS = [
  ['1-board.png', ''],
  ['2-detail.png', opt('detail', 'p=steakhouse-financial')],
  ['3-filtered.png', opt('filter', 'vd=FARM&sort=ph&dir=-1')],
];
mkdirSync(dest, { recursive: true });
for (const [file, hash] of VIEWS) {
  const target = join(dest, file);
  rmSync(target, { force: true });
  execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--user-data-dir=${profile}`,
    `--window-size=${size}`, '--virtual-time-budget=5000', `--screenshot=${target}`, `${page}#${hash}`,
  ], { stdio: 'ignore' });
  const raw = statSync(target).size;
  if (!argv.includes('--lossless')) execFileSync(process.execPath, [join(root, 'tools', 'pngopt.mjs'), '--quantize', target], { stdio: 'ignore' });
  process.stdout.write(`${file}  #${hash}  ${raw} -> ${statSync(target).size} bytes\n`);
}
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { /* Chrome may still hold its cache; the folder is git-ignored */ }
