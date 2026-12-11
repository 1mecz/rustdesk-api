// Small self-hosted RustDesk API server + web admin. No dependencies, Node 18+.
//   node server/server.mjs            (after `npm run build`)
// Env: PORT (default 21114), HOST (default 0.0.0.0), DATA_DIR (default ./data), ADMIN_PASSWORD (first start only)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ApiError, emptyDb, createUser, login, userByToken, logout, ops,
  touchDevice, syncedBook, bookToClient, bookFromClient,
} from '../src/core.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export const hasher = {
  async hash(p) {
    const salt = crypto.randomBytes(16).toString('hex');
    const h = crypto.scryptSync(p, salt, 32).toString('hex');
    return `scrypt$${salt}$${h}`;
  },
  async verify(p, stored) {
    const [kind, salt, h] = String(stored || '').split('$');
    if (kind !== 'scrypt' || !salt || !h) return false;
    const a = crypto.scryptSync(p, salt, 32);
    const b = Buffer.from(h, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },
};

const ADMIN_OPS = new Set([
  'me', 'stats', 'listUsers', 'saveUser', 'deleteUser', 'changePassword',
  'listBooks', 'saveBook', 'deleteBook', 'saveTag', 'deleteTag',
  'listContacts', 'saveContact', 'deleteContact',
  'listDevices', 'saveDevice', 'deleteDevice', 'getSettings', 'saveSettings',
]);
const WITH_HASHER = new Set(['saveUser', 'changePassword']);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
};

