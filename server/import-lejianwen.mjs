// Imports data from a lejianwen/rustdesk-api SQLite database (data/rustdeskapi.db) into this server.
// Used by the admin page "Převod ze starého serveru" and from the command line:
//   node server/import-lejianwen.mjs /path/to/rustdeskapi.db      (server must be stopped; DATA_DIR as for the server)
// Everything is added to the existing data: accounts with the same username are merged (their password,
// admin flag and contacts come from the old server), the rest is created new. Old passwords keep working.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { newId, migrateDb, argbToHex, platformFromOs } from '../src/core.js';

const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const time = (v) => {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
  const t = Date.parse(String(v).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/ ?([+-]\d\d:\d\d)$/, '$1'));
  return Number.isFinite(t) ? t : 0;
};
const json = (v, fallback) => { try { const x = JSON.parse(v); return x ?? fallback; } catch { return fallback; } };

async function openDb(file) {
  let sqlite;
  try { sqlite = await import('node:sqlite'); } catch { throw new Error('Tento Node.js neumí číst SQLite (potřeba verze 22.13 nebo novější).'); }
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
  if (!tables.has('users') || !tables.has('peers')) { db.close(); throw new Error('Soubor nevypadá jako databáze rustdesk-api (chybí tabulky users a peers).'); }
  const all = (t) => (tables.has(t) ? db.prepare(`SELECT * FROM "${t}"`).all() : []);
  return { all, close: () => db.close() };
}

