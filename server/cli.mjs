// Rescue commands for the server's owner, e.g. when the admin lost the phone with the OTP app:
//   docker compose exec admin node server/cli.mjs otp-off admin
//   node server/cli.mjs help
// When the server runs, the command goes to it (so nothing gets overwritten); when it is stopped, data.json is edited directly.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { migrateDb } from '../src/core.js';
import { hasher } from './server.mjs';
import { runCliCommand, CLI_HELP } from './cli-commands.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.DATA_DIR || path.resolve(here, '..', 'data'));
const port = Number(process.env.PORT || 21114);
const host = !process.env.HOST || process.env.HOST === '0.0.0.0' || process.env.HOST === '::' ? '127.0.0.1' : process.env.HOST;
const [cmd, ...args] = process.argv.slice(2);

if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
  console.log(CLI_HELP);
  process.exit(0);
}

const viaServer = (key) => new Promise((resolve, reject) => {
  const body = JSON.stringify({ args });
  const req = http.request({ host, port, path: '/cli-api/' + encodeURIComponent(cmd), method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Cli-Key': key }, timeout: 15000 }, (res) => {
    let raw = '';
    res.on('data', (c) => { raw += c; });
    res.on('end', () => {
      let j = {};
      try { j = JSON.parse(raw); } catch { /* not ours */ }
      if (res.statusCode === 200) resolve(j.text);
      else if (res.statusCode === 404) reject(Object.assign(new Error('Na portu ' + port + ' běží jiný server (nebo jiná složka s daty).'), { fatal: true }));
      else reject(Object.assign(new Error(j.error || 'Chyba ' + res.statusCode), { fatal: true }));
    });
  });
  req.on('timeout', () => req.destroy(new Error('Server neodpovídá.')));
  req.on('error', reject);
  req.end(body);
});

try {
  const keyFile = path.join(dataDir, '.cli-key');
  let text = null;
  if (fs.existsSync(keyFile)) {
    try {
      text = await viaServer(fs.readFileSync(keyFile, 'utf8').trim());
    } catch (e) {
      if (e.fatal) throw e; // the server answered with an error
      // not running → edit the data file below
    }
  }
  if (text == null) {
    const file = path.join(dataDir, 'data.json');
    if (!fs.existsSync(file)) throw new Error('Nenašel jsem data: ' + file + ' (nastavte DATA_DIR).');
    const db = JSON.parse(fs.readFileSync(file, 'utf8'));
    migrateDb(db);
    const r = await runCliCommand(db, hasher, cmd, args);
    if (r.changed) {
      fs.writeFileSync(file + '.tmp', JSON.stringify(db, null, 1));
      fs.renameSync(file + '.tmp', file);
    }
    text = r.text + (r.changed ? '\n(Server neběžel – změna je zapsaná přímo v datech.)' : '');
  }
  console.log(text);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
