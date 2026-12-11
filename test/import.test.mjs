// Builds a small database in the lejianwen/rustdesk-api layout, uploads it through the admin API
// and checks that accounts, books, shares, devices, logins and history came over.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../server/server.mjs';
import { bcryptVerify } from '../server/bcrypt.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rdimport-test-'));
const dbFile = path.join(dir, 'rustdeskapi.db');
const { DatabaseSync } = await import('node:sqlite');

// bcrypt("stareheslo") made by python's bcrypt module; md5("md5heslo" + "rustdesk-api") = old format
const BC = '$2b$10$C1GLi4HwUqJP51cQ9PGdVufPXZeosPp9uQum4f5SIyK4K9NLnyp6e';
const MD5 = crypto.createHash('md5').update('md5heslorustdesk-api').digest('hex');
assert.ok(bcryptVerify('stareheslo', BC));
assert.ok(!bcryptVerify('jine', BC));
assert.ok(bcryptVerify('U*U', '$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW')); // OpenBSD test vector

{
  const db = new DatabaseSync(dbFile);
  const ts = 'created_at datetime, updated_at datetime';
  db.exec(`
CREATE TABLE users (id integer primary key, username text, email text, password text, nickname text, avatar text, group_id integer, is_admin numeric, status integer, remark text, ${ts});
CREATE TABLE groups (id integer primary key, name text, type integer, ${ts});
CREATE TABLE device_groups (id integer primary key, name text, ${ts});
CREATE TABLE address_books (row_id integer primary key, id text, username text, password text, hostname text, alias text, platform text, tags text, hash text, user_id integer, force_always_relay numeric, rdp_port text, rdp_username text, online numeric, login_name text, same_server numeric, collection_id integer, ${ts});
CREATE TABLE address_book_collections (id integer primary key, user_id integer, name text, ${ts});
CREATE TABLE address_book_collection_rules (id integer primary key, user_id integer, collection_id integer, rule integer, type integer, to_id integer, ${ts});
CREATE TABLE tags (id integer primary key, name text, user_id integer, color integer, collection_id integer, ${ts});
CREATE TABLE peers (row_id integer primary key, id text, cpu text, hostname text, memory text, os text, username text, uuid text, version text, user_id integer, last_online_time integer, last_online_ip text, group_id integer, alias text, ${ts});
CREATE TABLE user_tokens (id integer primary key, user_id integer, device_uuid text, device_id text, token text, expired_at integer, ${ts});
CREATE TABLE user_thirds (id integer primary key, user_id integer, open_id text, name text, username text, email text, verified_email numeric, picture text, union_id text, third_type text, oauth_type text, op text, ${ts});
CREATE TABLE oauths (id integer primary key, op text, oauth_type text, client_id text, client_secret text, auto_register numeric, scopes text, issuer text, pkce_enable numeric, pkce_method text, ${ts});
CREATE TABLE login_logs (id integer primary key, user_id integer, client text, device_id text, uuid text, ip text, type text, platform text, user_token_id integer, is_deleted integer, ${ts});
CREATE TABLE audit_conns (id integer primary key, action text, conn_id integer, peer_id text, from_peer text, from_name text, ip text, session_id text, type integer, uuid text, close_time integer, ${ts});
CREATE TABLE audit_files (id integer primary key, from_peer text, info text, is_file numeric, path text, peer_id text, type integer, uuid text, ip text, num integer, from_name text, ${ts});`);
  const t = '2025-03-04 10:20:30.123456789+01:00';
  const run = (sql, ...v) => db.prepare(sql).run(...v);
  run('INSERT INTO groups VALUES (1,?,1,?,?)', 'Výchozí', t, t);
  run('INSERT INTO groups VALUES (2,?,2,?,?)', 'Firma', t, t);
  run('INSERT INTO device_groups VALUES (1,?,?,?)', 'Kancelář', t, t);
  run('INSERT INTO users VALUES (1,?,?,?,?,?,1,1,1,?,?,?)', 'admin', 'a@example.com', BC, 'Starý admin', '', '', t, t);
  run('INSERT INTO users VALUES (2,?,?,?,?,?,2,0,1,?,?,?)', 'petr', 'p@example.com', MD5, 'Petr Novák', '', 'účetní', t, t);
  run('INSERT INTO users VALUES (3,?,?,?,?,?,2,0,2,?,?,?)', 'blok', '', BC, 'Zablokovaný', '', '', t, t);
  run('INSERT INTO tags VALUES (1,?,1,4294901760,0,?,?)', 'Rodina', t, t);
  run('INSERT INTO tags VALUES (2,?,1,4278255360,1,?,?)', 'Servery', t, t);
  run('INSERT INTO address_book_collections VALUES (1,1,?,?,?)', 'Firemní počítače', t, t);
  run('INSERT INTO address_book_collection_rules VALUES (1,1,1,2,2,2,?,?)', t, t); // group Firma: read/write
  run('INSERT INTO address_book_collection_rules VALUES (2,1,1,1,1,2,?,?)', t, t); // user petr: read
  const ab = 'INSERT INTO address_books (row_id,id,username,password,hostname,alias,platform,tags,hash,user_id,force_always_relay,rdp_port,rdp_username,online,login_name,same_server,collection_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,0,?,?,?)';
  run(ab, 1, '111222333', 'tata', '', 'TATA-PC', 'Táta', 'Windows', '["Rodina"]', 'LXEWQrcmsEQBYnyp+6wy9chTD7GQPMTbAiWHF5IaSIE=', 1, 0, '', '', '', 0, t, t);
  run(ab, 2, '555666777', 'root', 'srv-heslo', 'srv1', 'Server', 'Linux', '["Servery"]', '', 1, 1, '3389', 'admin', '', 1, t, t);
  run(ab, 3, '999000111', '', '', 'NTB', 'Notebook', '', '[]', '', 2, 0, '', '', '', 0, t, t);
  run('INSERT INTO peers VALUES (1,?,?,?,?,?,?,?,?,1,?,?,1,?,?,?)', '111222333', 'Intel i5', 'TATA-PC', '16GB', 'Windows 11', 'tata', 'dXVpZDE=', '1.3.9', 1741080000, '10.0.0.5', 'tátův počítač', t, t);
  run('INSERT INTO peers VALUES (2,?,?,?,?,?,?,?,?,2,?,?,0,?,?,?)', '999000111', '', 'NTB', '', 'Ubuntu 24.04', 'petr', 'dXVpZDI=', '1.4.0', 1741080000, '', '', t, t);
  run('INSERT INTO user_tokens VALUES (1,1,?,?,?,?,?,?)', 'dXVpZDE=', '111222333', 'stary-token-aplikace-123', Math.floor(Date.now() / 1000) + 86400 * 30, t, t);
  run('INSERT INTO user_tokens VALUES (2,1,?,?,?,?,?,?)', '', '', 'prosly-token', 1000, t, t);
  run('INSERT INTO oauths VALUES (1,?,?,?,?,1,?,?,1,?,?,?)', 'github', 'github', 'gh-client', 'gh-secret', '', '', 'S256', t, t);
  run('INSERT INTO user_thirds VALUES (1,1,?,?,?,?,1,?,?,?,?,?,?,?)', '424242', 'Admin', 'admin-gh', 'a@example.com', '', '', '', 'github', 'github', t, t);
  run('INSERT INTO login_logs VALUES (1,1,?,?,?,?,?,?,1,0,?,?)', 'app', '111222333', 'dXVpZDE=', '10.0.0.5', 'account', 'windows', t, t);
  run('INSERT INTO audit_conns VALUES (1,?,7,?,?,?,?,?,0,?,1741080100,?,?)', 'new', '111222333', '123123123', 'Petr', '10.0.0.9', '55', 'dXVpZDE=', t, t);
  run('INSERT INTO audit_files VALUES (1,?,?,1,?,?,1,?,?,1,?,?,?)', '123123123', JSON.stringify({ ip: '10.0.0.9', name: 'Petr', num: 1, files: [['a.txt', 10]] }), 'C:/a.txt', '111222333', 'dXVpZDE=', '10.0.0.9', 'Petr', t, t);
  db.close();
}

