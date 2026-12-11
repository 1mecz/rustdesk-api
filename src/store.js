// Picks the backend: the real server (when the page is served by server/server.mjs)
// or a demo that keeps everything in this browser (localStorage).
import { ApiError, emptyDb, migrateDb, createUser, login, issueToken, userByToken, logout, ops, newId, sharedPeer, randomToken } from './core.js';

const TOKEN_KEY = 'rdadmin.token';
const DB_KEY = 'rdadmin.demo.db.v2';

// Demo only: not real security, the data never leaves the browser.
const demoHasher = {
  async hash(p) { return 'demo:' + btoa(unescape(encodeURIComponent(p))); },
  async verify(p, h) { return h === (await this.hash(p)); },
};

async function seedDemo() {
  const db = emptyDb();
  const admin = await createUser(db, demoHasher, { username: 'admin', password: 'admin', name: 'Správce' }, { first: true });
  const jana = await createUser(db, demoHasher, { username: 'jana', password: 'jana', name: 'Jana Nováková', email: 'jana@example.com' });
  const my = db.books.find((b) => b.ownerId === admin.id);
  my.name = 'Rodina';
  my.tags = [{ name: 'Rodiče', color: '#f97316' }, { name: 'Notebook', color: '#22c55e' }];
  my.contacts = [
    { id: '123456789', alias: 'Táta – PC', hostname: 'TATA-PC', username: 'tata', platform: 'Windows', tags: ['Rodiče'], note: 'Heslo zná máma.', createdAt: Date.now() },
    { id: '234567891', alias: 'Mámin notebook', hostname: 'mama-ntb', username: 'mama', platform: 'Windows', tags: ['Rodiče', 'Notebook'], note: '', createdAt: Date.now() },
    { id: '345678912', alias: 'Babička tablet', hostname: 'Galaxy Tab', username: '', platform: 'Android', tags: [], note: '', createdAt: Date.now() },
  ];
  db.books.push({
    id: newId('b'), name: 'Práce', ownerId: admin.id, synced: false,
    tags: [{ name: 'Server', color: '#8b5cf6' }, { name: 'Kancelář', color: '#3b82f6' }],
    contacts: [
      { id: '456789123', alias: 'Domácí server', hostname: 'nas', username: 'root', platform: 'Linux', tags: ['Server'], note: 'Ubuntu 24.04', createdAt: Date.now() },
      { id: '567891234', alias: 'Recepce', hostname: 'RECEPCE-01', username: 'recepce', platform: 'Windows', tags: ['Kancelář'], note: '', createdAt: Date.now() },
      { id: '678912345', alias: 'MacBook grafik', hostname: 'MacBook-Pro', username: 'petr', platform: 'Mac OS', tags: ['Kancelář'], note: '', createdAt: Date.now() },
    ],
    updatedAt: Date.now(),
  });
  db.books.find((b) => b.ownerId === jana.id).contacts = [
    { id: '789123456', alias: 'Janin počítač', hostname: 'JANA-PC', username: 'jana', platform: 'Windows', tags: [], note: '', createdAt: Date.now() },
  ];
  const now = Date.now();
  db.devices = [
    { id: '123456789', uuid: '', hostname: 'TATA-PC', username: 'tata', os: 'Windows 11', version: '1.3.6', cpu: 'Intel Core i5', memory: '16 GB', note: '', userId: admin.id, firstSeen: now - 9e8, lastSeen: now },
    { id: '456789123', uuid: '', hostname: 'nas', username: 'root', os: 'Ubuntu 24.04', version: '1.3.6', cpu: 'AMD Ryzen 5', memory: '32 GB', note: '', userId: admin.id, firstSeen: now - 5e8, lastSeen: now - 20000 },
    { id: '234567891', uuid: '', hostname: 'mama-ntb', username: 'mama', os: 'Windows 10', version: '1.3.2', cpu: 'Intel Core i3', memory: '8 GB', note: '', userId: admin.id, firstSeen: now - 7e8, lastSeen: now - 3 * 864e5 },
    { id: '789123456', uuid: '', hostname: 'JANA-PC', username: 'jana', os: 'Windows 11', version: '1.3.6', cpu: 'Intel Core i7', memory: '16 GB', note: '', userId: jana.id, firstSeen: now - 2e8, lastSeen: now - 6e5 },
  ];
  db.settings = { ...db.settings, idServer: 'rustdesk.example.cz', relayServer: 'rustdesk.example.cz', apiServer: 'https://rustdesk.example.cz', key: 'ukázkový-veřejný-klíč=', allowRegister: false, webClient: true };
  migrateDb(db);
  // groups, sharing, logs
  const office = { id: newId('g'), name: 'Kancelář', note: 'Zaměstnanci vidí počítače kolegů', shared: true, createdAt: now };
  db.groups.push(office);
  jana.groupId = office.id;
  const dgHome = { id: newId('dg'), name: 'Domácnost', note: '', createdAt: now };
  const dgWork = { id: newId('dg'), name: 'Firma', note: '', createdAt: now };
  db.deviceGroups.push(dgHome, dgWork);
  db.devices.forEach((d) => { d.groupId = d.hostname === 'nas' || d.hostname === 'JANA-PC' ? dgWork.id : dgHome.id; });
  const work = db.books.find((b) => b.name === 'Práce');
  work.shares = [{ kind: 'group', id: office.id, rule: 2 }];
  work.note = 'Sdíleno se skupinou Kancelář';
  const ip = '192.0.2.';
  db.loginLogs = [
    { id: newId('l'), userId: admin.id, at: now - 36e5, ip: ip + '10', client: 'web', deviceId: '', platform: 'Firefox', method: 'heslo' },
    { id: newId('l'), userId: admin.id, at: now - 864e5, ip: ip + '10', client: 'app', deviceId: '123456789', platform: 'Windows', method: 'heslo' },
    { id: newId('l'), userId: jana.id, at: now - 2 * 864e5, ip: ip + '44', client: 'app', deviceId: '789123456', platform: 'Windows', method: 'heslo' },
  ];
  db.connLogs = [
    { id: newId('c'), deviceId: '123456789', connId: 7, sessionId: '1', ip: ip + '10', peerId: '987654321', peerName: 'admin-ntb', type: 0, startedAt: now - 5 * 6e4, closedAt: 0 },
    { id: newId('c'), deviceId: '456789123', connId: 3, sessionId: '2', ip: ip + '44', peerId: '789123456', peerName: 'JANA-PC', type: 1, startedAt: now - 3 * 36e5, closedAt: now - 3 * 36e5 + 9e5 },
    { id: newId('c'), deviceId: '234567891', connId: 1, sessionId: '3', ip: ip + '10', peerId: 'web', peerName: 'web', type: 0, startedAt: now - 2 * 864e5, closedAt: now - 2 * 864e5 + 18e5 },
  ];
  db.fileLogs = [
    { id: newId('f'), deviceId: '456789123', peerId: '789123456', peerName: 'JANA-PC', ip: ip + '44', direction: 'upload', path: '/home/root/zalohy', isFile: false, num: 3, files: [['faktury.zip', 5242880], ['smlouva.pdf', 182000], ['foto.jpg', 940000]], at: now - 3 * 36e5 + 3e5 },
  ];
  db.shareLinks = [
    { id: newId('s'), token: randomToken(20), userId: admin.id, bookId: my.id, contactId: '123456789', password: 'ukazka', hash: '', viewOnly: true, createdAt: now - 36e5, expiresAt: now + 23 * 36e5 },
  ];
  db.oauth = [];
  return db;
}

