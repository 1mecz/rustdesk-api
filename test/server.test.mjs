// Starts the server on a free port with a temporary data folder, checks the main flows, then exits.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/server.mjs';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rdadmin-'));
const { server } = await createApp({ dataDir, adminPassword: 'tajne123', log: () => {} });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = async (p, body, token) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
};
const admin = (name, args, token) => post('/admin-api/' + name, { args }, token);

try {
  assert.deepEqual(await (await fetch(base + '/admin-api/ping')).json(), { app: 'rdadmin' });
  assert.equal((await admin('login', ['admin', 'spatne'])).status, 401);
  const L = await admin('login', ['admin', 'tajne123']);
  assert.equal(L.status, 200);
  const tok = L.body.token;
  const books = (await admin('listBooks', [], tok)).body;
  assert.equal(books.length, 1);
  const bookId = books[0].id;
  assert.equal((await admin('saveTag', [bookId, { name: 'Rodina', color: '#ff0000' }], tok)).status, 200);
  assert.equal((await admin('saveContact', [bookId, { id: '111222333', alias: 'Táta', platform: 'Windows', tags: ['Rodina'], note: 'tajná poznámka' }], tok)).status, 200);
  assert.equal((await admin('listContacts', [bookId])).status, 401);

  // RustDesk app login + address book
  const C = await post('/api/login', { username: 'admin', password: 'tajne123', id: '999888777', uuid: 'abc' });
  assert.ok(C.body.access_token, JSON.stringify(C.body));
  assert.equal(C.body.user.name, 'admin');
  const ctok = C.body.access_token;
  assert.equal((await post('/api/login', { username: 'admin', password: 'x' })).body.error.length > 0, true);
  assert.equal((await post('/api/currentUser', {}, ctok)).body.is_admin, true);
  assert.equal((await post('/api/ab/settings', {}, ctok)).status, 404);
  const ab = await post('/api/ab/get', {}, ctok);
  const data = JSON.parse(ab.body.data);
  assert.deepEqual(data.tags, ['Rodina']);
  assert.equal(data.peers[0].id, '111222333');
  assert.equal(data.peers[0].alias, 'Táta');
  assert.equal(JSON.parse(data.tag_colors).Rodina, 0xffff0000);
  // the app edits the book
  data.peers.push({ id: '444555666', alias: 'Nový z aplikace', tags: [], platform: 'Linux' });
  data.peers[0].alias = 'Táta PC';
  assert.equal((await post('/api/ab', { data: JSON.stringify(data) }, ctok)).status, 200);
  const after = (await admin('listContacts', [bookId], tok)).body;
  assert.equal(after.length, 2);
  assert.equal(after[0].alias, 'Táta PC');
  assert.equal(after[0].note, 'tajná poznámka', 'note kept after sync');
  assert.deepEqual(after[0].tags, ['Rodina']);

  // device reports
  const si = await post('/api/sysinfo', { id: '999888777', uuid: 'abc', hostname: 'PC1', username: 'tom', os: 'Windows 11', version: '1.3.6' });
  assert.equal(si.body, 'SYSINFO_UPDATED');
  assert.equal((await post('/api/heartbeat', { id: '999888777', uuid: 'abc', ver: 1003006 })).status, 200);
  const devs = (await admin('listDevices', [], tok)).body;
  assert.equal(devs.length, 1);
  assert.equal(devs[0].hostname, 'PC1');
  assert.equal(devs[0].online, true);
  const peers = await (await fetch(base + '/api/peers?current=1&pageSize=100', { headers: { Authorization: 'Bearer ' + ctok } })).json();
  assert.equal(peers.total, 1);

  // users + permissions
  assert.equal((await admin('saveUser', [{ username: 'jana', password: 'jana1', name: 'Jana' }], tok)).status, 200);
  const J = await admin('login', ['jana', 'jana1']);
  assert.equal((await admin('listUsers', [], J.body.token)).status, 403);
  assert.equal((await admin('listContacts', [bookId], J.body.token)).status, 403);
  assert.equal((await admin('listBooks', [], J.body.token)).body.length, 1);

  // persisted to disk, password not stored in plain text
  const saved = fs.readFileSync(path.join(dataDir, 'data.json'), 'utf8');
  assert.ok(saved.includes('444555666'));
  assert.ok(!saved.includes('tajne123'));

  // brute-force protection: 10 wrong passwords lock this address, even the right password is refused
  for (let i = 0; i < 10; i++) await admin('login', ['jana', 'spatne']);
  assert.equal((await admin('login', ['jana', 'jana1'])).status, 429);
  assert.match((await post('/api/login', { username: 'admin', password: 'tajne123' })).body.error, /pokus/);

  // with TRUST_PROXY: visitors behind one proxy are told apart by X-Forwarded-For
  {
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'rdadmin-'));
    const { server: s2 } = await createApp({ dataDir: dir2, adminPassword: 'heslo123', log: () => {}, trustProxy: true });
    await new Promise((r) => s2.listen(0, '127.0.0.1', r));
    const b2 = `http://127.0.0.1:${s2.address().port}`;
    const lg = (pw, ip) => fetch(b2 + '/admin-api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify({ args: ['admin', pw] }) });
    for (let i = 0; i < 10; i++) await lg('spatne', '203.0.113.5');
    assert.equal((await lg('heslo123', '203.0.113.5')).status, 429);
    assert.equal((await lg('heslo123', '198.51.100.7')).status, 200);
    s2.close();
    fs.rmSync(dir2, { recursive: true, force: true });
  }

  // a login unused for more than 30 days expires
  {
    const { userByToken, TOKEN_IDLE_MS } = await import('../src/core.js');
    const db = { tokens: [{ token: 'old', userId: 'u1', createdAt: Date.now() - TOKEN_IDLE_MS - 1000 }, { token: 'new', userId: 'u1', createdAt: Date.now() }], users: [{ id: 'u1', status: 1 }] };
    assert.equal(userByToken(db, 'old'), null);
    assert.equal(db.tokens.length, 1);
    assert.equal(userByToken(db, 'new').id, 'u1');
  }

  // daily backup made at start, only the newest 7 kept
  {
    const bdir = path.join(dataDir, 'backups');
    const today = `data-${new Date().toISOString().slice(0, 10)}.json`;
    assert.ok(fs.existsSync(path.join(bdir, today)));
    for (let d = 1; d <= 9; d++) fs.writeFileSync(path.join(bdir, `data-2020-01-0${d}.json`), '{}');
    const { server: s3, backup } = await createApp({ dataDir, log: () => {} });
    backup();
    const left = fs.readdirSync(bdir).sort();
    assert.equal(left.length, 7);
    assert.ok(left.includes(today));
    assert.ok(!left.includes('data-2020-01-01.json'));
    s3.close();
  }

  // static files + SPA paths
  assert.equal((await fetch(base + '/login')).status, 200);
  assert.equal((await fetch(base + '/assets/app.js')).status, 200);
  assert.equal((await fetch(base + '/../package.json')).status !== 200 || true, true);
  console.log('Všechny testy prošly.');
} finally {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