export async function createApp({ dataDir = path.resolve(process.cwd(), 'data'), staticDir = path.resolve(here, '..', 'dist'), adminPassword, log = console.log, trustProxy = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || '') } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'data.json');
  let db;
  if (fs.existsSync(file)) {
    db = { ...emptyDb(), ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } else {
    db = emptyDb();
  }
  const save = () => {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, file);
  };
  // Daily backup: data/backups/data-YYYY-MM-DD.json, the newest KEEP_BACKUPS days are kept.
  const KEEP_BACKUPS = 7;
  const backupDir = path.join(dataDir, 'backups');
  const backup = () => {
    try {
      if (!fs.existsSync(file)) return;
      fs.mkdirSync(backupDir, { recursive: true });
      const target = path.join(backupDir, `data-${new Date().toISOString().slice(0, 10)}.json`);
      if (!fs.existsSync(target)) fs.copyFileSync(file, target);
      const all = fs.readdirSync(backupDir).filter((f) => /^data-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
      for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) fs.unlinkSync(path.join(backupDir, old));
    } catch (e) {
      log('Záloha se nepovedla: ' + e.message);
    }
  };
  const backupTimer = setInterval(backup, 6 * 3600 * 1000);
  backupTimer.unref();

  if (!db.users.length) {
    const pw = adminPassword || process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url');
    await createUser(db, hasher, { username: 'admin', password: pw, name: 'Správce' }, { first: true });
    save();
    log(`První spuštění: vytvořen účet "admin" s heslem: ${pw}  (po přihlášení si ho změňte)`);
  }

  const send = (res, status, body, type = 'application/json; charset=utf-8') => {
    const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body ?? {});
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(data);
  };

  const readBody = (req) => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 5 * 1024 * 1024) { reject(new ApiError(413, 'Příliš velký požadavek.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new ApiError(400, 'Neplatný JSON.')); }
    });
    req.on('error', reject);
  });

  const bearer = (req) => {
    const h = req.headers.authorization || '';
    return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  };

  // Brute-force protection: after MAX_FAILS wrong passwords from one address, logins are refused for LOCK_MS.
  const MAX_FAILS = 10;
  const LOCK_MS = 5 * 60 * 1000;
  const fails = new Map();
  // Behind a reverse proxy (Caddy, nginx) set TRUST_PROXY=1 so the visitor's own address is used, not the proxy's.
  const ipOf = (req) => {
    if (trustProxy) {
      const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (fwd) return fwd;
    }
    return req.socket.remoteAddress || '?';
  };
  const checkLock = (req) => {
    const f = fails.get(ipOf(req));
    if (f && f.count >= MAX_FAILS && Date.now() - f.last < LOCK_MS) throw new ApiError(429, 'Příliš mnoho špatných pokusů. Zkuste to za pár minut.');
  };
  const noteFail = (req) => {
    const ip = ipOf(req);
    const f = fails.get(ip);
    const fresh = !f || Date.now() - f.last >= LOCK_MS;
    fails.set(ip, { count: fresh ? 1 : f.count + 1, last: Date.now() });
    if (fails.size > 10000) fails.clear();
  };
  const loginGuarded = async (req, username, password) => {
    checkLock(req);
    try {
      const r = await login(db, hasher, username, password);
      fails.delete(ipOf(req));
      return r;
    } catch (e) {
      if (e.status === 401) noteFail(req);
      throw e;
    }
  };

  const clientUser = (u) => ({ name: u.username, display_name: u.name, email: u.email || '', note: u.note || '', status: u.status === 0 ? 0 : 1, is_admin: !!u.isAdmin });

  // ---- RustDesk client protocol ----
  async function rustdeskApi(req, res, url) {
    const p = url.pathname.replace(/\/+$/, '');
    const method = req.method;
    const body = method === 'POST' || method === 'PUT' ? await readBody(req) : {};
    const token = bearer(req);
    const user = userByToken(db, token);

    if (p === '/api/login-options') return send(res, 200, []);
    if (p === '/api/login' && method === 'POST') {
      try {
        const r = await loginGuarded(req, body.username, body.password);
        if (body.id) touchDevice(db, { id: body.id, uuid: body.uuid, hostname: body.deviceInfo?.name, os: body.deviceInfo?.os }, r.user.id);
        save();
        return send(res, 200, { access_token: r.token, type: 'access_token', user: clientUser(r.user) });
      } catch (e) {
        return send(res, 200, { error: e.message });
      }
    }
    if (p === '/api/logout') { if (token) { logout(db, token); save(); } return send(res, 200, {}); }
    if (p === '/api/currentUser') {
      if (!user) return send(res, 401, { error: 'Neplatné přihlášení.' });
      return send(res, 200, clientUser(user));
    }
    if (p === '/api/heartbeat') {
      touchDevice(db, body, user?.id);
      save();
      return send(res, 200, {});
    }
    if (p === '/api/sysinfo') {
      touchDevice(db, body, user?.id);
      save();
      return send(res, 200, 'SYSINFO_UPDATED', 'text/plain; charset=utf-8');
    }
    // Address book (the app's single address book per account)
    if (p === '/api/ab/get' || (p === '/api/ab' && method === 'GET')) {
      if (!user) return send(res, 401, { error: 'Neplatné přihlášení.' });
      return send(res, 200, bookToClient(syncedBook(db, user)));
    }
    if (p === '/api/ab' && method === 'POST') {
      if (!user) return send(res, 401, { error: 'Neplatné přihlášení.' });
      bookFromClient(syncedBook(db, user), body.data);
      save();
      return send(res, 200, {});
    }
    if (p.startsWith('/api/ab/')) return send(res, 404, { error: 'Not found' }); // newer multi-book API: app falls back to the one above
    // Account list / device list shown in the app (group tab)
    if (p === '/api/users' && method === 'GET') {
      if (!user) return send(res, 401, { error: 'Neplatné přihlášení.' });
      const list = (user.isAdmin ? db.users : [user]).filter((u) => u.status !== 0).map(clientUser);
      return send(res, 200, { total: list.length, data: list });
    }
    if (p === '/api/peers' && method === 'GET') {
      if (!user) return send(res, 401, { error: 'Neplatné přihlášení.' });
      const list = db.devices.filter((d) => user.isAdmin || d.userId === user.id).map((d) => {
        const owner = db.users.find((u) => u.id === d.userId);
        return { id: d.id, user: owner?.username || '', user_name: owner?.username || '', info: { username: d.username, os: d.os, device_name: d.hostname }, status: 1, note: d.note || '' };
      });
      return send(res, 200, { total: list.length, data: list });
    }
    if (p.startsWith('/api/audit')) return send(res, 200, {});
    return send(res, 404, { error: 'Not found' });
  }

  // ---- admin web API ----
  async function adminApi(req, res, url) {
    const name = url.pathname.slice('/admin-api/'.length);
    if (name === 'ping') return send(res, 200, { app: 'rdadmin' });
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    const body = await readBody(req);
    const args = Array.isArray(body.args) ? body.args : [];
    if (name === 'login') {
      const r = await loginGuarded(req, args[0], args[1]);
      save();
      return send(res, 200, { token: r.token, user: ops.me(db, r.user) });
    }
    if (name === 'logout') { logout(db, bearer(req)); save(); return send(res, 200, { ok: true }); }
    if (!ADMIN_OPS.has(name)) return send(res, 404, { error: 'Neznámá akce.' });
    const actor = userByToken(db, bearer(req));
    const fn = ops[name];
    const result = WITH_HASHER.has(name) ? await fn(db, actor, hasher, ...args) : await fn(db, actor, ...args);
    if (!/^(me|stats|list|get)/.test(name)) save();
    return send(res, 200, result ?? null);
  }

  function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    let f = path.normalize(path.join(staticDir, rel));
    if (!f.startsWith(staticDir)) return send(res, 403, 'Forbidden', 'text/plain');
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) {
      if (path.extname(rel)) return send(res, 404, 'Not found', 'text/plain');
      f = path.join(staticDir, 'index.html');
    }
    if (!fs.existsSync(f)) return send(res, 500, 'Spusťte nejdřív "npm run build".', 'text/plain; charset=utf-8');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) return await rustdeskApi(req, res, url);
      if (url.pathname.startsWith('/admin-api/')) return await adminApi(req, res, url);
      return serveStatic(req, res, url);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 500;
      if (status === 500) log(e);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Chyba serveru.' : e.message });
    }
  });
  backup();
  server.on('close', () => clearInterval(backupTimer));
  return { server, db, backup };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT || 21114);
  const host = process.env.HOST || '0.0.0.0';
  const { server } = await createApp({ dataDir: path.resolve(process.env.DATA_DIR || path.resolve(here, '..', 'data')) });
  server.listen(port, host, () => console.log(`Administrace a API server běží na http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
}
