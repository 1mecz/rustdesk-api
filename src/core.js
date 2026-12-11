// Shared data logic: used by the browser demo (localStorage) and by the Node server (data.json).
// Every operation takes the database object, the acting user and arguments; it throws ApiError on problems.

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const PLATFORMS = ['Windows', 'Linux', 'Mac OS', 'Android', 'iOS'];
export const ONLINE_MS = 90 * 1000;
export const RULES = { 1: 'Jen čtení', 2: 'Čtení a úpravy', 3: 'Plná správa' };
export const LOG_CAP = 5000;
export const CONN_TYPES = { 0: 'Vzdálená plocha', 1: 'Přenos souborů', 2: 'Přesměrování portu', 3: 'RDP', 4: 'Kamera', 5: 'Terminál' };

export function newId(prefix = 'id') {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rnd}`;
}

export function randomToken(len = 32) {
  const a = new Uint8Array(len);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- one-time codes (TOTP, RFC 6238: SHA-1, 6 digits, 30 s) ----------
function sha1(bytes) {
  const ml = bytes.length;
  const withPad = new Uint8Array(((ml + 9 + 63) >> 6) << 6);
  withPad.set(bytes);
  withPad[ml] = 0x80;
  const bits = ml * 8;
  const dv = new DataView(withPad.buffer);
  dv.setUint32(withPad.length - 4, bits >>> 0);
  dv.setUint32(withPad.length - 8, Math.floor(bits / 2 ** 32));
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let off = 0; off < withPad.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const ov = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((h, i) => ov.setUint32(i * 4, h));
  return out;
}
function hmacSha1(key, msg) {
  if (key.length > 64) key = sha1(key);
  const k = new Uint8Array(64);
  k.set(key);
  const inner = new Uint8Array(64 + msg.length);
  const outer = new Uint8Array(64 + 20);
  for (let i = 0; i < 64; i++) { inner[i] = k[i] ^ 0x36; outer[i] = k[i] ^ 0x5c; }
  inner.set(msg, 64);
  outer.set(sha1(inner), 64);
  return sha1(outer);
}
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(bytes) {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(str) {
  const s = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
export function totpCode(secret, step) {
  const msg = new Uint8Array(8);
  const dv = new DataView(msg.buffer);
  dv.setUint32(0, Math.floor(step / 2 ** 32));
  dv.setUint32(4, step >>> 0);
  const h = hmacSha1(base32Decode(secret), msg);
  const o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1000000).padStart(6, '0');
}
// Accepts the code for the current 30 s step or one step either side (clock drift); a code that was
// already used cannot be used again. Returns true and remembers the step on success.
export function checkTotp(u, code, now = Date.now()) {
  const c = String(code || '').replace(/\s+/g, '');
  if (!u.totpSecret || !/^\d{6}$/.test(c)) return false;
  const step = Math.floor(now / 30000);
  for (const s of [step, step - 1, step + 1]) {
    if (totpCode(u.totpSecret, s) === c && s > (u.totpLastStep || 0)) { u.totpLastStep = s; return true; }
  }
  return false;
}
export function newTotpSecret() {
  const a = new Uint8Array(20);
  globalThis.crypto.getRandomValues(a);
  return base32Encode(a);
}

export function emptyDb() {
  return {
    version: 2,
    users: [],
    groups: [],
    deviceGroups: [],
    books: [],
    devices: [],
    tokens: [],
    loginLogs: [],
    connLogs: [],
    fileLogs: [],
    shareLinks: [],
    oauth: [],
    settings: { idServer: '', relayServer: '', apiServer: '', key: '', allowRegister: false, webClient: true },
  };
}

// Brings older data files up to date (adds new lists, renames fields). Safe to run on every start.
export function migrateDb(db) {
  const base = emptyDb();
  for (const k of Object.keys(base)) if (db[k] == null) db[k] = base[k];
  db.settings = { ...base.settings, ...db.settings };
  db.version = 2;
  for (const b of db.books) {
    if ('synced' in b) { b.personal = !!b.synced; delete b.synced; }
    b.personal = !!b.personal;
    b.shares = Array.isArray(b.shares) ? b.shares : [];
    b.note = b.note || '';
    b.tags = b.tags || [];
    b.contacts = b.contacts || [];
  }
  for (const u of db.users) {
    if (u.groupId === undefined) u.groupId = null;
    u.oauth = Array.isArray(u.oauth) ? u.oauth : [];
    ensurePersonal(db, u);
  }
  for (const d of db.devices) if (d.groupId === undefined) d.groupId = null;
  return db;
}

function ensurePersonal(db, u) {
  const own = db.books.filter((b) => b.ownerId === u.id);
  if (!own.length) {
    db.books.push(newBook(u.id, 'Můj adresář', true));
  } else if (own.filter((b) => b.personal).length !== 1) {
    const keep = own.find((b) => b.personal) || own[0];
    own.forEach((b) => { b.personal = b === keep; });
  }
}

function newBook(ownerId, name, personal) {
  return { id: newId('b'), name, ownerId, personal, note: '', shares: [], tags: [], contacts: [], updatedAt: Date.now() };
}

function clean(s, max = 200) {
  return String(s ?? '').trim().slice(0, max);
}

function pushCapped(list, item) {
  list.push(item);
  if (list.length > LOG_CAP) list.splice(0, list.length - LOG_CAP);
}

export function publicUser(u) {
  if (!u) return null;
  return { id: u.id, username: u.username, name: u.name, email: u.email, note: u.note || '', isAdmin: !!u.isAdmin, status: u.status, groupId: u.groupId || null };
}

function requireActor(actor) {
  if (!actor) throw new ApiError(401, 'Nejste přihlášen.');
}
function requireAdmin(actor) {
  requireActor(actor);
  if (!actor.isAdmin) throw new ApiError(403, 'Na tohle potřebujete práva správce.');
}

// ---------- address book permissions ----------
// 0 = no access, 1 = read, 2 = read + edit, 3 = full control (owner, admin)
export function bookRule(db, actor, b) {
  if (!actor || !b) return 0;
  if (actor.isAdmin || b.ownerId === actor.id) return 3;
  let r = 0;
  for (const s of b.shares || []) {
    if ((s.kind === 'user' && s.id === actor.id) || (s.kind === 'group' && actor.groupId && s.id === actor.groupId)) r = Math.max(r, Number(s.rule) || 0);
  }
  return Math.min(r, 3);
}

export function findBook(db, actor, bookId, need = 1) {
  requireActor(actor);
  const b = db.books.find((x) => x.id === bookId);
  const r = bookRule(db, actor, b);
  if (!b || r === 0) throw new ApiError(404, 'Adresář nenalezen.');
  if (r < need) throw new ApiError(403, need >= 3 ? 'Na tohle potřebujete plnou správu adresáře.' : 'Tento adresář můžete jen číst.');
  return b;
}

export function accessibleBooks(db, actor) {
  if (!actor) return [];
  return db.books.filter((b) => bookRule(db, actor, b) > 0);
}

// ---------- users ----------
export async function createUser(db, hasher, data, { first = false } = {}) {
  const username = clean(data.username, 64);
  if (!/^[\w.@-]{2,64}$/.test(username)) throw new ApiError(400, 'Uživatelské jméno: 2–64 znaků, písmena, číslice, . _ - @');
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw new ApiError(400, 'Toto uživatelské jméno už existuje.');
  const pw = data.password == null ? null : String(data.password);
  if (!data.noPassword && (!pw || pw.length < 4)) throw new ApiError(400, 'Heslo musí mít aspoň 4 znaky.');
  const user = {
    id: newId('u'),
    username,
    name: clean(data.name, 100) || username,
    email: clean(data.email, 200),
    note: clean(data.note, 500),
    isAdmin: first ? true : !!data.isAdmin,
    status: data.status === 0 ? 0 : 1,
    groupId: db.groups.some((g) => g.id === data.groupId) ? data.groupId : null,
    password: pw ? await hasher.hash(pw) : '',
    oauth: [],
    createdAt: Date.now(),
  };
  db.users.push(user);
  db.books.push(newBook(user.id, 'Můj adresář', true));
  return user;
}

export function checkPassword(db, hasher, username, password) {
  const u = db.users.find((x) => x.username.toLowerCase() === clean(username, 64).toLowerCase());
  return (async () => {
    if (!u || !u.password || !(await hasher.verify(String(password ?? ''), u.password))) return null;
    if (hasher.needsRehash && hasher.needsRehash(u.password)) u.password = await hasher.hash(String(password)); // imported hash -> scrypt
    return u;
  })();
}

// Creates a login token and a login-log line. meta: { ip, client ('web'|'app'|'webclient'), deviceId, uuid, platform, method }
export function issueToken(db, u, meta = {}) {
  if (u.status === 0) throw new ApiError(403, 'Účet je zablokovaný.');
  const token = randomToken(24);
  const now = Date.now();
  db.tokens.push({ token, userId: u.id, createdAt: now, lastUsed: now, ip: meta.ip || '', client: meta.client || 'web', deviceId: meta.deviceId || '', uuid: meta.uuid || '', platform: meta.platform || '' });
  if (db.tokens.length > 2000) db.tokens = db.tokens.slice(-2000);
  u.lastLogin = now;
  pushCapped(db.loginLogs, { id: newId('l'), userId: u.id, at: now, ip: meta.ip || '', client: meta.client || 'web', deviceId: meta.deviceId || '', platform: meta.platform || '', method: meta.method || 'heslo' });
  return token;
}

// otp: the 6-digit code from the authenticator app, needed when the account has one-time codes on.
export async function login(db, hasher, username, password, meta = {}, otp = '') {
  const u = await checkPassword(db, hasher, username, password);
  if (!u) throw new ApiError(401, 'Špatné jméno nebo heslo.');
  if (u.totpSecret) {
    if (!otp) { const e = new ApiError(401, 'Zadejte ověřovací kód z aplikace v telefonu.'); e.needOtp = true; throw e; }
    if (!checkTotp(u, otp)) { const e = new ApiError(401, 'Ověřovací kód nesouhlasí.'); e.needOtp = true; e.badOtp = true; throw e; }
  }
  const token = issueToken(db, u, meta);
  return { token, user: u };
}

export const TOKEN_IDLE_MS = 30 * 24 * 3600 * 1000; // a login unused for 30 days expires

export function userByToken(db, token) {
  if (!token) return null;
  const t = db.tokens.find((x) => x.token === token);
  if (!t) return null;
  const now = Date.now();
  if (now - (t.lastUsed || t.createdAt) > TOKEN_IDLE_MS) {
    db.tokens = db.tokens.filter((x) => x !== t);
    return null;
  }
  // refresh at most once an hour so reads don't rewrite data on every request
  if (now - (t.lastUsed || t.createdAt) > 3600 * 1000) t.lastUsed = now;
  const u = db.users.find((x) => x.id === t.userId);
  return u && u.status !== 0 ? u : null;
}

export function logout(db, token) {
  db.tokens = db.tokens.filter((x) => x.token !== token);
}

const userName = (db, id) => (db.users.find((u) => u.id === id) || {}).name || '';
const groupName = (db, id) => (db.groups.find((g) => g.id === id) || {}).name || '';
const devGroupName = (db, id) => (db.deviceGroups.find((g) => g.id === id) || {}).name || '';

// Devices the user may see: admin all; own; plus devices of people in the same "shared" group.
export function visibleDevices(db, actor) {
  if (!actor) return [];
  if (actor.isAdmin) return db.devices;
  const g = db.groups.find((x) => x.id === actor.groupId);
  const mates = g && g.shared ? new Set(db.users.filter((u) => u.groupId === g.id).map((u) => u.id)) : new Set([actor.id]);
  return db.devices.filter((d) => d.userId && mates.has(d.userId));
}
export function visibleUsers(db, actor) {
  if (!actor) return [];
  if (actor.isAdmin) return db.users;
  const g = db.groups.find((x) => x.id === actor.groupId);
  if (g && g.shared) return db.users.filter((u) => u.groupId === g.id);
  return [actor];
}

const sortNewest = (list, key = 'at') => [...list].sort((a, b) => (b[key] || 0) - (a[key] || 0));

export const ops = {
  me(db, actor) {
    requireActor(actor);
    return { ...publicUser(actor), groupName: groupName(db, actor.groupId), hasPassword: !!actor.password, otp: !!actor.totpSecret, oauth: (actor.oauth || []).map((o) => ({ provider: o.provider, name: o.name || '' })) };
  },

  // ---------- one-time codes (2FA) ----------
  // Step 1: a new secret for the authenticator app (kept aside until the first code confirms it).
  otpSetup(db, actor) {
    requireActor(actor);
    actor.totpPending = newTotpSecret();
    const label = encodeURIComponent('RustDesk:' + actor.username);
    return { secret: actor.totpPending, uri: `otpauth://totp/${label}?secret=${actor.totpPending}&issuer=RustDesk&algorithm=SHA1&digits=6&period=30` };
  },
  // Step 2: the first code from the app switches one-time codes on.
  otpEnable(db, actor, code) {
    requireActor(actor);
    if (!actor.totpPending) throw new ApiError(400, 'Nejdřív si nechte vytvořit nový klíč.');
    const probe = { totpSecret: actor.totpPending };
    if (!checkTotp(probe, code)) throw new ApiError(400, 'Ověřovací kód nesouhlasí. Zkontrolujte čas v telefonu a zkuste další kód.');
    actor.totpSecret = actor.totpPending;
    actor.totpLastStep = probe.totpLastStep;
    delete actor.totpPending;
    return { ok: true };
  },
  // Switching off needs a current code (or an admin, see otpReset).
  otpDisable(db, actor, code) {
    requireActor(actor);
    if (!actor.totpSecret) return { ok: true };
    if (!checkTotp(actor, code)) throw new ApiError(400, 'Ověřovací kód nesouhlasí.');
    delete actor.totpSecret; delete actor.totpLastStep;
    return { ok: true };
  },
  // Admin: when someone loses the phone.
  otpReset(db, actor, userId) {
    requireAdmin(actor);
    const u = db.users.find((x) => x.id === userId);
    if (!u) throw new ApiError(404, 'Uživatel nenalezen.');
    delete u.totpSecret; delete u.totpLastStep; delete u.totpPending;
    return { ok: true };
  },

  stats(db, actor) {
    requireActor(actor);
    const books = ops.listBooks(db, actor);
    const devices = ops.listDevices(db, actor);
    const myDevIds = new Set(devices.map((d) => d.id));
    const active = db.connLogs.filter((c) => !c.closedAt && myDevIds.has(c.deviceId) && Date.now() - c.startedAt < 24 * 3600 * 1000).length;
    return {
      books: books.length,
      contacts: books.reduce((n, b) => n + b.count, 0),
      devices: devices.length,
      online: devices.filter((d) => d.online).length,
      users: actor.isAdmin ? db.users.length : 1,
      activeConns: active,
    };
  },

  // ---------- users ----------
  listUsers(db, actor) {
    requireAdmin(actor);
    return db.users.map((u) => ({ ...publicUser(u), groupName: groupName(db, u.groupId), lastLogin: u.lastLogin || null, books: db.books.filter((b) => b.ownerId === u.id).length, oauth: (u.oauth || []).map((o) => o.provider), otp: !!u.totpSecret }));
  },

  // Names only (for sharing pickers); any signed-in user may read them.
  listPeople(db, actor) {
    requireActor(actor);
    return {
      users: db.users.filter((u) => u.status !== 0).map((u) => ({ id: u.id, name: u.name, username: u.username })),
      groups: db.groups.map((g) => ({ id: g.id, name: g.name })),
    };
  },

  async saveUser(db, actor, hasher, data) {
    requireAdmin(actor);
    if (!data.id) return publicUser(await createUser(db, hasher, data));
    const u = db.users.find((x) => x.id === data.id);
    if (!u) throw new ApiError(404, 'Uživatel nenalezen.');
    if (u.id === actor.id && (data.isAdmin === false || data.status === 0)) throw new ApiError(400, 'Sám sobě nemůžete odebrat práva ani zablokovat účet.');
    u.name = clean(data.name, 100) || u.username;
    u.email = clean(data.email, 200);
    u.note = clean(data.note, 500);
    u.isAdmin = !!data.isAdmin;
    u.status = data.status === 0 ? 0 : 1;
    if ('groupId' in data) u.groupId = db.groups.some((g) => g.id === data.groupId) ? data.groupId : null;
    if (data.password) {
      if (String(data.password).length < 4) throw new ApiError(400, 'Heslo musí mít aspoň 4 znaky.');
      u.password = await hasher.hash(String(data.password));
      db.tokens = db.tokens.filter((t) => t.userId !== u.id);
    }
    if (u.status === 0) db.tokens = db.tokens.filter((t) => t.userId !== u.id);
    return publicUser(u);
  },

  deleteUser(db, actor, id) {
    requireAdmin(actor);
    if (id === actor.id) throw new ApiError(400, 'Nemůžete smazat sám sebe.');
    db.users = db.users.filter((u) => u.id !== id);
    db.books = db.books.filter((b) => b.ownerId !== id);
    db.books.forEach((b) => { b.shares = b.shares.filter((s) => !(s.kind === 'user' && s.id === id)); });
    db.tokens = db.tokens.filter((t) => t.userId !== id);
    db.shareLinks = db.shareLinks.filter((s) => s.userId !== id);
    db.devices.forEach((d) => { if (d.userId === id) d.userId = null; });
    return { ok: true };
  },

  async changePassword(db, actor, hasher, oldPassword, newPassword) {
    requireActor(actor);
    if (actor.password && !(await hasher.verify(String(oldPassword ?? ''), actor.password))) throw new ApiError(400, 'Současné heslo nesouhlasí.');
    if (!newPassword || String(newPassword).length < 4) throw new ApiError(400, 'Nové heslo musí mít aspoň 4 znaky.');
    actor.password = await hasher.hash(String(newPassword));
    return { ok: true };
  },

  // ---------- user groups ----------
  listGroups(db, actor) {
    requireAdmin(actor);
    return db.groups.map((g) => ({ ...g, members: db.users.filter((u) => u.groupId === g.id).length }));
  },
  saveGroup(db, actor, data) {
    requireAdmin(actor);
    const name = clean(data.name, 60);
    if (!name) throw new ApiError(400, 'Zadejte název skupiny.');
    if (db.groups.some((g) => g.name.toLowerCase() === name.toLowerCase() && g.id !== data.id)) throw new ApiError(400, 'Skupina s tímto názvem už existuje.');
    let g = data.id ? db.groups.find((x) => x.id === data.id) : null;
    if (data.id && !g) throw new ApiError(404, 'Skupina nenalezena.');
    if (!g) { g = { id: newId('g'), createdAt: Date.now() }; db.groups.push(g); }
    g.name = name;
    g.note = clean(data.note, 300);
    g.shared = !!data.shared;
    return { id: g.id };
  },
  deleteGroup(db, actor, id) {
    requireAdmin(actor);
    db.groups = db.groups.filter((g) => g.id !== id);
    db.users.forEach((u) => { if (u.groupId === id) u.groupId = null; });
    db.books.forEach((b) => { b.shares = b.shares.filter((s) => !(s.kind === 'group' && s.id === id)); });
    return { ok: true };
  },

  // ---------- device groups ----------
  listDeviceGroups(db, actor) {
    requireActor(actor);
    return db.deviceGroups.map((g) => ({ ...g, devices: db.devices.filter((d) => d.groupId === g.id).length }));
  },
  saveDeviceGroup(db, actor, data) {
    requireAdmin(actor);
    const name = clean(data.name, 60);
    if (!name) throw new ApiError(400, 'Zadejte název skupiny.');
    if (db.deviceGroups.some((g) => g.name.toLowerCase() === name.toLowerCase() && g.id !== data.id)) throw new ApiError(400, 'Skupina s tímto názvem už existuje.');
    let g = data.id ? db.deviceGroups.find((x) => x.id === data.id) : null;
    if (data.id && !g) throw new ApiError(404, 'Skupina nenalezena.');
    if (!g) { g = { id: newId('dg'), createdAt: Date.now() }; db.deviceGroups.push(g); }
    g.name = name;
    g.note = clean(data.note, 300);
    return { id: g.id };
  },
  deleteDeviceGroup(db, actor, id) {
    requireAdmin(actor);
    db.deviceGroups = db.deviceGroups.filter((g) => g.id !== id);
    db.devices.forEach((d) => { if (d.groupId === id) d.groupId = null; });
    return { ok: true };
  },

  // ---------- address books ----------
  listBooks(db, actor) {
    requireActor(actor);
    return accessibleBooks(db, actor).map((b) => ({
      id: b.id, name: b.name, note: b.note || '', ownerId: b.ownerId, owner: userName(db, b.ownerId) || '?', personal: !!b.personal,
      rule: bookRule(db, actor, b), mine: b.ownerId === actor.id, shared: b.ownerId !== actor.id,
      shares: bookRule(db, actor, b) >= 3 ? b.shares.map((s) => ({ ...s, name: s.kind === 'user' ? userName(db, s.id) : groupName(db, s.id) })) : [],
      tags: b.tags, count: b.contacts.length, updatedAt: b.updatedAt,
    }));
  },

  saveBook(db, actor, data) {
    requireActor(actor);
    const name = clean(data.name, 100);
    if (!name) throw new ApiError(400, 'Zadejte název adresáře.');
    let b;
    if (data.id) {
      b = findBook(db, actor, data.id, 3);
      b.name = name;
    } else {
      const ownerId = actor.isAdmin && data.ownerId ? data.ownerId : actor.id;
      if (!db.users.some((u) => u.id === ownerId)) throw new ApiError(400, 'Vlastník neexistuje.');
      b = newBook(ownerId, name, !db.books.some((x) => x.ownerId === ownerId));
      db.books.push(b);
    }
    if ('note' in data) b.note = clean(data.note, 500);
    if (data.personal) db.books.forEach((x) => { if (x.ownerId === b.ownerId) x.personal = x.id === b.id; });
    b.updatedAt = Date.now();
    return { id: b.id };
  },

  saveShares(db, actor, bookId, shares) {
    const b = findBook(db, actor, bookId, 3);
    if (b.personal) throw new ApiError(400, 'Osobní adresář se nesdílí. Vytvořte pro sdílení samostatný adresář.');
    const seen = new Set();
    b.shares = (Array.isArray(shares) ? shares : []).filter((s) => {
      const ok = (s.kind === 'user' && db.users.some((u) => u.id === s.id) && s.id !== b.ownerId) || (s.kind === 'group' && db.groups.some((g) => g.id === s.id));
      const key = s.kind + ':' + s.id;
      if (!ok || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map((s) => ({ kind: s.kind, id: s.id, rule: [1, 2, 3].includes(Number(s.rule)) ? Number(s.rule) : 1 }));
    b.updatedAt = Date.now();
    return { ok: true };
  },

  deleteBook(db, actor, id) {
    const b = findBook(db, actor, id, 3);
    db.books = db.books.filter((x) => x.id !== id);
    db.shareLinks = db.shareLinks.filter((s) => s.bookId !== id);
    if (b.personal) {
      const next = db.books.find((x) => x.ownerId === b.ownerId);
      if (next) next.personal = true;
      else db.books.push(newBook(b.ownerId, 'Můj adresář', true));
    }
    return { ok: true };
  },

  saveTag(db, actor, bookId, data) {
    const b = findBook(db, actor, bookId, 2);
    const name = clean(data.name, 40);
    if (!name) throw new ApiError(400, 'Zadejte název štítku.');
    const color = /^#[0-9a-f]{6}$/i.test(data.color || '') ? data.color : '#3b82f6';
    const old = data.oldName ? b.tags.find((t) => t.name === data.oldName) : null;
    if (old) {
      if (name !== old.name && b.tags.some((t) => t.name === name)) throw new ApiError(400, 'Štítek s tímto názvem už existuje.');
      b.contacts.forEach((c) => { c.tags = c.tags.map((t) => (t === old.name ? name : t)); });
      old.name = name;
      old.color = color;
    } else {
      if (b.tags.some((t) => t.name === name)) throw new ApiError(400, 'Štítek s tímto názvem už existuje.');
      b.tags.push({ name, color });
    }
    b.updatedAt = Date.now();
    return { ok: true };
  },

  deleteTag(db, actor, bookId, name) {
    const b = findBook(db, actor, bookId, 3);
    b.tags = b.tags.filter((t) => t.name !== name);
    b.contacts.forEach((c) => { c.tags = c.tags.filter((t) => t !== name); });
    b.updatedAt = Date.now();
    return { ok: true };
  },

  // ---------- contacts ----------
  listContacts(db, actor, bookId) {
    const b = findBook(db, actor, bookId, 1);
    const devs = new Map(db.devices.map((d) => [d.id, d]));
    const now = Date.now();
    return b.contacts.map((c) => {
      const d = devs.get(c.id);
      const { hash, password, ...rest } = c;
      return { ...rest, hasPassword: !!(hash || password), online: !!(d && now - d.lastSeen < ONLINE_MS), lastSeen: d ? d.lastSeen : null };
    });
  },

  saveContact(db, actor, bookId, data) {
    const b = findBook(db, actor, bookId, 2);
    const id = clean(data.id, 40).replace(/\s+/g, '');
    if (!id) throw new ApiError(400, 'Zadejte RustDesk ID.');
    if (!/^[\w.-]+$/.test(id)) throw new ApiError(400, 'ID smí obsahovat jen písmena, číslice, tečku, pomlčku a podtržítko.');
    const key = data.key || null; // original id when editing
    if (id !== key && b.contacts.some((c) => c.id === id)) throw new ApiError(400, 'Kontakt s tímto ID už v adresáři je.');
    const tags = Array.isArray(data.tags) ? data.tags.filter((t) => b.tags.some((x) => x.name === t)) : [];
    const c = {
      id,
      alias: clean(data.alias, 100),
      hostname: clean(data.hostname, 100),
      username: clean(data.username, 100),
      platform: PLATFORMS.includes(data.platform) ? data.platform : clean(data.platform, 40),
      tags,
      note: clean(data.note, 1000),
    };
    if (data.clearPassword) { c.hash = ''; c.password = ''; }
    if (data.password) c.password = clean(data.password, 200);
    const idx = key ? b.contacts.findIndex((x) => x.id === key) : -1;
    if (idx >= 0) b.contacts[idx] = { ...b.contacts[idx], ...c };
    else b.contacts.push({ hash: '', password: '', ...c, createdAt: Date.now() });
    b.updatedAt = Date.now();
    return { ok: true };
  },

  deleteContact(db, actor, bookId, id) {
    return ops.deleteContacts(db, actor, bookId, [id]);
  },

  deleteContacts(db, actor, bookId, ids) {
    const b = findBook(db, actor, bookId, 2);
    const set = new Set(Array.isArray(ids) ? ids : []);
    b.contacts = b.contacts.filter((c) => !set.has(c.id));
    b.updatedAt = Date.now();
    return { ok: true };
  },

  // mode: 'add' | 'remove' | 'set'
  tagContacts(db, actor, bookId, ids, tags, mode = 'add') {
    const b = findBook(db, actor, bookId, 2);
    const set = new Set(ids || []);
    const valid = (tags || []).filter((t) => b.tags.some((x) => x.name === t));
    b.contacts.forEach((c) => {
      if (!set.has(c.id)) return;
      if (mode === 'set') c.tags = [...valid];
      else if (mode === 'remove') c.tags = c.tags.filter((t) => !valid.includes(t));
      else c.tags = [...new Set([...c.tags, ...valid])];
    });
    b.updatedAt = Date.now();
    return { ok: true };
  },

  copyContacts(db, actor, fromBookId, ids, toBookId) {
    const from = findBook(db, actor, fromBookId, 1);
    const to = findBook(db, actor, toBookId, 2);
    let added = 0;
    for (const c of from.contacts.filter((x) => (ids || []).includes(x.id))) {
      if (to.contacts.some((x) => x.id === c.id)) continue;
      to.contacts.push({ ...c, tags: c.tags.filter((t) => to.tags.some((x) => x.name === t)), createdAt: Date.now() });
      added++;
    }
    to.updatedAt = Date.now();
    return { added };
  },

  addDevicesToBook(db, actor, bookId, deviceIds, tags = []) {
    const b = findBook(db, actor, bookId, 2);
    const visible = new Map(visibleDevices(db, actor).map((d) => [d.id, d]));
    let added = 0;
    for (const id of deviceIds || []) {
      const d = visible.get(id);
      if (!d || b.contacts.some((c) => c.id === id)) continue;
      b.contacts.push({ id, alias: d.hostname || '', hostname: d.hostname || '', username: d.username || '', platform: platformFromOs(d.os), tags: tags.filter((t) => b.tags.some((x) => x.name === t)), note: '', hash: '', password: '', createdAt: Date.now() });
      added++;
    }
    b.updatedAt = Date.now();
    return { added };
  },

  // ---------- devices ----------
  listDevices(db, actor) {
    requireActor(actor);
    const now = Date.now();
    return visibleDevices(db, actor)
      .map((d) => {
        const { conns, ...rest } = d;
        return { ...rest, owner: userName(db, d.userId), groupName: devGroupName(db, d.groupId), online: now - d.lastSeen < ONLINE_MS, conns: Array.isArray(conns) ? conns.length : 0 };
      })
      .sort((a, b) => b.lastSeen - a.lastSeen);
  },

  saveDevice(db, actor, data) {
    requireActor(actor);
    const d = db.devices.find((x) => x.id === data.id);
    if (!d || !visibleDevices(db, actor).includes(d)) throw new ApiError(404, 'Zařízení nenalezeno.');
    d.note = clean(data.note, 500);
    if (actor.isAdmin && 'userId' in data) d.userId = db.users.some((u) => u.id === data.userId) ? data.userId : null;
    if (actor.isAdmin && 'groupId' in data) d.groupId = db.deviceGroups.some((g) => g.id === data.groupId) ? data.groupId : null;
    return { ok: true };
  },

  deleteDevice(db, actor, id) {
    return ops.deleteDevices(db, actor, [id]);
  },
  deleteDevices(db, actor, ids) {
    requireActor(actor);
    const visible = new Set(visibleDevices(db, actor).filter((d) => actor.isAdmin || d.userId === actor.id).map((d) => d.id));
    const set = new Set((ids || []).filter((id) => visible.has(id)));
    db.devices = db.devices.filter((x) => !set.has(x.id));
    return { ok: true };
  },

  // Asks a device to end one of its incoming connections (sent with its next heartbeat).
  disconnectConn(db, actor, logId) {
    requireAdmin(actor);
    const c = db.connLogs.find((x) => x.id === logId);
    if (!c) throw new ApiError(404, 'Připojení nenalezeno.');
    const d = db.devices.find((x) => x.id === c.deviceId);
    if (!d) throw new ApiError(404, 'Zařízení nenalezeno.');
    d.kick = [...new Set([...(d.kick || []), Number(c.connId)])];
    c.kickRequested = Date.now();
    return { ok: true };
  },

  // ---------- sessions (login tokens) ----------
  listSessions(db, actor) {
    requireActor(actor);
    return db.tokens
      .filter((t) => actor.isAdmin || t.userId === actor.id)
      .map((t) => ({ id: t.token.slice(0, 12), userId: t.userId, user: userName(db, t.userId), createdAt: t.createdAt, lastUsed: t.lastUsed || t.createdAt, ip: t.ip || '', client: t.client || 'web', deviceId: t.deviceId || '', platform: t.platform || '' }))
      .sort((a, b) => b.lastUsed - a.lastUsed);
  },
  revokeSession(db, actor, id) {
    requireActor(actor);
    db.tokens = db.tokens.filter((t) => !(t.token.slice(0, 12) === id && (actor.isAdmin || t.userId === actor.id)));
    return { ok: true };
  },

  // ---------- logs ----------
  listLoginLogs(db, actor) {
    requireActor(actor);
    return sortNewest(db.loginLogs.filter((l) => actor.isAdmin || l.userId === actor.id)).slice(0, 2000).map((l) => ({ ...l, user: userName(db, l.userId) }));
  },
  listConnLogs(db, actor) {
    requireActor(actor);
    const vis = new Set(visibleDevices(db, actor).map((d) => d.id));
    const host = new Map(db.devices.map((d) => [d.id, d.hostname]));
    return sortNewest(db.connLogs.filter((c) => actor.isAdmin || vis.has(c.deviceId)), 'startedAt').slice(0, 2000)
      .map((c) => ({ ...c, hostname: host.get(c.deviceId) || '' }));
  },
  listFileLogs(db, actor) {
    requireActor(actor);
    const vis = new Set(visibleDevices(db, actor).map((d) => d.id));
    const host = new Map(db.devices.map((d) => [d.id, d.hostname]));
    return sortNewest(db.fileLogs.filter((c) => actor.isAdmin || vis.has(c.deviceId))).slice(0, 2000)
      .map((c) => ({ ...c, hostname: host.get(c.deviceId) || '' }));
  },
  clearLogs(db, actor, kind, ids) {
    requireAdmin(actor);
    const key = { login: 'loginLogs', conn: 'connLogs', file: 'fileLogs' }[kind];
    if (!key) throw new ApiError(400, 'Neznámý druh záznamů.');
    if (ids === 'all') db[key] = [];
    else { const set = new Set(ids || []); db[key] = db[key].filter((x) => !set.has(x.id)); }
    return { ok: true };
  },

  // ---------- share links (open one contact in the web client without an account) ----------
  listShareLinks(db, actor) {
    requireActor(actor);
    return sortNewest(db.shareLinks.filter((s) => actor.isAdmin || s.userId === actor.id), 'createdAt').map((s) => {
      const b = db.books.find((x) => x.id === s.bookId);
      const c = b && b.contacts.find((x) => x.id === s.contactId);
      return { id: s.id, token: s.token, contactId: s.contactId, alias: c ? (c.alias || c.hostname) : '', book: b ? b.name : '', user: userName(db, s.userId), createdAt: s.createdAt, expiresAt: s.expiresAt || 0, expired: !!(s.expiresAt && s.expiresAt < Date.now()), viewOnly: !!s.viewOnly };
    });
  },
  createShareLink(db, actor, data) {
    const b = findBook(db, actor, data.bookId, 2);
    const c = b.contacts.find((x) => x.id === data.contactId);
    if (!c) throw new ApiError(404, 'Kontakt nenalezen.');
    const password = clean(data.password, 200);
    if (!password && !c.hash && !c.password) throw new ApiError(400, 'Zadejte heslo vzdáleného počítače. Odkaz se pak připojí bez ptaní.');
    const hours = Number(data.hours) || 0;
    const s = { id: newId('s'), token: randomToken(20), userId: actor.id, bookId: b.id, contactId: c.id, password: password || c.password || '', hash: password ? '' : (c.hash || ''), viewOnly: !!data.viewOnly, createdAt: Date.now(), expiresAt: hours > 0 ? Date.now() + hours * 3600 * 1000 : 0 };
    db.shareLinks.push(s);
    return { id: s.id, token: s.token };
  },
  deleteShareLink(db, actor, id) {
    requireActor(actor);
    db.shareLinks = db.shareLinks.filter((s) => !(s.id === id && (actor.isAdmin || s.userId === actor.id)));
    return { ok: true };
  },

  // ---------- server settings ----------
  getSettings(db, actor) {
    requireActor(actor);
    const s = { ...db.settings };
    return s;
  },

  saveSettings(db, actor, data) {
    requireAdmin(actor);
    db.settings = {
      ...db.settings,
      idServer: clean(data.idServer, 200),
      relayServer: clean(data.relayServer, 200),
      apiServer: clean(data.apiServer, 200).replace(/\/+$/, ''),
      key: clean(data.key, 200),
      allowRegister: !!data.allowRegister,
      webClient: data.webClient !== false,
    };
    return { ...db.settings };
  },

  // ---------- sign-in providers (OAuth / OIDC) ----------
  listOauth(db, actor) {
    requireAdmin(actor);
    return db.oauth.map((o) => ({ ...o, clientSecret: o.clientSecret ? '••••••••' : '' }));
  },
  saveOauth(db, actor, data) {
    requireAdmin(actor);
    const kind = ['github', 'google', 'oidc'].includes(data.kind) ? data.kind : 'oidc';
    const name = clean(data.name, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!name) throw new ApiError(400, 'Zadejte krátký název (písmena a číslice), např. google.');
    if (db.oauth.some((o) => o.name === name && o.id !== data.id)) throw new ApiError(400, 'Poskytovatel s tímto názvem už existuje.');
    if (!clean(data.clientId)) throw new ApiError(400, 'Zadejte Client ID.');
    if (kind === 'oidc' && !/^https?:\/\//.test(clean(data.issuer, 300))) throw new ApiError(400, 'Zadejte adresu poskytovatele (Issuer), např. https://accounts.example.com');
    let o = data.id ? db.oauth.find((x) => x.id === data.id) : null;
    if (data.id && !o) throw new ApiError(404, 'Poskytovatel nenalezen.');
    if (!o) { o = { id: newId('o') }; db.oauth.push(o); }
    o.kind = kind;
    o.name = name;
    o.label = clean(data.label, 60) || name;
    o.clientId = clean(data.clientId, 300);
    if (data.clientSecret && data.clientSecret !== '••••••••') o.clientSecret = clean(data.clientSecret, 500);
    o.issuer = kind === 'google' ? 'https://accounts.google.com' : kind === 'github' ? '' : clean(data.issuer, 300).replace(/\/+$/, '');
    o.scopes = clean(data.scopes, 300);
    o.autoRegister = !!data.autoRegister;
    o.pkce = data.pkce !== false;
    return { id: o.id };
  },
  deleteOauth(db, actor, id) {
    requireAdmin(actor);
    const o = db.oauth.find((x) => x.id === id);
    db.oauth = db.oauth.filter((x) => x.id !== id);
    if (o) db.users.forEach((u) => { u.oauth = (u.oauth || []).filter((b) => b.provider !== o.name); });
    return { ok: true };
  },
  unbindOauth(db, actor, provider) {
    requireActor(actor);
    if (!actor.password && (actor.oauth || []).length <= 1) throw new ApiError(400, 'Nejdřív si nastavte heslo, jinak byste se nemohl přihlásit.');
    actor.oauth = (actor.oauth || []).filter((b) => b.provider !== provider);
    return { ok: true };
  },

  // ---------- web client ----------
  // Stores sha256(password + salt) (base64) after a successful connection, like the RustDesk app does.
  rememberPassword(db, actor, bookId, contactId, hash) {
    const b = findBook(db, actor, bookId, 2);
    const c = b.contacts.find((x) => x.id === contactId);
    if (!c) throw new ApiError(404, 'Kontakt nenalezen.');
    if (!/^[A-Za-z0-9+/=]{40,64}$/.test(String(hash || ''))) throw new ApiError(400, 'Neplatná data.');
    c.hash = String(hash);
    b.updatedAt = Date.now();
    return { ok: true };
  },

  webClientConfig(db, actor) {
    requireActor(actor);
    if (db.settings.webClient === false) throw new ApiError(403, 'Webový klient je v nastavení serveru vypnutý.');
    const books = accessibleBooks(db, actor);
    const devs = new Map(db.devices.map((d) => [d.id, d]));
    const now = Date.now();
    return {
      idServer: db.settings.idServer, key: db.settings.key,
      books: books.map((b) => ({
        id: b.id, name: b.name, personal: !!b.personal, mine: b.ownerId === actor.id, tags: b.tags,
        contacts: b.contacts.map((c) => {
          const d = devs.get(c.id);
          return { id: c.id, alias: c.alias, hostname: c.hostname, username: c.username, platform: c.platform, tags: c.tags, note: c.note, hash: c.hash || '', password: c.password || '', online: !!(d && now - d.lastSeen < ONLINE_MS) };
        }),
      })),
    };
  },
};

// Public: what a share link may reveal.
export function sharedPeer(db, token) {
  const s = db.shareLinks.find((x) => x.token === String(token || ''));
  if (!s) throw new ApiError(404, 'Odkaz neexistuje nebo byl zrušen.');
  if (s.expiresAt && s.expiresAt < Date.now()) throw new ApiError(410, 'Platnost odkazu vypršela.');
  if (db.settings.webClient === false) throw new ApiError(403, 'Webový klient je v nastavení serveru vypnutý.');
  const b = db.books.find((x) => x.id === s.bookId);
  const c = b && b.contacts.find((x) => x.id === s.contactId);
  return { idServer: db.settings.idServer, key: db.settings.key, peer: { id: s.contactId, alias: c ? c.alias : '', hostname: c ? c.hostname : '', platform: c ? c.platform : '', hash: s.hash, password: s.password, viewOnly: !!s.viewOnly }, expiresAt: s.expiresAt };
}

// ---------- RustDesk client protocol helpers ----------
export function platformFromOs(os) {
  const s = String(os || '').toLowerCase();
  if (s.includes('windows')) return 'Windows';
  if (s.includes('android')) return 'Android';
  if (s.includes('ios') || s.includes('iphone') || s.includes('ipad')) return 'iOS';
  if (s.includes('mac') || s.includes('darwin')) return 'Mac OS';
  if (/(linux|ubuntu|debian|fedora|arch|centos|mint|suse)/.test(s)) return 'Linux';
  return '';
}

export function touchDevice(db, info, userId) {
  const id = clean(info.id, 40);
  if (!id) return null;
  let d = db.devices.find((x) => x.id === id);
  if (!d) {
    d = { id, uuid: '', hostname: '', username: '', os: '', version: '', cpu: '', memory: '', note: '', userId: null, groupId: null, firstSeen: Date.now(), lastSeen: Date.now() };
    db.devices.push(d);
  }
  for (const k of ['uuid', 'hostname', 'username', 'os', 'version', 'cpu', 'memory']) {
    if (info[k]) d[k] = clean(info[k], 300);
  }
  if (info.ver && !info.version && !d.version) d.version = verFromNumber(info.ver);
  if (userId) d.userId = userId;
  d.lastSeen = Date.now();
  return d;
}

function verFromNumber(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 1000) return clean(n, 40);
  return `${Math.floor(v / 1000000)}.${Math.floor(v / 1000) % 1000}.${v % 1000}`;
}

// Settings a device may carry from its installer ("preset" options): owner, device group, address book.
export function applyPresets(db, d, info) {
  const user = info['preset-user-name'] ? db.users.find((u) => u.username.toLowerCase() === clean(info['preset-user-name'], 64).toLowerCase()) : null;
  if (user && !d.userId) d.userId = user.id;
  const dg = clean(info['preset-device-group-name'], 60);
  if (dg && !d.groupId) {
    let g = db.deviceGroups.find((x) => x.name.toLowerCase() === dg.toLowerCase());
    if (!g) { g = { id: newId('dg'), name: dg, note: 'vytvořeno automaticky', createdAt: Date.now() }; db.deviceGroups.push(g); }
    d.groupId = g.id;
  }
  if (info['preset-note'] && !d.note) d.note = clean(info['preset-note'], 500);
  const abName = clean(info['preset-address-book-name'], 100);
  if (abName) {
    const owner = d.userId;
    const b = db.books.find((x) => x.name.toLowerCase() === abName.toLowerCase() && (!owner || x.ownerId === owner)) || db.books.find((x) => x.name.toLowerCase() === abName.toLowerCase());
    if (b && !b.contacts.some((c) => c.id === d.id)) {
      const tag = clean(info['preset-address-book-tag'], 40);
      if (tag && !b.tags.some((t) => t.name === tag)) b.tags.push({ name: tag, color: '#3b82f6' });
      b.contacts.push({ id: d.id, alias: clean(info['preset-address-book-alias'], 100) || d.hostname, hostname: d.hostname, username: d.username, platform: platformFromOs(d.os), tags: tag ? [tag] : [], note: clean(info['preset-address-book-note'], 1000), hash: '', password: '', createdAt: Date.now() });
      b.updatedAt = Date.now();
    }
  }
}

// Connection audit sent by the controlled device (action "new", then details, then "close").
export function auditConn(db, body) {
  const deviceId = clean(body.id, 40);
  const connId = Number(body.conn_id) || 0;
  if (!deviceId) return;
  const d = db.devices.find((x) => x.id === deviceId);
  if (d) d.lastSeen = Date.now();
  let c = [...db.connLogs].reverse().find((x) => x.deviceId === deviceId && x.connId === connId && !x.closedAt);
  if (body.action === 'new' || !c) {
    if (body.action === 'close') return;
    c = { id: newId('c'), deviceId, connId, sessionId: String(body.session_id ?? ''), ip: clean(body.ip, 64), peerId: '', peerName: '', type: 0, startedAt: Date.now(), closedAt: 0 };
    pushCapped(db.connLogs, c);
  }
  if (Array.isArray(body.peer)) { c.peerId = clean(body.peer[0], 40); c.peerName = clean(body.peer[1], 100); }
  if (body.type != null && body.action !== 'close') c.type = Number(body.type) || 0;
  if (body.ip) c.ip = clean(body.ip, 64);
  if (body.action === 'close') c.closedAt = Date.now();
}

export function auditFile(db, body) {
  const deviceId = clean(body.id, 40);
  if (!deviceId) return;
  let info = {};
  try { info = typeof body.info === 'string' ? JSON.parse(body.info) : (body.info || {}); } catch { info = {}; }
  pushCapped(db.fileLogs, {
    id: newId('f'), deviceId, peerId: clean(body.peer_id, 40), peerName: clean(info.name, 100), ip: clean(info.ip, 64),
    direction: Number(body.type) === 1 ? 'download' : 'upload', path: clean(body.path, 500), isFile: !!body.is_file,
    num: Number(info.num) || 0, files: Array.isArray(info.files) ? info.files.slice(0, 10).map((f) => [clean(f[0], 300), Number(f[1]) || 0]) : [], at: Date.now(),
  });
}

export function personalBook(db, user) {
  ensurePersonal(db, user);
  return db.books.find((x) => x.ownerId === user.id && x.personal);
}
// kept for older callers
export const syncedBook = personalBook;

export function hexToArgb(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return (0xff000000 + (Number.isFinite(n) ? n : 0x3b82f6)) >>> 0;
}
export function argbToHex(n) {
  const v = Number(n) >>> 0;
  return '#' + (v & 0xffffff).toString(16).padStart(6, '0');
}

// One contact in the format the RustDesk app expects.
export function contactToClient(c, { personal = true } = {}) {
  const p = { id: c.id, alias: c.alias || '', hostname: c.hostname || '', username: c.username || '', platform: c.platform || '', tags: c.tags || [], note: c.note || '' };
  if (personal) p.hash = c.hash || ''; else p.password = c.password || '';
  for (const k of ['forceAlwaysRelay', 'rdpPort', 'rdpUsername']) if (c[k]) p[k] = c[k];
  return p;
}

export function contactFromClient(b, p, prev = {}) {
  const tagNames = b.tags.map((t) => t.name);
  const c = { ...prev, id: clean(p.id, 40) };
  for (const k of ['alias', 'hostname', 'username']) if (k in p) c[k] = clean(p[k], 100);
  if ('platform' in p) c.platform = clean(p.platform, 40);
  if ('note' in p) c.note = clean(p.note, 1000);
  if ('tags' in p) c.tags = Array.isArray(p.tags) ? p.tags.map((t) => clean(t, 40)).filter((t) => tagNames.includes(t)) : [];
  if ('hash' in p) c.hash = clean(p.hash, 200);
  if ('password' in p) c.password = clean(p.password, 200);
  for (const k of ['forceAlwaysRelay', 'rdpPort', 'rdpUsername']) if (k in p) c[k] = clean(p[k], 100);
  c.tags = c.tags || [];
  c.note = c.note || '';
  c.createdAt = c.createdAt || Date.now();
  return c;
}

// Address book in the format the RustDesk app's legacy (single book) mode expects.
export function bookToClient(b) {
  const colors = {};
  b.tags.forEach((t) => { colors[t.name] = hexToArgb(t.color); });
  return {
    updated_at: new Date(b.updatedAt || Date.now()).toISOString(),
    data: JSON.stringify({
      tags: b.tags.map((t) => t.name),
      peers: b.contacts.map((c) => ({ id: c.id, alias: c.alias, hostname: c.hostname, username: c.username, platform: c.platform, tags: c.tags, hash: c.hash || '' })),
      tag_colors: JSON.stringify(colors),
    }),
  };
}

export function bookFromClient(b, payload) {
  let data = payload;
  if (typeof data === 'string') data = JSON.parse(data);
  if (!data || typeof data !== 'object') throw new ApiError(400, 'bad data');
  let colors = data.tag_colors || {};
  if (typeof colors === 'string') {
    try { colors = JSON.parse(colors || '{}'); } catch { colors = {}; }
  }
  const tagNames = Array.isArray(data.tags) ? data.tags.map((t) => clean(t, 40)).filter(Boolean) : [];
  b.tags = [...new Set(tagNames)].map((name) => ({ name, color: colors[name] != null ? argbToHex(colors[name]) : (b.tags.find((t) => t.name === name)?.color || '#3b82f6') }));
  const old = new Map(b.contacts.map((c) => [c.id, c]));
  const peers = Array.isArray(data.peers) ? data.peers : [];
  const seen = new Set();
  b.contacts = [];
  for (const p of peers) {
    const id = clean(p.id, 40);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const prev = old.get(id) || {};
    b.contacts.push({
      ...prev,
      id,
      alias: clean(p.alias, 100),
      hostname: clean(p.hostname, 100),
      username: clean(p.username, 100),
      platform: clean(p.platform, 40),
      tags: Array.isArray(p.tags) ? p.tags.filter((t) => tagNames.includes(t)) : [],
      hash: clean(p.hash, 200),
      note: prev.note || '',
      createdAt: prev.createdAt || Date.now(),
    });
  }
  b.updatedAt = Date.now();
}
