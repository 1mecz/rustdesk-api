// Self-hosted RustDesk API server + web admin + web client. No runtime dependencies, Node 20+.
//   node server/server.mjs            (after `npm run build`)
// Env: PORT (21114), HOST (0.0.0.0), DATA_DIR (./data), ADMIN_PASSWORD (first start only), DEBUG_API (1 = log app requests),
//      TRUST_PROXY (1 behind a reverse proxy), HBBS_WS (127.0.0.1:21118), HBBR_WS (127.0.0.1:21119)
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ApiError, emptyDb, migrateDb, createUser, login, issueToken, userByToken, logout, ops, sharedPeer,
  touchDevice, applyPresets, personalBook, bookToClient, bookFromClient, bookRule, accessibleBooks,
  contactToClient, contactFromClient, hexToArgb, argbToHex, visibleUsers, visibleDevices, auditConn, auditFile,
  checkTotp,
} from '../src/core.js';
import { createOauth } from './oauth.mjs';
import { bcryptVerify } from './bcrypt.mjs';
import { importLejianwen } from './import-lejianwen.mjs';
import { runCliCommand } from './cli-commands.mjs';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));

export const hasher = {
  async hash(p) {
    const salt = crypto.randomBytes(16).toString('hex');
    const h = crypto.scryptSync(p, salt, 32).toString('hex');
    return `scrypt$${salt}$${h}`;
  },
  async verify(p, stored) {
    stored = String(stored || '');
    // passwords imported from lejianwen/rustdesk-api: bcrypt, or its older md5(password + "rustdesk-api")
    if (/^\$2[abxy]?\$/.test(stored)) return bcryptVerify(p, stored);
    if (/^[0-9a-f]{32}$/.test(stored)) return crypto.timingSafeEqual(Buffer.from(crypto.createHash('md5').update(p + 'rustdesk-api').digest('hex')), Buffer.from(stored));
    const [kind, salt, h] = stored.split('$');
    if (kind !== 'scrypt' || !salt || !h) return false;
    const a = crypto.scryptSync(p, salt, 32);
    const b = Buffer.from(h, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },
  needsRehash: (stored) => !String(stored || '').startsWith('scrypt$'),
};

const WITH_HASHER = new Set(['saveUser', 'changePassword']);
const READ_ONLY = /^(me|stats|list|get|webClientConfig)/;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.map': 'application/json',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function messagePage(title, text, ok = true) {
  return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fa;font-family:Inter,system-ui,sans-serif;color:#111827}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:28px;max-width:420px;box-shadow:0 1px 3px rgba(16,24,40,.08)}
h1{font-size:20px;margin:0 0 8px;color:${ok ? '#16a34a' : '#dc2626'}}p{color:#6b7280;margin:0}
@media (prefers-color-scheme:dark){body{background:#0b1120;color:#e2e8f0}.card{background:#111a2b;border-color:#243046}p{color:#94a3b8}}</style></head>
<body><div class="card"><h1>${esc(title)}</h1><p>${esc(text)}</p></div><script type="module">import { startI18n } from '/assets/i18n.js'; startI18n();</script></body></html>`;
}

export async function createApp({ dataDir = path.resolve(process.cwd(), 'data'), staticDir = path.resolve(here, '..', 'dist'), adminPassword, log = console.log, trustProxy = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || ''), hbbsWs = process.env.HBBS_WS || '127.0.0.1:21118', hbbrWs = process.env.HBBR_WS || '127.0.0.1:21119', debugApi = /^(1|true|yes)$/i.test(process.env.DEBUG_API || '') } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'data.json');
  let db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : emptyDb();
  migrateDb(db);
  const save = () => {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, file);
  };
  // Heartbeats arrive every few seconds from every device: write those at most every 30 s.
  let dirty = false;
  const saveSoon = () => { dirty = true; };
  const flushTimer = setInterval(() => { if (dirty) { dirty = false; save(); } }, 30000);
  flushTimer.unref();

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
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const backupTimer = setInterval(backup, 6 * 3600 * 1000);
  backupTimer.unref();

  if (!db.users.length) {
    const pw = adminPassword || process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url');
    await createUser(db, hasher, { username: 'admin', password: pw, name: 'Správce' }, { first: true });
    log(`První spuštění: vytvořen účet "admin" s heslem: ${pw}  (po přihlášení si ho změňte)`);
  }
  save();

  const oauth = createOauth({ log });

  const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
    const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body ?? {});
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
    res.end(data);
  };
  const empty = (res) => { res.writeHead(200, { 'Cache-Control': 'no-store' }); res.end(); };
  const redirect = (res, to) => { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); };
  // RustDesk retries an audit post until it gets an empty 2xx body and tags every record with a
  // nonce, so remember nonces for 5 minutes and store each record only once.
  const seenNonces = new Map();
  const firstTime = (nonce) => {
    if (!nonce) return true;
    const now = Date.now();
    if (seenNonces.size > 5000) for (const [k, t] of seenNonces) if (now - t > 300000) seenNonces.delete(k);
    const t = seenNonces.get(nonce);
    if (t && now - t < 300000) return false;
    seenNonces.set(nonce, now);
    return true;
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
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new ApiError(400, 'Neplatný JSON.')); }
    });
    req.on('error', reject);
  });

  const bearer = (req) => {
    const h = req.headers.authorization || '';
    return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  };

  // Behind a reverse proxy (Caddy, nginx) set TRUST_PROXY=1 so the visitor's own address is used, not the proxy's.
  const ipOf = (req) => {
    if (trustProxy) {
      const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (fwd) return fwd;
    }
    return String(req.socket.remoteAddress || '?').replace(/^::ffff:/, '');
  };
  const originOf = (req) => {
    if (db.settings.apiServer) return db.settings.apiServer.replace(/\/+$/, '');
    const proto = trustProxy && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0] : (req.socket.encrypted ? 'https' : 'http');
    const host = (trustProxy && req.headers['x-forwarded-host']) || req.headers.host || 'localhost';
    return `${proto}://${host}`;
  };

  // Brute-force protection: after MAX_FAILS wrong passwords from one address, logins are refused for LOCK_MS.
  const MAX_FAILS = 10;
  const LOCK_MS = 5 * 60 * 1000;
  const fails = new Map();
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
  const loginGuarded = async (req, username, password, meta, otp = '') => {
    checkLock(req);
    try {
      const r = await login(db, hasher, username, password, { ip: ipOf(req), ...meta }, otp);
      fails.delete(ipOf(req));
      return r;
    } catch (e) {
      // "code needed" is not a failed attempt; a wrong password or a wrong code is
      if (e.status === 401 && !(e.needOtp && !e.badOtp)) noteFail(req);
      throw e;
    }
  };
  // RustDesk app 2FA: after the right password the app gets {type: 'email_check', tfa_type: 'tfa_check', secret} and sends
  // the code back with that secret (without the password), so remember who it belongs to for 5 min.
  const tfaPending = new Map();
  const tfaStart = (u, meta) => {
    const secret = crypto.randomBytes(18).toString('base64url');
    const now = Date.now();
    for (const [k, v] of tfaPending) if (now - v.at > 300000) tfaPending.delete(k);
    tfaPending.set(secret, { userId: u.id, meta, at: now });
    return secret;
  };

  const clientUser = (u) => ({ name: u.username, display_name: u.name, email: u.email || '', note: u.note || '', status: u.status === 0 ? 0 : 1, is_admin: !!u.isAdmin });
  const page = (url, list) => {
    const size = Math.min(Math.max(Number(url.searchParams.get('pageSize')) || 100, 1), 1000);
    const cur = Math.max(Number(url.searchParams.get('current')) || 1, 1);
    return { total: list.length, data: list.slice((cur - 1) * size, cur * size) };
  };

  // ---- sign-in with GitHub / Google / OIDC ----
  const providerByName = (name) => db.oauth.find((o) => o.name === name);
  const loginOptionsList = () => db.oauth.map((o) => ({ name: o.name, label: o.label || o.name, kind: o.kind }));

  function userForProfile(o, profile, item) {
    if (item.action === 'bind') {
      const u = db.users.find((x) => x.id === item.bindUserId);
      if (!u) throw new Error('Účet pro propojení nebyl nalezen.');
      const taken = db.users.find((x) => x !== u && (x.oauth || []).some((b) => b.provider === o.name && b.sub === profile.sub));
      if (taken) throw new Error('Tento účet u poskytovatele je už propojený s jiným uživatelem (' + taken.username + ').');
      u.oauth = (u.oauth || []).filter((b) => b.provider !== o.name);
      u.oauth.push({ provider: o.name, sub: profile.sub, name: profile.email || profile.username || profile.name, at: Date.now() });
      return u;
    }
    let u = db.users.find((x) => (x.oauth || []).some((b) => b.provider === o.name && b.sub === profile.sub));
    if (!u && o.autoRegister) {
      let base = (profile.username || profile.email.split('@')[0] || o.name + '-user').replace(/[^\w.@-]/g, '').slice(0, 50) || 'uzivatel';
      if (base.length < 2) base += '-user';
      let name = base;
      for (let i = 2; db.users.some((x) => x.username.toLowerCase() === name.toLowerCase()); i++) name = base + i;
      const id = crypto.randomBytes(8).toString('hex');
      u = { id: 'u_' + id, username: name, name: profile.name || name, email: profile.email || '', note: 'vytvořeno přihlášením přes ' + (o.label || o.name), isAdmin: false, status: 1, groupId: null, password: '', oauth: [], createdAt: Date.now() };
      db.users.push(u);
      migrateDb(db); // creates the personal address book
      u.oauth.push({ provider: o.name, sub: profile.sub, name: profile.email || profile.username, at: Date.now() });
    }
    if (!u) throw new Error('Tento účet zatím není propojený s žádným uživatelem. Přihlaste se jménem a heslem a v „Můj účet“ si ho propojte, nebo požádejte správce.');
    if (u.status === 0) throw new Error('Účet je zablokovaný.');
    return u;
  }

  async function oauthCallback(req, res, url) {
    const state = url.searchParams.get('state') || '';
    const item = oauth.get(state);
    const o = item && providerByName(item.provider);
    try {
      if (url.searchParams.get('error')) throw new Error('Poskytovatel přihlášení zrušil: ' + (url.searchParams.get('error_description') || url.searchParams.get('error')));
      if (!o) throw new Error('Přihlášení vypršelo nebo už bylo použito. Zkuste to znovu.');
      const { profile } = await oauth.finish(o, state, url.searchParams.get('code') || '');
      const u = userForProfile(o, profile, item);
      const meta = { ip: ipOf(req), method: o.label || o.name };
      if (item.action === 'app') {
        const di = item.deviceInfo || {};
        item.token = issueToken(db, u, { ...meta, client: di.type === 'browser' ? 'webclient' : 'app', deviceId: item.deviceId, uuid: item.uuid, platform: di.os || '' });
        if (item.deviceId) touchDevice(db, { id: item.deviceId, uuid: item.uuid, hostname: di.name, os: di.os }, u.id);
        item.userId = u.id;
        save();
        return send(res, 200, messagePage('Přihlášení proběhlo', 'Můžete se vrátit do aplikace RustDesk, přihlásí se sama.'), 'text/html; charset=utf-8');
      }
      oauth.remove(state);
      if (item.action === 'bind') {
        save();
        return redirect(res, '/#/account?bound=' + encodeURIComponent(o.label || o.name));
      }
      const token = issueToken(db, u, { ...meta, client: 'web' });
      save();
      return redirect(res, '/#/?oauth_token=' + token);
    } catch (e) {
      log('Přihlášení přes poskytovatele selhalo: ' + e.message);
      if (item && item.action !== 'app') oauth.remove(state);
      if (item) item.error = e.message;
      return send(res, 200, messagePage('Přihlášení se nepovedlo', e.message, false), 'text/html; charset=utf-8');
    }
  }

  // ---- RustDesk client protocol ----
  async function rustdeskApi(req, res, url) {
    const p = url.pathname.replace(/\/+$/, '');
    const method = req.method;
    const body = method === 'POST' || method === 'PUT' || method === 'DELETE' ? await readBody(req) : {};
    if (debugApi) log(`[api] ${method} ${url.pathname}${url.search} ${JSON.stringify(body).replace(/"(password|access_token)":"[^"]*"/g, '"$1":"…"').slice(0, 600)}`);
    const token = bearer(req);
    const user = userByToken(db, token);
    const need = () => {
      if (!user) { send(res, 401, { error: 'Neplatné přihlášení.' }); return false; }
      return true;
    };
    const fail = (status, error) => send(res, status, { error });

    if (p === '/api' || p === '/api/version') return send(res, 200, { version: '2.0.0' });
    if (p === '/api/login-options') {
      const list = loginOptionsList();
      return send(res, 200, list.length ? ['common-oidc/' + JSON.stringify(list.map((o) => ({ name: o.name, icon: o.kind === 'oidc' ? '' : o.kind })))] .concat(list.map((o) => 'oidc/' + o.name)) : []);
    }
    if (p === '/api/login' && method === 'POST') {
      try {
        const di = body.deviceInfo || {};
        const meta = { client: di.type === 'browser' ? 'webclient' : 'app', deviceId: body.id || '', uuid: body.uuid || '', platform: di.os || '' };
        let r;
        if (body.type === 'email_code' || body.type === 'tfa_code' || (body.secret && (body.tfaCode || body.verificationCode))) {
          // second step: the code from the authenticator app (the app sends type 'email_code' for TOTP too)
          checkLock(req);
          if (!body.secret) return send(res, 200, { error: 'Přihlášení vypršelo nebo už bylo použito. Zkuste to znovu.' });
          const p = tfaPending.get(String(body.secret || ''));
          if (!p || Date.now() - p.at > 300000) return send(res, 200, { error: 'Přihlášení vypršelo nebo už bylo použito. Zkuste to znovu.' });
          const u = db.users.find((x) => x.id === p.userId);
          if (!u || !checkTotp(u, body.tfaCode || body.verificationCode)) { noteFail(req); return send(res, 200, { error: 'Ověřovací kód nesouhlasí.' }); }
          tfaPending.delete(String(body.secret));
          fails.delete(ipOf(req));
          r = { token: issueToken(db, u, { ip: ipOf(req), ...p.meta, method: 'heslo + kód' }), user: u };
        } else {
          try {
            r = await loginGuarded(req, body.username, body.password, meta);
          } catch (e) {
            if (!e.needOtp) throw e;
            const u = db.users.find((x) => x.username.toLowerCase() === String(body.username || '').trim().toLowerCase());
            // The app only accepts type 'access_token' or 'email_check' here (anything else = "bad response
            // from server"); tfa_type 'tfa_check' makes it ask for the authenticator code instead of an e-mail code.
            return send(res, 200, { type: 'email_check', tfa_type: 'tfa_check', secret: tfaStart(u, meta), user: clientUser(u) });
          }
        }
        if (body.id) touchDevice(db, { id: body.id, uuid: body.uuid, hostname: di.name, os: di.os }, r.user.id);
        save();
        return send(res, 200, { access_token: r.token, type: 'access_token', user: clientUser(r.user) });
      } catch (e) {
        return send(res, 200, { error: e.message });
      }
    }
    if (p === '/api/oidc/auth' && method === 'POST') {
      const o = providerByName(String(body.op || '').replace(/^oidc\//, ''));
      if (!o) return send(res, 200, { error: 'Neznámý poskytovatel přihlášení.' });
      try {
        const r = await oauth.begin(o, originOf(req) + '/api/oidc/callback', { action: 'app', deviceId: String(body.id || ''), uuid: String(body.uuid || ''), deviceInfo: body.deviceInfo || {} });
        return send(res, 200, { code: r.state, url: r.url });
      } catch (e) {
        return send(res, 200, { error: e.message });
      }
    }
    if (p === '/api/oidc/auth-query') {
      const item = oauth.get(url.searchParams.get('code') || '');
      if (!item) return send(res, 200, { error: 'Přihlášení vypršelo.' });
      if (item.error) { oauth.remove(url.searchParams.get('code')); return send(res, 200, { error: item.error }); }
      if (!item.token) return send(res, 200, { error: 'No authed oidc is found' });
      oauth.remove(url.searchParams.get('code'));
      const u = db.users.find((x) => x.id === item.userId);
      return send(res, 200, { access_token: item.token, type: 'access_token', user: clientUser(u) });
    }
    if (p === '/api/oidc/callback' || p === '/api/oauth/callback') return oauthCallback(req, res, url);
    if (p === '/api/oauth/login') {
      const o = providerByName(url.searchParams.get('provider') || '');
      if (!o) return send(res, 404, messagePage('Neznámý poskytovatel', 'Tento způsob přihlášení není nastavený.', false), 'text/html; charset=utf-8');
      try {
        const r = await oauth.begin(o, originOf(req) + '/api/oidc/callback', { action: 'web' });
        return redirect(res, r.url);
      } catch (e) {
        return send(res, 200, messagePage('Přihlášení se nepovedlo', e.message, false), 'text/html; charset=utf-8');
      }
    }

    if (p === '/api/heartbeat') {
      const id = String(body.id || '');
      const d = id ? db.devices.find((x) => x.id === id) : null;
      const out = {};
      if (!d || !d.hostname) out.sysinfo = true;
      if (d) {
        d.lastSeen = Date.now();
        if (body.uuid) d.uuid = String(body.uuid).slice(0, 100);
        const conns = Array.isArray(body.conns) ? body.conns.map(Number) : [];
        d.conns = conns;
        // close logs of connections the device no longer reports (in case the "close" audit got lost)
        for (const c of db.connLogs) {
          if (c.deviceId === id && !c.closedAt && !conns.includes(c.connId) && Date.now() - c.startedAt > 20000) c.closedAt = Date.now();
        }
        if (d.kick && d.kick.length) { out.disconnect = d.kick; d.kick = []; }
        if (user && !d.userId) d.userId = user.id;
      }
      saveSoon();
      return send(res, 200, out);
    }
    if (p === '/api/sysinfo') {
      const d = touchDevice(db, body, user?.id);
      if (d) applyPresets(db, d, body);
      save();
      return send(res, 200, d ? 'SYSINFO_UPDATED' : 'ID_NOT_FOUND', 'text/plain; charset=utf-8');
    }
    if (p === '/api/sysinfo_ver') return send(res, 200, '', 'text/plain; charset=utf-8');
    if (p === '/api/audit/conn') { if (firstTime(body.nonce)) { auditConn(db, body); save(); } return empty(res); }
    if (p === '/api/audit/file') { if (firstTime(body.nonce)) { auditFile(db, body); save(); } return empty(res); }
    if (p.startsWith('/api/audit')) return empty(res);
    if (p === '/api/shared-peer' && method === 'POST') {
      try { return send(res, 200, sharedPeer(db, body.share_token)); } catch (e) { return fail(e.status || 400, e.message); }
    }

    // ---- everything below needs a signed-in account ----
    if (p === '/api/logout') { if (token) { logout(db, token); save(); } return send(res, 200, {}); }
    if (p === '/api/currentUser' || p === '/api/user/info') {
      if (!need()) return;
      return send(res, 200, clientUser(user));
    }
    if (p === '/api/server-config' || p === '/api/server-config-v2') {
      if (!need()) return;
      return send(res, 200, { id_server: db.settings.idServer, key: db.settings.key, relay_server: db.settings.relayServer });
    }

    // Address book, legacy mode (one book per account)
    if (p === '/api/ab/get' || (p === '/api/ab' && method === 'GET')) {
      if (!need()) return;
      return send(res, 200, bookToClient(personalBook(db, user)));
    }
    if (p === '/api/ab' && method === 'POST') {
      if (!need()) return;
      bookFromClient(personalBook(db, user), body.data);
      save();
      return send(res, 200, {});
    }
    // Address books, current mode (personal + shared books)
    if (p === '/api/ab/settings') { if (!need()) return; return send(res, 200, { max_peer_one_ab: 0 }); }
    if (p === '/api/ab/personal') {
      if (!need()) return;
      const b = personalBook(db, user);
      save();
      return send(res, 200, { guid: b.id, name: b.name, owner: user.username, rule: 3 });
    }
    if (p === '/api/ab/shared/profiles') {
      if (!need()) return;
      // own extra books + books shared with this user or their group (an admin is not shown everyone's books here)
      const asMember = { ...user, isAdmin: false };
      const list = db.books.filter((b) => !b.personal && bookRule(db, asMember, b) > 0)
        .map((b) => ({ guid: b.id, name: b.name, owner: (db.users.find((u) => u.id === b.ownerId) || {}).username || '', note: b.note || '', rule: bookRule(db, asMember, b) }));
      return send(res, 200, page(url, list));
    }
    const abMatch = p.match(/^\/api\/ab\/(peers|tags|peer\/add|peer\/update|peer|tag\/add|tag\/rename|tag\/update|tag)(?:\/([^/]+))?$/);
    if (abMatch) {
      if (!need()) return;
      const [, action, guidPart] = abMatch;
      const guid = decodeURIComponent(guidPart || url.searchParams.get('ab') || '');
      const b = db.books.find((x) => x.id === guid);
      const rule = bookRule(db, user, b);
      if (!b || !rule) return fail(404, 'Adresář nenalezen.');
      const needRule = (r) => { if (rule < r) { fail(403, r >= 3 ? 'Na tohle potřebujete plnou správu adresáře.' : 'Tento adresář můžete jen číst.'); return false; } return true; };
      const personal = b.personal;
      const touch = () => { b.updatedAt = Date.now(); save(); };
      switch (action) {
        case 'peers':
          return send(res, 200, { ...page(url, b.contacts.map((c) => contactToClient(c, { personal }))), licensed_devices: 99999 });
        case 'tags':
          return send(res, 200, b.tags.map((t) => ({ name: t.name, color: hexToArgb(t.color) })));
        case 'peer/add': {
          if (!needRule(2)) return;
          const id = String(body.id || '').trim();
          if (!id) return fail(400, 'Chybí ID.');
          if (b.contacts.some((c) => c.id === id)) return fail(400, 'Kontakt s tímto ID už v adresáři je.');
          const d = db.devices.find((x) => x.id === id);
          const c = contactFromClient(b, body);
          if (d) { c.hostname = c.hostname || d.hostname; c.username = c.username || d.username; }
          if (!personal) c.hash = ''; else c.password = '';
          b.contacts.push(c);
          touch();
          return empty(res);
        }
        case 'peer/update': {
          if (!needRule(2)) return;
          const i = b.contacts.findIndex((c) => c.id === String(body.id || ''));
          if (i < 0) return fail(404, 'Kontakt nenalezen.');
          b.contacts[i] = contactFromClient(b, body, b.contacts[i]);
          touch();
          return empty(res);
        }
        case 'peer': {
          if (method !== 'DELETE' || !needRule(2)) return method === 'DELETE' ? undefined : fail(405, 'Method not allowed');
          const ids = new Set(Array.isArray(body) ? body.map(String) : []);
          b.contacts = b.contacts.filter((c) => !ids.has(c.id));
          touch();
          return empty(res);
        }
        case 'tag/add': {
          if (!needRule(2)) return;
          const name = String(body.name || '').trim().slice(0, 40);
          if (!name) return fail(400, 'Chybí název štítku.');
          if (b.tags.some((t) => t.name === name)) return fail(400, 'Štítek s tímto názvem už existuje.');
          b.tags.push({ name, color: body.color != null ? argbToHex(body.color) : '#3b82f6' });
          touch();
          return empty(res);
        }
        case 'tag/rename': {
          if (!needRule(2)) return;
          const t = b.tags.find((x) => x.name === body.old);
          const nn = String(body.new || '').trim().slice(0, 40);
          if (!t) return fail(404, 'Štítek nenalezen.');
          if (!nn || b.tags.some((x) => x.name === nn)) return fail(400, 'Štítek s tímto názvem už existuje.');
          b.contacts.forEach((c) => { c.tags = c.tags.map((x) => (x === t.name ? nn : x)); });
          t.name = nn;
          touch();
          return empty(res);
        }
        case 'tag/update': {
          if (!needRule(2)) return;
          const t = b.tags.find((x) => x.name === body.name);
          if (!t) return fail(404, 'Štítek nenalezen.');
          t.color = argbToHex(body.color);
          touch();
          return empty(res);
        }
        case 'tag': {
          if (method !== 'DELETE') return fail(405, 'Method not allowed');
          if (!needRule(3)) return;
          const names = new Set(Array.isArray(body) ? body.map(String) : []);
          b.tags = b.tags.filter((t) => !names.has(t.name));
          b.contacts.forEach((c) => { c.tags = c.tags.filter((t) => !names.has(t)); });
          touch();
          return empty(res);
        }
        default:
          return fail(404, 'Not found');
      }
    }
    if (p.startsWith('/api/ab/')) return fail(404, 'Not found');

    // Accounts / devices / device groups shown in the app's "Accessible devices" tab
    if (p === '/api/users' && method === 'GET') {
      if (!need()) return;
      return send(res, 200, page(url, visibleUsers(db, user).filter((u) => u.status !== 0).map(clientUser)));
    }
    if (p === '/api/peers' && method === 'GET') {
      if (!need()) return;
      const list = visibleDevices(db, user).map((d) => {
        const owner = db.users.find((u) => u.id === d.userId);
        const g = db.deviceGroups.find((x) => x.id === d.groupId);
        return { id: d.id, user: owner?.username || '', user_name: owner?.name || '', device_group_name: g ? g.name : '', info: { username: d.username, os: d.os, device_name: d.hostname }, status: 1, note: d.note || '' };
      });
      return send(res, 200, page(url, list));
    }
    if (p === '/api/device-group/accessible') {
      if (!need()) return;
      const ids = new Set(visibleDevices(db, user).map((d) => d.groupId).filter(Boolean));
      return send(res, 200, page(url, db.deviceGroups.filter((g) => user.isAdmin || ids.has(g.id)).map((g) => ({ name: g.name }))));
    }
    return fail(404, 'Not found');
  }

  // ---- admin web API ----
  async function adminApi(req, res, url) {
    const name = url.pathname.slice('/admin-api/'.length);
    if (name === 'ping') return send(res, 200, { app: 'rdadmin', version: 2 });
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    if (name === 'importLejianwen') return importUpload(req, res);
    if (name === 'restoreUpload') return restoreUpload(req, res);
    const body = await readBody(req);
    const args = Array.isArray(body.args) ? body.args : [];
    if (name === 'login') {
      const r = await loginGuarded(req, args[0], args[1], { client: args[2] === 'webclient' ? 'webclient' : 'web', platform: String(req.headers['user-agent'] || '').slice(0, 120) }, args[3] || '');
      save();
      return send(res, 200, { token: r.token, user: ops.me(db, r.user) });
    }
    if (name === 'register') {
      if (!db.settings.allowRegister) throw new ApiError(403, 'Registrace je vypnutá. Účet vám založí správce.');
      checkLock(req);
      const d = args[0] || {};
      const u = await createUser(db, hasher, { username: d.username, password: d.password, name: d.name, email: d.email });
      const token = issueToken(db, u, { ip: ipOf(req), client: 'web', method: 'registrace' });
      noteFail(req); // counts towards the limit so one address can't create accounts endlessly
      save();
      return send(res, 200, { token, user: ops.me(db, u) });
    }
    if (name === 'publicInfo') return send(res, 200, { allowRegister: !!db.settings.allowRegister, providers: loginOptionsList(), webClient: db.settings.webClient !== false });
    if (name === 'sharedPeer') return send(res, 200, sharedPeer(db, args[0]));
    if (name === 'logout') { logout(db, bearer(req)); save(); return send(res, 200, { ok: true }); }
    const actor = userByToken(db, bearer(req));
    if (name === 'oauthBindUrl') {
      if (!actor) throw new ApiError(401, 'Nejste přihlášen.');
      const o = providerByName(args[0]);
      if (!o) throw new ApiError(404, 'Neznámý poskytovatel.');
      const r = await oauth.begin(o, originOf(req) + '/api/oidc/callback', { action: 'bind', bindUserId: actor.id });
      return send(res, 200, { url: r.url });
    }
    if (name === 'serverInfo') {
      if (!actor) throw new ApiError(401, 'Nejste přihlášen.');
      return send(res, 200, { mode: 'server', callback: originOf(req) + '/api/oidc/callback', hbbsWs, hbbrWs });
    }
    // ---- backup & restore (admin) ----
    if (['backupList', 'backupNow', 'backupDownload', 'backupRestore', 'backupDelete'].includes(name)) {
      if (!actor) throw new ApiError(401, 'Nejste přihlášen.');
      if (!actor.isAdmin) throw new ApiError(403, 'Na tohle potřebujete práva správce.');
      fs.mkdirSync(backupDir, { recursive: true });
      const pick = (n) => {
        const f = String(n || '');
        if (!/^[\w.-]+\.json$/.test(f) || !fs.existsSync(path.join(backupDir, f))) throw new ApiError(404, 'Záloha nenalezena.');
        return path.join(backupDir, f);
      };
      if (name === 'backupList') {
        const list = fs.readdirSync(backupDir).filter((f) => f.endsWith('.json')).map((f) => {
          const st = fs.statSync(path.join(backupDir, f));
          return { name: f, size: st.size, at: st.mtimeMs, kind: f.startsWith('data-') ? 'auto' : f.startsWith('rucni-') ? 'manual' : 'before' };
        }).sort((a, b) => b.at - a.at);
        return send(res, 200, { list, keepDays: KEEP_BACKUPS, dir: backupDir });
      }
      if (name === 'backupNow') {
        save();
        const f = `rucni-${stamp()}.json`;
        fs.copyFileSync(file, path.join(backupDir, f));
        return send(res, 200, { name: f });
      }
      if (name === 'backupDownload') {
        const f = args[0] ? pick(args[0]) : (save(), file);
        const fname = args[0] ? path.basename(f) : `rustdesk-zaloha-${stamp()}.json`;
        return send(res, 200, fs.readFileSync(f), 'application/json; charset=utf-8', { 'Content-Disposition': `attachment; filename="${fname}"` });
      }
      if (name === 'backupDelete') {
        fs.rmSync(pick(args[0]));
        return send(res, 200, { ok: true });
      }
      if (name === 'backupRestore') {
        restoreFrom(fs.readFileSync(pick(args[0]), 'utf8'), actor);
        return send(res, 200, { ok: true });
      }
    }
    const fn = Object.prototype.hasOwnProperty.call(ops, name) ? ops[name] : null;
    if (!fn) return send(res, 404, { error: 'Neznámá akce.' });
    const result = WITH_HASHER.has(name) ? await fn(db, actor, hasher, ...args) : await fn(db, actor, ...args);
    if (!READ_ONLY.test(name)) save();
    return send(res, 200, result ?? null);
  }

  // Replaces all data with a backup (JSON text). The current data is saved aside first.
  function restoreFrom(text, actor) {
    let next;
    try { next = JSON.parse(text); } catch { throw new ApiError(400, 'Soubor není záloha této administrace (neplatný JSON).'); }
    if (!next || !Array.isArray(next.users) || !Array.isArray(next.books) || !next.users.length) throw new ApiError(400, 'Soubor není záloha této administrace (chybí uživatelé nebo adresáře).');
    migrateDb(next);
    if (!next.users.some((u) => u.isAdmin && u.status !== 0)) throw new ApiError(400, 'V záloze není žádný aktivní správce – po obnově by se nikdo nepřihlásil.');
    fs.mkdirSync(backupDir, { recursive: true });
    fs.writeFileSync(path.join(backupDir, `pred-obnovou-${stamp()}.json`), JSON.stringify(db));
    for (const k of Object.keys(db)) delete db[k];
    Object.assign(db, next);
    save();
    log(`Data obnovena ze zálohy (${actor.username}).`);
  }
  async function restoreUpload(req, res) {
    const actor = userByToken(db, bearer(req));
    if (!actor) throw new ApiError(401, 'Nejste přihlášen.');
    if (!actor.isAdmin) throw new ApiError(403, 'Na tohle potřebujete práva správce.');
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 300 * 1024 * 1024) throw new ApiError(413, 'Příliš velký požadavek.');
      chunks.push(c);
    }
    restoreFrom(Buffer.concat(chunks).toString('utf8'), actor);
    return send(res, 200, { ok: true });
  }

  // Admin uploads rustdeskapi.db from lejianwen/rustdesk-api (raw body); a backup is made first.
  async function importUpload(req, res) {
    const actor = userByToken(db, bearer(req));
    if (!actor) throw new ApiError(401, 'Nejste přihlášen.');
    if (!actor.isAdmin) throw new ApiError(403, 'Na tohle potřebujete práva správce.');
    const tmp = path.join(os.tmpdir(), `rdimport-${crypto.randomBytes(6).toString('hex')}.db`);
    try {
      await new Promise((resolve, reject) => {
        let size = 0;
        const out = fs.createWriteStream(tmp);
        req.on('data', (c) => { size += c.length; if (size > 500 * 1024 * 1024) { reject(new ApiError(413, 'Příliš velký požadavek.')); req.destroy(); } });
        req.pipe(out);
        out.on('finish', resolve);
        out.on('error', reject);
        req.on('error', reject);
      });
      const head = Buffer.alloc(16);
      const fd = fs.openSync(tmp, 'r');
      fs.readSync(fd, head, 0, 16, 0);
      fs.closeSync(fd);
      if (!head.toString('latin1').startsWith('SQLite format 3')) throw new ApiError(400, 'Soubor není databáze SQLite. Nahrajte rustdeskapi.db ze složky data starého serveru.');
      fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'backups', `pred-prevodem-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(db));
      const stats = await importLejianwen(db, tmp);
      save();
      log('Převod z rustdesk-api: ' + JSON.stringify(stats));
      return send(res, 200, stats);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(400, 'Převod se nepovedl: ' + e.message);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }

  function serveStatic(req, res, url) {
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Bad request', 'text/plain'); }
    let f = path.normalize(path.join(staticDir, rel));
    if (!f.startsWith(staticDir)) return send(res, 403, 'Forbidden', 'text/plain');
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) {
      if (path.extname(rel)) return send(res, 404, 'Not found', 'text/plain');
      f = path.join(staticDir, rel.startsWith('/webclient') ? 'webclient/index.html' : 'index.html');
    }
    if (!fs.existsSync(f)) return send(res, 500, 'Spusťte nejdřív "npm run build".', 'text/plain; charset=utf-8');
    const ext = path.extname(f);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      ...(ext === '.html' ? { 'X-Frame-Options': 'SAMEORIGIN' } : {}),
    });
    fs.createReadStream(f).pipe(res);
  }

  // Rescue commands from the server's shell (server/cli.mjs). Only someone who can read the data folder
  // knows the key, so this works for `docker compose exec` but not from outside.
  const cliKeyFile = path.join(dataDir, '.cli-key');
  const cliKey = crypto.randomBytes(32).toString('hex');
  try { fs.writeFileSync(cliKeyFile, cliKey, { mode: 0o600 }); } catch (e) { log('Nelze zapsat ' + cliKeyFile + ': ' + e.message); }
  const cliApi = async (req, res, url) => {
    const given = Buffer.from(String(req.headers['x-cli-key'] || ''));
    if (req.method !== 'POST' || given.length !== cliKey.length || !crypto.timingSafeEqual(given, Buffer.from(cliKey))) return send(res, 404, { error: 'Nenalezeno.' });
    const body = await readBody(req);
    try {
      const r = await runCliCommand(db, hasher, url.pathname.slice('/cli-api/'.length), Array.isArray(body.args) ? body.args.map(String) : [], { unlock: () => fails.clear() });
      if (r.changed) save();
      return send(res, 200, { text: r.text });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/cli-api/')) return await cliApi(req, res, url);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return await rustdeskApi(req, res, url);
      if (url.pathname.startsWith('/admin-api/')) return await adminApi(req, res, url);
      return serveStatic(req, res, url);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 500;
      if (status === 500) log(e);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Chyba serveru.' : e.message, ...(e.needOtp ? { needOtp: true } : {}) });
    }
  });

  // ---- WebSocket bridge for the web client: /ws/id -> hbbs (21118), /ws/relay -> hbbr (21119) ----
  // The browser then only talks to this server's own address, so HTTPS in front of it covers everything.
  server.on('upgrade', (req, socket, head) => {
    const p = new URL(req.url, 'http://localhost').pathname.replace(/\/+$/, '');
    const target = p === '/ws/id' ? hbbsWs : p === '/ws/relay' ? hbbrWs : null;
    if (!target || db.settings.webClient === false) { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
    const [host, port] = target.includes(':') ? [target.slice(0, target.lastIndexOf(':')), Number(target.slice(target.lastIndexOf(':') + 1))] : [target, 80];
    const upstream = net.connect(port, host, () => {
      let head0 = `GET / HTTP/1.1\r\n`;
      const skip = new Set(['host', 'x-forwarded-for']);
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        if (skip.has(req.rawHeaders[i].toLowerCase())) continue;
        head0 += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
      }
      head0 += `Host: ${target}\r\nX-Forwarded-For: ${ipOf(req)}\r\n\r\n`;
      upstream.write(head0);
      if (head && head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    const close = () => { socket.destroy(); upstream.destroy(); };
    upstream.on('error', (e) => { log(`Webový klient: ${target} nedostupný (${e.code || e.message}). Běží RustDesk Server?`); if (!socket.destroyed) socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); close(); });
    socket.on('error', close);
    upstream.setTimeout(0);
    socket.setTimeout(0);
  });

  backup();
  server.on('close', () => { clearInterval(backupTimer); clearInterval(flushTimer); if (dirty) { try { save(); } catch (e) { log('Uložení při ukončení selhalo: ' + e.message); } } });
  return { server, db, backup, save };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT || 21114);
  const host = process.env.HOST || '0.0.0.0';
  const { server, save } = await createApp({ dataDir: path.resolve(process.env.DATA_DIR || path.resolve(here, '..', 'data')) });
  server.listen(port, host, () => console.log(`Administrace, API server a webový klient běží na http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
  const stop = () => { save(); process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
