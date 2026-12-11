// Copies the admin into dist/ (static files). index.html is also placed at each extra path.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, 'src');
const out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'assets'), { recursive: true });
for (const f of fs.readdirSync(src)) {
  if (f === 'index.html') continue;
  fs.copyFileSync(path.join(src, f), path.join(out, 'assets', f));
}
const html = fs.readFileSync(path.join(src, 'index.html'));
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '404.html'), html);
for (const p of ['login', 'platform', 'features/copilot', 'lejianwen/rustdesk-api']) {
  fs.mkdirSync(path.join(out, p), { recursive: true });
  fs.writeFileSync(path.join(out, p, 'index.html'), html);
}
console.log('Hotovo: dist/');