const dataDir = path.join(dir, 'data');
const { server } = await createApp({ dataDir, adminPassword: 'nove-heslo', log: () => {} });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const admin = async (name, args, token) => {
  const r = await fetch(base + '/admin-api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify({ args }) });
  return { status: r.status, body: await r.json() };
};
const upload = (buf, token) => fetch(base + '/admin-api/importLejianwen', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: buf });

try {
  const tok = (await admin('login', ['admin', 'nove-heslo'])).body.token;
  assert.equal((await upload(fs.readFileSync(dbFile))).status, 401);
  assert.equal((await upload(Buffer.from('to neni databaze'), tok)).status, 400);
  const r = await upload(fs.readFileSync(dbFile), tok);
  const stats = await r.json();
  assert.equal(r.status, 200, JSON.stringify(stats));
  assert.equal(stats.users, 2);
  assert.equal(stats.merged, 1);
  assert.equal(stats.tokens, 1, 'expired token skipped');

  // old passwords work (bcrypt and md5), the merged admin now uses the old password
  assert.equal((await admin('login', ['admin', 'nove-heslo'])).status, 401);
  const A = await admin('login', ['admin', 'stareheslo']);
  assert.equal(A.status, 200);
  const atok = A.body.token;
  const P = await admin('login', ['petr', 'md5heslo']);
  assert.equal(P.status, 200);
  assert.equal((await admin('login', ['blok', 'stareheslo'])).status, 403, 'disabled account stays disabled');
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'data.json'), 'utf8'));
  assert.ok(saved.users.find((u) => u.username === 'admin').password.startsWith('scrypt$'), 're-hashed after login');

  // books, tags, contacts, shares
  const books = (await admin('listBooks', [], atok)).body;
  const mine = books.find((b) => b.personal && b.mine);
  const firm = books.find((b) => b.name === 'Firemní počítače');
  assert.ok(firm && !firm.personal);
  const mc = (await admin('listContacts', [mine.id], atok)).body;
  assert.equal(mc[0].alias, 'Táta');
  assert.deepEqual(mc[0].tags, ['Rodina']);
  assert.equal(mine.tags.find((t) => t.name === 'Rodina').color, '#ff0000');
  assert.equal(firm.shares.length, 2);
  const pBooks = (await admin('listBooks', [], P.body.token)).body;
  assert.equal(pBooks.find((b) => b.id === firm.id).rule, 2, 'best of user (read) and group (read/write)');
  const cfg = (await admin('webClientConfig', [], P.body.token)).body;
  assert.equal(cfg.books.find((b) => b.id === firm.id).contacts[0].password, 'srv-heslo');

  // devices, groups
  const devs = (await admin('listDevices', [], atok)).body;
  const tata = devs.find((d) => d.id === '111222333');
  assert.equal(tata.hostname, 'TATA-PC');
  assert.equal(tata.groupName, 'Kancelář');
  const groups = (await admin('listGroups', [], atok)).body;
  assert.equal(groups.find((g) => g.name === 'Firma').shared, true);

  // the RustDesk app stays signed in with its old token
  const me = await fetch(base + '/api/currentUser', { method: 'POST', headers: { Authorization: 'Bearer stary-token-aplikace-123' } });
  assert.equal((await me.json()).name, 'admin');

  // provider + linked account, history
  assert.equal((await admin('listOauth', [], atok)).body[0].name, 'github');
  assert.equal((await admin('me', [], atok)).body.oauth[0].provider, 'github');
  const conns = (await admin('listConnLogs', [], atok)).body;
  assert.equal(conns[0].peerName, 'Petr');
  assert.equal((await admin('listFileLogs', [], atok)).body.length, 1);
  assert.ok((await admin('listLoginLogs', [], atok)).body.length >= 2);

  // importing twice does not duplicate contacts
  const again = await (await upload(fs.readFileSync(dbFile), atok)).json();
  assert.equal(again.contacts, 0);
  assert.equal(again.logs, 0, 'history not duplicated');
  assert.ok(fs.readdirSync(path.join(dataDir, 'backups')).some((f) => f.startsWith('pred-prevodem-')));
  console.log('Převod z rustdesk-api: testy prošly.');
} finally {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
}