export async function importLejianwen(db, file) {
  migrateDb(db);
  const src = await openDb(file);
  const n = { users: 0, merged: 0, groups: 0, deviceGroups: 0, books: 0, contacts: 0, tags: 0, devices: 0, tokens: 0, providers: 0, logs: 0 };
  try {
    // user groups
    const groupMap = new Map();
    for (const g of src.all('groups')) {
      const name = str(g.name, 60) || 'Skupina ' + g.id;
      let x = db.groups.find((y) => y.name.toLowerCase() === name.toLowerCase());
      if (!x) { x = { id: newId('g'), name, note: '', shared: Number(g.type) === 2, createdAt: time(g.created_at) || Date.now() }; db.groups.push(x); n.groups++; }
      groupMap.set(g.id, x.id);
    }
    const devGroupMap = new Map();
    for (const g of src.all('device_groups')) {
      const name = str(g.name, 60) || 'Skupina ' + g.id;
      let x = db.deviceGroups.find((y) => y.name.toLowerCase() === name.toLowerCase());
      if (!x) { x = { id: newId('dg'), name, note: '', createdAt: time(g.created_at) || Date.now() }; db.deviceGroups.push(x); n.deviceGroups++; }
      devGroupMap.set(g.id, x.id);
    }

    // users
    const userMap = new Map();
    for (const u of src.all('users')) {
      const username = str(u.username, 64);
      if (!username) continue;
      let x = db.users.find((y) => y.username.toLowerCase() === username.toLowerCase());
      if (x) n.merged++;
      else { x = { id: newId('u'), username, oauth: [], createdAt: time(u.created_at) || Date.now() }; db.users.push(x); n.users++; }
      x.name = str(u.nickname, 100) || x.name || username;
      x.email = str(u.email, 200) || x.email || '';
      if (u.password) x.password = String(u.password);
      x.isAdmin = !!x.isAdmin || !!Number(u.is_admin);
      x.status = Number(u.status) === 2 ? 0 : 1;
      x.note = str(u.remark, 300) || x.note || '';
      if (u.group_id && groupMap.has(u.group_id)) x.groupId = groupMap.get(u.group_id);
      x.oauth = Array.isArray(x.oauth) ? x.oauth : [];
      userMap.set(u.id, x);
    }
    migrateDb(db); // gives every new account its personal address book
    const personalOf = (user) => db.books.find((b) => b.ownerId === user.id && b.personal);

    // shared address books ("collections")
    const bookMap = new Map();
    for (const c of src.all('address_book_collections')) {
      const owner = userMap.get(c.user_id);
      if (!owner) continue;
      const name = str(c.name, 100) || 'Adresář';
      let b = db.books.find((x) => x.ownerId === owner.id && !x.personal && x.name === name);
      if (!b) {
        b = { id: newId('b'), name, ownerId: owner.id, personal: false, note: '', shares: [], tags: [], contacts: [], updatedAt: time(c.updated_at) || Date.now() };
        db.books.push(b);
        n.books++;
      }
      bookMap.set(c.id, b);
    }
    const bookFor = (userId, collectionId) => (Number(collectionId) ? bookMap.get(collectionId) : (userMap.get(userId) && personalOf(userMap.get(userId))));

    for (const t of src.all('tags')) {
      const b = bookFor(t.user_id, t.collection_id);
      const name = str(t.name, 40);
      if (!b || !name || b.tags.some((x) => x.name === name)) continue;
      b.tags.push({ name, color: t.color ? argbToHex(Number(t.color)) : '#3b82f6' });
      n.tags++;
    }
    for (const r of src.all('address_books')) {
      const b = bookFor(r.user_id, r.collection_id);
      const id = str(r.id, 40).replace(/\s+/g, '');
      if (!b || !id) continue;
      const tags = json(r.tags, []).map((t) => str(t, 40)).filter(Boolean);
      for (const t of tags) if (!b.tags.some((x) => x.name === t)) b.tags.push({ name: t, color: '#3b82f6' });
      const c = {
        id, alias: str(r.alias, 100), hostname: str(r.hostname, 100), username: str(r.username, 100), platform: str(r.platform, 40),
        tags, note: '', hash: b.personal ? str(r.hash, 200) : '', password: b.personal ? '' : str(r.password, 200),
        forceAlwaysRelay: Number(r.force_always_relay) ? 'true' : '', rdpPort: str(r.rdp_port, 20), rdpUsername: str(r.rdp_username, 100),
        createdAt: time(r.created_at) || Date.now(),
      };
      if (!b.personal && !c.password && r.hash) c.hash = str(r.hash, 200);
      const i = b.contacts.findIndex((x) => x.id === id);
      if (i >= 0) b.contacts[i] = { ...b.contacts[i], ...Object.fromEntries(Object.entries(c).filter(([, v]) => v !== '' && !(Array.isArray(v) && !v.length))) };
      else { b.contacts.push(c); n.contacts++; }
    }
    for (const r of src.all('address_book_collection_rules')) {
      const b = bookMap.get(r.collection_id);
      if (!b) continue;
      const kind = Number(r.type) === 2 ? 'group' : 'user';
      const to = kind === 'group' ? groupMap.get(r.to_id) : userMap.get(r.to_id)?.id;
      const rule = [1, 2, 3].includes(Number(r.rule)) ? Number(r.rule) : 1;
      if (!to || (kind === 'user' && to === b.ownerId) || b.shares.some((s) => s.kind === kind && s.id === to)) continue;
      b.shares.push({ kind, id: to, rule });
    }

    // devices
    for (const p of src.all('peers')) {
      const id = str(p.id, 40);
      if (!id) continue;
      let d = db.devices.find((x) => x.id === id);
      if (!d) { d = { id, uuid: '', hostname: '', username: '', os: '', version: '', cpu: '', memory: '', note: '', userId: null, groupId: null, firstSeen: time(p.created_at) || Date.now(), lastSeen: 0 }; db.devices.push(d); n.devices++; }
      for (const k of ['uuid', 'hostname', 'username', 'os', 'version', 'cpu', 'memory']) if (p[k]) d[k] = str(p[k]);
      if (p.alias && !d.note) d.note = str(p.alias, 300);
      if (userMap.get(p.user_id)) d.userId = userMap.get(p.user_id).id;
      if (devGroupMap.get(p.group_id)) d.groupId = devGroupMap.get(p.group_id);
      d.lastSeen = Math.max(d.lastSeen || 0, time(p.last_online_time));
      if (p.last_online_ip) d.lastIp = str(p.last_online_ip, 64);
    }
    // fill missing platform in contacts from device OS
    for (const b of db.books) for (const c of b.contacts) if (!c.platform) { const d = db.devices.find((x) => x.id === c.id); if (d) c.platform = platformFromOs(d.os); }

    // logins that are still valid, so the RustDesk apps stay signed in
    const nowS = Date.now() / 1000;
    for (const t of src.all('user_tokens')) {
      const u = userMap.get(t.user_id);
      if (!u || !t.token || (t.expired_at && Number(t.expired_at) < nowS) || db.tokens.some((x) => x.token === t.token)) continue;
      db.tokens.push({ token: String(t.token), userId: u.id, createdAt: time(t.created_at) || Date.now(), lastUsed: Date.now(), ip: '', client: 'app', deviceId: str(t.device_id, 40), uuid: str(t.device_uuid, 100), platform: '' });
      n.tokens++;
    }

    // sign-in providers + linked accounts
    for (const o of src.all('oauths')) {
      const kind = ['github', 'google', 'oidc'].includes(o.oauth_type) ? o.oauth_type : null;
      const name = str(o.op, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '') || kind;
      if (!kind || !name || db.oauth.some((x) => x.name === name)) continue;
      db.oauth.push({
        id: newId('o'), kind, name, label: name === kind ? { github: 'GitHub', google: 'Google', oidc: 'OIDC' }[kind] : name,
        clientId: str(o.client_id), clientSecret: str(o.client_secret, 500), issuer: kind === 'google' ? 'https://accounts.google.com' : kind === 'github' ? '' : str(o.issuer).replace(/\/+$/, ''),
        scopes: str(o.scopes).replace(/,/g, ' '), autoRegister: !!Number(o.auto_register), pkce: !!Number(o.pkce_enable),
      });
      n.providers++;
    }
    for (const t of src.all('user_thirds')) {
      const u = userMap.get(t.user_id);
      const provider = str(t.op || t.oauth_type || t.third_type, 40).toLowerCase();
      if (!u || !provider || !t.open_id || u.oauth.some((b) => b.provider === provider)) continue;
      u.oauth.push({ provider, sub: String(t.open_id), name: str(t.email || t.username || t.name, 200), at: time(t.created_at) || Date.now() });
    }

    // history
    const users = new Map([...userMap].map(([k, v]) => [k, v.id]));
    const known = new Set([...db.loginLogs, ...db.connLogs, ...db.fileLogs].map((x) => x.importKey).filter(Boolean));
    for (const l of src.all('login_logs')) {
      if (Number(l.is_deleted) || known.has('l' + l.id)) continue;
      db.loginLogs.push({ id: newId('l'), userId: users.get(l.user_id) || null, at: time(l.created_at), ip: str(l.ip, 64), client: { webadmin: 'web', webclient: 'webclient', app: 'app' }[l.client] || 'app', deviceId: str(l.device_id, 40), platform: str(l.platform, 40), method: l.type === 'oauth' ? 'účet poskytovatele' : 'heslo', importKey: 'l' + l.id });
      n.logs++;
    }
    for (const c of src.all('audit_conns')) {
      if (known.has('c' + c.id)) continue;
      db.connLogs.push({ id: newId('c'), deviceId: str(c.peer_id, 40), connId: Number(c.conn_id) || 0, sessionId: str(c.session_id, 40), ip: str(c.ip, 64), peerId: str(c.from_peer, 40), peerName: str(c.from_name, 100), type: Number(c.type) || 0, startedAt: time(c.created_at), closedAt: time(c.close_time) || time(c.updated_at) || time(c.created_at), importKey: 'c' + c.id });
      n.logs++;
    }
    for (const f of src.all('audit_files')) {
      if (known.has('f' + f.id)) continue;
      const info = json(f.info, {});
      db.fileLogs.push({ id: newId('f'), deviceId: str(f.peer_id, 40), peerId: str(f.from_peer, 40), peerName: str(f.from_name || info.name, 100), ip: str(f.ip || info.ip, 64), direction: Number(f.type) === 1 ? 'download' : 'upload', path: str(f.path, 500), isFile: !!Number(f.is_file), num: Number(f.num || info.num) || 0, files: Array.isArray(info.files) ? info.files.slice(0, 10).map((x) => [str(x[0]), Number(x[1]) || 0]) : [], at: time(f.created_at), importKey: 'f' + f.id });
      n.logs++;
    }
    for (const k of ['loginLogs', 'connLogs', 'fileLogs']) db[k].sort((a, b) => (a.at || a.startedAt || 0) - (b.at || b.startedAt || 0));
  } finally {
    src.close();
  }
  migrateDb(db);
  return n;
}

// command line
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const file = process.argv[2];
  if (!file) { console.error('Použití: node server/import-lejianwen.mjs /cesta/k/rustdeskapi.db'); process.exit(1); }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dataFile = path.join(path.resolve(process.env.DATA_DIR || path.resolve(here, '..', 'data')), 'data.json');
  const db = fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, 'utf8')) : { users: [] };
  const n = await importLejianwen(db, file);
  fs.writeFileSync(dataFile + '.tmp', JSON.stringify(db));
  fs.renameSync(dataFile + '.tmp', dataFile);
  console.log('Převedeno:', JSON.stringify(n));
}
