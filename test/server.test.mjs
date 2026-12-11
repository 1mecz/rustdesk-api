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
const req = async (method, p, body, token) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j, text: t };
};
const post = (p, body, token) => req('POST', p, body, token);
const get = (p, token) => req('GET', p, undefined, token);
const admin = async (name, args, token) => post('/admin-api/' + name, { args }, token);
const ok = async (name, args, token) => {
  const r = await admin(name, args, token);
  assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.body)}`);
  return r.body;
};

try {
  assert.equal((await get('/admin-api/ping')).body.app, 'rdadmin');
  assert.equal((await admin('login', ['admin', 'spatne'])).status, 401);
  const tok = (await ok('login', ['admin', 'tajne123'])).token;
  assert.equal((await admin('listContacts', ['x'])).status, 401);

  // ---- books, tags, contacts in the admin ----
  const books = await ok('listBooks', [], tok);
  assert.equal(books.length, 1);
  const myBook = books[0];
  assert.ok(myBook.personal);
  await ok('saveTag', [myBook.id, { name: 'Rodina', color: '#ff0000' }], tok);
  await ok('saveContact', [myBook.id, { id: '111222333', alias: 'Táta', platform: 'Windows', tags: ['Rodina'], note: 'tajná poznámka', password: 'heslo-pc' }], tok);
  const listed = await ok('listContacts', [myBook.id], tok);
  assert.equal(listed[0].hasPassword, true);
  assert.equal(listed[0].password, undefined, 'password never sent to the admin page');

  // ---- RustDesk app: login, legacy book ----
  const C = await post('/api/login', { username: 'admin', password: 'tajne123', id: '999888777', uuid: 'abc', deviceInfo: { os: 'Windows', type: 'client', name: 'PC1' } });
  assert.ok(C.body.access_token, JSON.stringify(C.body));
  assert.equal(C.body.user.name, 'admin');
  const ctok = C.body.access_token;
  assert.ok((await post('/api/login', { username: 'admin', password: 'x' })).body.error.length > 0);
  assert.equal((await post('/api/currentUser', {}, ctok)).body.is_admin, true);
  const legacy = JSON.parse((await post('/api/ab/get', {}, ctok)).body.data);
  assert.deepEqual(legacy.tags, ['Rodina']);
  assert.equal(legacy.peers[0].alias, 'Táta');
  assert.equal(JSON.parse(legacy.tag_colors).Rodina, 0xffff0000);
  legacy.peers.push({ id: '444555666', alias: 'Nový z aplikace', tags: [], platform: 'Linux' });
  assert.equal((await post('/api/ab', { data: JSON.stringify(legacy) }, ctok)).status, 200);
  const afterLegacy = await ok('listContacts', [myBook.id], tok);
  assert.equal(afterLegacy.length, 2);
  assert.equal(afterLegacy.find((c) => c.id === '111222333').note, 'tajná poznámka', 'note kept after sync');

  // ---- RustDesk app: current address book API ----
  assert.equal((await post('/api/ab/settings', {}, ctok)).status, 200);
  const personal = (await post('/api/ab/personal', {}, ctok)).body;
  assert.equal(personal.guid, myBook.id);
  let peers = (await post(`/api/ab/peers?current=1&pageSize=100&ab=${personal.guid}`, {}, ctok)).body;
  assert.equal(peers.total, 2);
  const tata = peers.data.find((p) => p.id === '111222333');
  assert.equal(tata.password, undefined, 'personal book keeps no plain password for the app');
  const r1 = await post(`/api/ab/peer/add/${personal.guid}`, { id: '777000111', alias: 'Kancelář', tags: ['Rodina'], hash: 'abc=' }, ctok);
  assert.equal(r1.status, 200);
  assert.equal(r1.text, '', 'action answers are an empty body');
  assert.equal((await req('PUT', `/api/ab/peer/update/${personal.guid}`, { id: '777000111', alias: 'Kancelář 2' }, ctok)).status, 200);
  assert.equal((await post(`/api/ab/tag/add/${personal.guid}`, { name: 'Práce', color: 0xff00ff00 }, ctok)).status, 200);
  assert.equal((await req('PUT', `/api/ab/tag/rename/${personal.guid}`, { old: 'Rodina', new: 'Blízcí' }, ctok)).status, 200);
  const tags = (await post(`/api/ab/tags/${personal.guid}`, {}, ctok)).body;
  assert.deepEqual(tags.map((t) => t.name).sort(), ['Blízcí', 'Práce']);
  assert.equal(tags.find((t) => t.name === 'Práce').color, 0xff00ff00);
  assert.equal((await req('DELETE', `/api/ab/peer/${personal.guid}`, ['777000111'], ctok)).status, 200);
  peers = (await post(`/api/ab/peers?current=1&pageSize=100&ab=${personal.guid}`, {}, ctok)).body;
  assert.equal(peers.total, 2);
  assert.deepEqual(peers.data.find((p) => p.id === '111222333').tags, ['Blízcí']);

  // ---- users, groups, shared book with rules ----
  const gid = (await ok('saveGroup', [{ name: 'Kancelář', shared: false }], tok)).id;
  const jana = await ok('saveUser', [{ username: 'jana', password: 'jana1', name: 'Jana', groupId: gid }], tok);
  const petr = await ok('saveUser', [{ username: 'petr', password: 'petr1', name: 'Petr' }], tok);
  const work = (await ok('saveBook', [{ name: 'Práce' }], tok)).id;
  await ok('saveContact', [work, { id: '555666777', alias: 'Server', tags: [], password: 'srv-heslo' }], tok);
  await ok('saveShares', [work, [{ kind: 'group', id: gid, rule: 1 }, { kind: 'user', id: petr.id, rule: 2 }]], tok);
  assert.equal((await admin('saveShares', [myBook.id, [{ kind: 'user', id: petr.id, rule: 1 }]], tok)).status, 400, 'personal book is not shared');
  const jtok = (await ok('login', ['jana', 'jana1'])).token;
  assert.equal((await admin('listUsers', [], jtok)).status, 403);
  assert.equal((await admin('listContacts', [myBook.id], jtok)).status, 404, 'foreign book is invisible');
  const jBooks = await ok('listBooks', [], jtok);
  assert.equal(jBooks.find((b) => b.id === work).rule, 1);
  assert.equal((await admin('saveContact', [work, { id: '1', alias: 'x', tags: [] }], jtok)).status, 403, 'read-only share');
  const jApp = (await post('/api/login', { username: 'jana', password: 'jana1' })).body.access_token;
  const prof = (await post('/api/ab/shared/profiles?current=1&pageSize=100', {}, jApp)).body;
  assert.equal(prof.total, 1);
  assert.equal(prof.data[0].rule, 1);
  const shared = (await post(`/api/ab/peers?current=1&pageSize=100&ab=${work}`, {}, jApp)).body;
  assert.equal(shared.data[0].password, 'srv-heslo', 'shared books carry the password for the app');
  assert.equal((await post(`/api/ab/peer/add/${work}`, { id: '9' }, jApp)).status, 403);
  const pApp = (await post('/api/login', { username: 'petr', password: 'petr1' })).body.access_token;
  assert.equal((await post(`/api/ab/peer/add/${work}`, { id: '123123123', alias: 'Od Petra' }, pApp)).status, 200);
  assert.equal((await req('DELETE', `/api/ab/tag/${work}`, ['x'], pApp)).status, 403, 'deleting tags needs full control');
  assert.equal((await post(`/api/ab/peers?ab=${myBook.id}`, {}, pApp)).status, 404, 'foreign personal book is invisible');

  // ---- device reports, audit, remote disconnect ----
  const si = await post('/api/sysinfo', { id: '999888777', uuid: 'abc', hostname: 'PC1', username: 'tom', os: 'Windows 11', version: '1.3.6', 'preset-device-group-name': 'Firma' });
  assert.equal(si.body, 'SYSINFO_UPDATED');
  assert.equal((await post('/api/heartbeat', { id: '999888777', uuid: 'abc', ver: 1003006 })).status, 200);
  const devs = await ok('listDevices', [], tok);
  assert.equal(devs.length, 1);
  assert.equal(devs[0].hostname, 'PC1');
  assert.equal(devs[0].online, true);
  assert.equal(devs[0].groupName, 'Firma');
  const audit = (b) => post('/api/audit/conn', { id: '999888777', uuid: 'abc', ...b });
  const a1 = await audit({ action: 'new', conn_id: 7, ip: '10.0.0.5', session_id: 0, nonce: 'n1' });
  assert.equal(a1.status, 200);
  assert.equal(a1.text, '', 'audit answers with an empty body, otherwise RustDesk retries');
  await audit({ action: 'new', conn_id: 7, ip: '10.0.0.5', session_id: 0, nonce: 'n1' }); // retry of the same record
  await audit({ conn_id: 7, peer: ['123456789', 'Jana'], type: 0, session_id: 55, nonce: 'n2' });
  let conns = await ok('listConnLogs', [], tok);
  assert.equal(conns.length, 1, 'retried record stored once');
  assert.equal(conns[0].peerId, '123456789');
  assert.equal(conns[0].peerName, 'Jana');
  assert.equal(conns[0].hostname, 'PC1');
  await ok('disconnectConn', [conns[0].id], tok);
  const hb = await post('/api/heartbeat', { id: '999888777', uuid: 'abc', ver: 1003006, conns: [7] });
  assert.deepEqual(hb.body.disconnect, [7]);
  assert.equal((await post('/api/heartbeat', { id: '999888777', uuid: 'abc', conns: [7] })).body.disconnect, undefined, 'asked only once');
  await audit({ action: 'close', conn_id: 7, nonce: 'n3' });
  conns = await ok('listConnLogs', [], tok);
  assert.ok(conns[0].closedAt > 0);
  assert.equal((await post('/api/audit/file', { id: '999888777', peer_id: '123456789', type: 1, path: 'C:/x', is_file: true, info: JSON.stringify({ name: 'Jana', ip: '10.0.0.5', num: 1, files: [['a.txt', 10]] }), nonce: 'f1' })).text, '');
  assert.equal((await ok('listFileLogs', [], tok)).length, 1);
  const pl = (await get('/api/peers?current=1&pageSize=100', ctok)).body;
  assert.equal(pl.total, 1);

  // ---- share link for the web client ----
  const link = await ok('createShareLink', [{ bookId: work, contactId: '555666777', hours: 1, viewOnly: true }], tok);
  const sp = await ok('sharedPeer', [link.token]);
  assert.equal(sp.peer.id, '555666777');
  assert.equal(sp.peer.viewOnly, true);
  assert.equal((await admin('sharedPeer', ['neexistuje'])).status, 404);

  // ---- web client: remembered password, config ----
  const H = 'LXEWQrcmsEQBYnyp+6wy9chTD7GQPMTbAiWHF5IaSIE=';
  await ok('rememberPassword', [myBook.id, '444555666', H], tok);
  const cfg = await ok('webClientConfig', [], tok);
  assert.ok(cfg.books.find((b) => b.id === myBook.id).contacts.some((c) => c.id === '444555666' && c.hash === H));

  // ---- sessions + registration ----
  const sess = await ok('listSessions', [], tok);
  assert.ok(sess.length >= 3);
  assert.equal((await admin('register', [{ username: 'novak', password: 'novak123' }])).status, 403, 'registration off by default');
  const settings = await ok('getSettings', [], tok);
  await ok('saveSettings', [{ ...settings, allowRegister: true }], tok);
  const reg = await ok('register', [{ username: 'novak', password: 'novak123', name: 'Novák' }]);
  assert.ok(reg.token);
  assert.equal((await ok('listBooks', [], reg.token)).filter((b) => b.personal).length, 1);
  const jSess = (await ok('listSessions', [], jtok)).find((s) => s.client !== 'app');
  await ok('revokeSession', [jSess.id], jtok);
  assert.equal((await admin('me', [], jtok)).status, 401, 'revoked session is gone');

  // ---- login options (no providers yet) ----
  assert.deepEqual((await get('/api/login-options')).body, []);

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

  // static files + SPA paths (needs `npm run build` first)
  if (fs.existsSync(new URL('../dist/index.html', import.meta.url))) {
    assert.equal((await fetch(base + '/login')).status, 200);
    assert.equal((await fetch(base + '/assets/app.js')).status, 200);
    assert.equal((await fetch(base + '/webclient/')).status, 200);
    assert.equal((await fetch(base + '/assets/webclient.js')).status, 200);
  }
  console.log('Všechny testy prošly.');
} finally {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
}
