// Builds the static site into dist/: the admin (plain ES modules), the web client (one bundled file)
// and index.html copies at every path the site is opened on.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, 'src');
const out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'assets'), { recursive: true });
for (const f of fs.readdirSync(src)) {
  if (f === 'index.html' || fs.statSync(path.join(src, f)).isDirectory()) continue;
  fs.copyFileSync(path.join(src, f), path.join(out, 'assets', f));
}
const html = fs.readFileSync(path.join(src, 'index.html'));
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '404.html'), html);
for (const p of ['login', 'platform', 'features/copilot', 'lejianwen/rustdesk-api']) {
  fs.mkdirSync(path.join(out, p), { recursive: true });
  fs.writeFileSync(path.join(out, p, 'index.html'), html);
}

// web client
await build({
  entryPoints: [path.join(src, 'webclient', 'main.js')],
  outfile: path.join(out, 'assets', 'webclient.js'),
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2020'],
  legalComments: 'eof',
  logLevel: 'warning',
});
// QR code generator for the 2FA setup (loaded by the admin only when needed)
await build({
  entryPoints: [path.join(src, 'vendor', 'qr.js')],
  outfile: path.join(out, 'assets', 'qr.js'),
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2020'],
  legalComments: 'eof',
  logLevel: 'warning',
});
fs.mkdirSync(path.join(out, 'webclient'), { recursive: true });
fs.copyFileSync(path.join(src, 'webclient', 'index.html'), path.join(out, 'webclient', 'index.html'));
console.log('Hotovo: dist/');
