// One-time codes (2FA) for the admin and the RustDesk app login, and backup / restore.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/server.mjs';
import { totpCode } from '../src/core.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
const execFileP = promisify(execFile);
const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rdotp-'));
const { server } = await createApp({ dataDir, adminPassword: 'tajne123', log: () => {} });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = async (p, body, token, raw) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: raw ?? JSON.stringify(body) });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j, headers: r.headers };
};
const admin = (name, args, token) => post('/admin-api/' + name, { args }, token);
const ok = async (name, args, token) => {
  const r = await admin(name, args, token);
  assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const step = () => Math.floor(Date.now() / 30000);

try {
  let tok = (await ok('login', ['admin', 'tajne123'])).token;

  // ---- 2FA in the admin ----
  const setup = await ok('otpSetup', [], tok);
  assert.match(setup.uri, /^otpauth:\/\/totp\/RustDesk%3Aadmin\?secret=[A-Z2-7]+/);
  assert.equal((await admin('otpEnable', ['000000'], tok)).status, 400, 'wrong first code');
  await ok('otpEnable', [totpCode(setup.secret, step() - 1)], tok);
  assert.equal((await ok('me', [], tok)).otp, true);
  const need = await admin('login', ['admin', 'tajne123']);
  assert.equal(need.status, 401);
  assert.equal(need.body.needOtp, true, 'password alone is not enough');
  assert.equal((await admin('login', ['admin', 'tajne123', 'web', '111111'])).status, 401);
  const used = totpCode(setup.secret, step());
  assert.ok((await ok('login', ['admin', 'tajne123', 'web', used])).token);
  assert.equal((await admin('login', ['admin', 'tajne123', 'web', used])).status, 401, 'a code works only once');
  assert.equal((await admin('login', ['admin', 'spatne', 'web', totpCode(setup.secret, step() + 1)])).status, 401, 'code does not replace the password');

  // ---- rescue from the shell: node server/cli.mjs (talks to the running server) ----
  assert.equal((await fetch(base + '/cli-api/users', { method: 'POST', headers: { 'X-Cli-Key': 'x'.repeat(64) } })).status, 404, 'wrong key');
  const cli = (...a) => execFileP(process.execPath, [path.join(appDir, 'server/cli.mjs'), ...a], { env: { ...process.env, DATA_DIR: dataDir, PORT: String(server.address().port), HOST: '127.0.0.1' } });
  assert.match((await cli('users')).stdout, /admin\s+správce\s+OTP zapnuté/);
  await assert.rejects(cli('otp-off', 'nikdo'), /neexistuje/);
  assert.match((await cli('otp-off', 'admin')).stdout, /vypnuté/);
  assert.ok((await ok('login', ['admin', 'tajne123'])).token, 'password alone works again');
  assert.match((await cli('password', 'admin', 'nove1234')).stdout, /nove1234/);
  assert.equal((await admin('login', ['admin', 'tajne123'])).status, 401);
  assert.ok((await ok('login', ['admin', 'nove1234'])).token);
  assert.match((await cli('password', 'admin', 'tajne123')).stdout, /tajne123/);
  // server stopped → edits data.json directly
  const offDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rdcli-'));
  fs.copyFileSync(path.join(dataDir, 'data.json'), path.join(offDir, 'data.json'));
  const offRun = await execFileP(process.execPath, [path.join(appDir, 'server/cli.mjs'), 'admin', 'admin'], { env: { ...process.env, DATA_DIR: offDir } });
  assert.match(offRun.stdout, /Server neběžel/);
  fs.rmSync(offDir, { recursive: true, force: true });
  tok = (await ok('login', ['admin', 'tajne123'])).token; // "password" signed the old sessions out

  // ---- 2FA in the RustDesk app: /api/login -> {type: email_check, tfa_type: tfa_check} -> {type: email_code} ----
  // (the app shows "bad response from server" for any top-level type other than access_token / email_check)
  await ok('saveUser', [{ username: 'petr', password: 'petr1234', name: 'Petr' }], tok);
  const ptok = (await ok('login', ['petr', 'petr1234'])).token;
  const ps = await ok('otpSetup', [], ptok);
  await ok('otpEnable', [totpCode(ps.secret, step() - 1)], ptok);
  const dev = { id: '123', uuid: 'u', autoLogin: true, deviceInfo: { os: 'linux', type: 'client', name: 'pc' } };
  const first = await post('/api/login', { username: 'petr', password: 'petr1234', type: 'account', ...dev });
  assert.equal(first.status, 200);
  assert.equal(first.body.type, 'email_check');
  assert.equal(first.body.tfa_type, 'tfa_check');
  assert.equal(typeof first.body.secret, 'string');
  assert.equal(first.body.user.name, 'petr');
  assert.ok(!first.body.access_token, 'no token before the code');
  const bad = await post('/api/login', { type: 'email_code', verificationCode: '000000', tfaCode: '000000', secret: first.body.secret, username: 'petr', ...dev });
  assert.equal(bad.status, 200);
  assert.match(bad.body.error, /kód/);
  const code = totpCode(ps.secret, step());
  const second = await post('/api/login', { type: 'email_code', verificationCode: code, tfaCode: code, secret: first.body.secret, username: 'petr', ...dev });
  assert.equal(second.status, 200);
  assert.equal(second.body.type, 'access_token', JSON.stringify(second.body));
  assert.ok(second.body.access_token);
  assert.equal(second.body.user.name, 'petr');
  const again = await post('/api/login', { type: 'email_code', verificationCode: code, tfaCode: code, secret: first.body.secret, username: 'petr', ...dev });
  assert.ok(again.body.error && !again.body.access_token, 'the secret works only once');
  const noSecret = await post('/api/login', { type: 'email_code', verificationCode: code, username: 'petr', ...dev });
  assert.ok(noSecret.body.error && !noSecret.body.access_token);
  // the admin can switch it off (lost phone)
  await ok('otpReset', [(await ok('listUsers', [], tok)).find((u) => u.username === 'petr').id], tok);
  assert.ok((await ok('login', ['petr', 'petr1234'])).token);
  assert.equal((await admin('otpReset', ['x'], ptok)).status, 403);

  // ---- backup & restore ----
  const book = (await ok('listBooks', [], tok)).find((b) => b.personal);
  await ok('saveContact', [book.id, { id: '111', alias: 'Před zálohou', tags: [] }], tok);
  const b = await ok('backupNow', [], tok);
  assert.match(b.name, /^rucni-.*\.json$/);
  const list = await ok('backupList', [], tok);
  assert.ok(list.list.some((x) => x.name === b.name && x.kind === 'manual'));
  assert.ok(list.list.some((x) => x.kind === 'auto'));
  const dl = await admin('backupDownload', [], tok);
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get('content-disposition'), /attachment/);
  assert.ok(Array.isArray(dl.body.users) && dl.body.users.length === 2);
  assert.equal((await admin('backupDownload', ['../data.json'], tok)).status, 404, 'no paths outside the backup folder');
  assert.equal((await admin('backupList', [], ptok)).status, 403, 'admins only');

  await ok('saveContact', [book.id, { id: '222', alias: 'Po záloze', tags: [] }], tok);
  await ok('backupRestore', [b.name], tok);
  let ids = (await ok('listContacts', [book.id], tok)).map((c) => c.id);
  assert.deepEqual(ids.sort(), ['111'], 'restored to the backup');
  assert.ok(fs.readdirSync(path.join(dataDir, 'backups')).some((f) => f.startsWith('pred-obnovou-')), 'state before restore kept');

  // upload: bad file refused, good file restores
  assert.equal((await post('/admin-api/restoreUpload', null, tok, 'nesmysl')).status, 400);
  assert.equal((await post('/admin-api/restoreUpload', null, tok, JSON.stringify({ users: [], books: [] }))).status, 400);
  await ok('saveContact', [book.id, { id: '333', alias: 'Znovu', tags: [] }], tok);
  assert.equal((await post('/admin-api/restoreUpload', null, tok, JSON.stringify(dl.body))).status, 200);
  ids = (await ok('listContacts', [book.id], tok)).map((c) => c.id);
  assert.deepEqual(ids.sort(), ['111']);
  await ok('backupDelete', [b.name], tok);
  assert.ok(!(await ok('backupList', [], tok)).list.some((x) => x.name === b.name));

  console.log('OTP a zálohy: testy prošly.');
} finally {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
}