class DemoBackend {
  mode = 'demo';
  async load() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) return migrateDb(JSON.parse(raw));
    } catch { /* corrupted: reseed */ }
    const db = await seedDemo();
    this.save(db);
    return db;
  }
  save(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }
  async reset() { localStorage.removeItem(DB_KEY); localStorage.removeItem(TOKEN_KEY); }

  async call(name, ...args) {
    const db = await this.load();
    const token = localStorage.getItem(TOKEN_KEY);
    if (name === 'login') {
      let r;
      try {
        r = await login(db, demoHasher, args[0], args[1], { ip: 'tento prohlížeč', client: args[2] === 'webclient' ? 'webclient' : 'web', platform: navigator.userAgent.slice(0, 120) }, args[3] || '');
      } finally { this.save(db); }
      localStorage.setItem(TOKEN_KEY, r.token);
      this.save(db);
      return ops.me(db, r.user);
    }
    if (name === 'register') {
      if (!db.settings.allowRegister) throw new ApiError(403, 'Registrace je vypnutá. Účet vám založí správce.');
      const u = await createUser(db, demoHasher, args[0] || {});
      localStorage.setItem(TOKEN_KEY, issueToken(db, u, { ip: 'tento prohlížeč', method: 'registrace' }));
      this.save(db);
      return ops.me(db, u);
    }
    if (name === 'publicInfo') return { allowRegister: !!db.settings.allowRegister, providers: db.oauth.map((o) => ({ name: o.name, label: o.label, kind: o.kind })), webClient: db.settings.webClient !== false };
    if (name === 'sharedPeer') return sharedPeer(db, args[0]);
    if (name === 'serverInfo') return { mode: 'demo', callback: location.origin + '/api/oidc/callback' };
    if (name === 'oauthBindUrl') throw new ApiError(400, 'V ukázce se nelze propojit s poskytovatelem. Funguje to až na serveru.');
    if (name === 'logout') {
      logout(db, token);
      localStorage.removeItem(TOKEN_KEY);
      this.save(db);
      return { ok: true };
    }
    const actor = userByToken(db, token);
    // backups in the demo: only download / upload of this browser's data
    if (name === 'backupList') { if (!actor || !actor.isAdmin) throw new ApiError(403, 'Na tohle potřebujete práva správce.'); return { list: [], demo: true }; }
    if (name === 'backupDownload') { if (!actor || !actor.isAdmin) throw new ApiError(403, 'Na tohle potřebujete práva správce.'); return JSON.stringify(db, null, 1); }
    if (name === 'restoreUpload') {
      if (!actor || !actor.isAdmin) throw new ApiError(403, 'Na tohle potřebujete práva správce.');
      let next;
      try { next = JSON.parse(args[0]); } catch { throw new ApiError(400, 'Soubor není záloha této administrace (neplatný JSON).'); }
      if (!next || !Array.isArray(next.users) || !Array.isArray(next.books) || !next.users.length) throw new ApiError(400, 'Soubor není záloha této administrace (chybí uživatelé nebo adresáře).');
      this.save(migrateDb(next));
      return { ok: true };
    }
    const fn = ops[name];
    if (!fn) throw new ApiError(404, 'Neznámá akce ' + name);
    if (!Object.prototype.hasOwnProperty.call(ops, name)) throw new ApiError(404, 'Neznámá akce ' + name);
    const needsHasher = name === 'saveUser' || name === 'changePassword';
    const result = needsHasher ? await fn(db, actor, demoHasher, ...args) : await fn(db, actor, ...args);
    this.save(db);
    return JSON.parse(JSON.stringify(result ?? null));
  }
}

class ServerBackend {
  mode = 'server';
  async call(name, ...args) {
    const token = localStorage.getItem(TOKEN_KEY);
    const res = await fetch('/admin-api/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify({ args }),
    });
    let body = null;
    try { body = await res.json(); } catch { /* empty */ }
    if (!res.ok) {
      const e = new ApiError(res.status, (body && body.error) || 'Chyba serveru (' + res.status + ')');
      if (body && body.needOtp) e.needOtp = true;
      throw e;
    }
    if ((name === 'login' || name === 'register') && body && body.token) {
      localStorage.setItem(TOKEN_KEY, body.token);
      return body.user;
    }
    if (name === 'logout') localStorage.removeItem(TOKEN_KEY);
    return body;
  }
  async reset() {}
}

export function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }
export function getToken() { return localStorage.getItem(TOKEN_KEY); }

export async function createStore() {
  try {
    const res = await fetch('/admin-api/ping', { cache: 'no-store' });
    if (res.ok) {
      const j = await res.json();
      if (j && j.app === 'rdadmin') return new ServerBackend();
    }
  } catch { /* no server: demo */ }
  return new DemoBackend();
}
