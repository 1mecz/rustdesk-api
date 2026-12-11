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

export function newId(prefix = 'id') {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rnd}`;
}

export function emptyDb() {
  return {
    version: 1,
    users: [],
    books: [],
    devices: [],
    tokens: [],
    settings: { idServer: '', relayServer: '', apiServer: '', key: '' },
  };
}

function clean(s, max = 200) {
  return String(s ?? '').trim().slice(0, max);
}

export function publicUser(u) {
  if (!u) return null;
  return { id: u.id, username: u.username, name: u.name, email: u.email, note: u.note || '', isAdmin: !!u.isAdmin, status: u.status };
}

function requireActor(actor) {
  if (!actor) throw new ApiError(401, 'Nejste přihlášen.');
}
function requireAdmin(actor) {
  requireActor(actor);
  if (!actor.isAdmin) throw new ApiError(403, 'Na tohle potřebujete práva správce.');
}

function findBook(db, actor, bookId) {
  requireActor(actor);
  const b = db.books.find((x) => x.id === bookId);
  if (!b) throw new ApiError(404, 'Adresář nenalezen.');
  if (!actor.isAdmin && b.ownerId !== actor.id) throw new ApiError(403, 'K tomuto adresáři nemáte přístup.');
  return b;
}

// ---------- users ----------
export async function createUser(db, hasher, data, { first = false } = {}) {
  const username = clean(data.username, 64);
  if (!/^[\w.@-]{2,64}$/.test(username)) throw new ApiError(400, 'Uživatelské jméno: 2–64 znaků, písmena, číslice, . _ - @');
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw new ApiError(400, 'Toto uživatelské jméno už existuje.');
  if (!data.password || String(data.password).length < 4) throw new ApiError(400, 'Heslo musí mít aspoň 4 znaky.');
  const user = {
    id: newId('u'),
    username,
    name: clean(data.name, 100) || username,
    email: clean(data.email, 200),
    note: clean(data.note, 500),
    isAdmin: first ? true : !!data.isAdmin,
    status: data.status === 0 ? 0 : 1,
    password: await hasher.hash(String(data.password)),
    createdAt: Date.now(),
  };
  db.users.push(user);
  db.books.push({ id: newId('b'), name: 'Můj adresář', ownerId: user.id, synced: true, tags: [], contacts: [], updatedAt: Date.now() });
  return user;
}

export async function login(db, hasher, username, password) {
  const u = db.users.find((x) => x.username.toLowerCase() === clean(username, 64).toLowerCase());
  if (!u || !(await hasher.verify(String(password ?? ''), u.password))) throw new ApiError(401, 'Špatné jméno nebo heslo.');
  if (u.status === 0) throw new ApiError(403, 'Účet je zablokovaný.');
  const token = newId('t') + Math.random().toString(36).slice(2);
  db.tokens.push({ token, userId: u.id, createdAt: Date.now() });
  if (db.tokens.length > 500) db.tokens = db.tokens.slice(-500);
  u.lastLogin = Date.now();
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

export const ops = {
  me(db, actor) {
    requireActor(actor);
    return publicUser(actor);
  },

  stats(db, actor) {
    requireActor(actor);
    const books = ops.listBooks(db, actor);
    const devices = ops.listDevices(db, actor);
    return {
      books: books.length,
      contacts: books.reduce((n, b) => n + b.count, 0),
      devices: devices.length,
      online: devices.filter((d) => d.online).length,
      users: actor.isAdmin ? db.users.length : 1,
    };
  },

  listUsers(db, actor) {
    requireAdmin(actor);
    return db.users.map((u) => ({ ...publicUser(u), lastLogin: u.lastLogin || null, books: db.books.filter((b) => b.ownerId === u.id).length }));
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
    if (data.password) {
      if (String(data.password).length < 4) throw new ApiError(400, 'Heslo musí mít aspoň 4 znaky.');
      u.password = await hasher.hash(String(data.password));
      db.tokens = db.tokens.filter((t) => t.userId !== u.id);
    }
    return publicUser(u);
  },

  deleteUser(db, actor, id) {
    requireAdmin(actor);
    if (id === actor.id) throw new ApiError(400, 'Nemůžete smazat sám sebe.');
    db.users = db.users.filter((u) => u.id !== id);
    db.books = db.books.filter((b) => b.ownerId !== id);
    db.tokens = db.tokens.filter((t) => t.userId !== id);
    db.devices.forEach((d) => { if (d.userId === id) d.userId = null; });
    return { ok: true };
  },

  async changePassword(db, actor, hasher, oldPassword, newPassword) {
    requireActor(actor);
    if (!(await hasher.verify(String(oldPassword ?? ''), actor.password))) throw new ApiError(400, 'Současné heslo nesouhlasí.');
    if (!newPassword || String(newPassword).length < 4) throw new ApiError(400, 'Nové heslo musí mít aspoň 4 znaky.');
    actor.password = await hasher.hash(String(newPassword));
    return { ok: true };
  },

  // ---------- address books ----------
  listBooks(db, actor) {
    requireActor(actor);
    return db.books
      .filter((b) => actor.isAdmin || b.ownerId === actor.id)
      .map((b) => {
        const owner = db.users.find((u) => u.id === b.ownerId);
        return { id: b.id, name: b.name, ownerId: b.ownerId, owner: owner ? owner.name : '?', synced: !!b.synced, tags: b.tags, count: b.contacts.length, updatedAt: b.updatedAt };
      });
  },

  saveBook(db, actor, data) {
    requireActor(actor);
    const name = clean(data.name, 100);
    if (!name) throw new ApiError(400, 'Zadejte název adresáře.');
    let b;
    if (data.id) {
      b = findBook(db, actor, data.id);
      b.name = name;
    } else {
      const ownerId = actor.isAdmin && data.ownerId ? data.ownerId : actor.id;
      if (!db.users.some((u) => u.id === ownerId)) throw new ApiError(400, 'Vlastník neexistuje.');
      b = { id: newId('b'), name, ownerId, synced: !db.books.some((x) => x.ownerId === ownerId), tags: [], contacts: [], updatedAt: Date.now() };
      db.books.push(b);
    }
    if (data.synced) {
      db.books.forEach((x) => { if (x.ownerId === b.ownerId) x.synced = x.id === b.id; });
    }
    b.updatedAt = Date.now();
    return { id: b.id };
  },

  deleteBook(db, actor, id) {
    const b = findBook(db, actor, id);
    db.books = db.books.filter((x) => x.id !== id);
    if (b.synced) {
      const next = db.books.find((x) => x.ownerId === b.ownerId);
      if (next) next.synced = true;
    }
    return { ok: true };
  },

  saveTag(db, actor, bookId, data) {
    const b = findBook(db, actor, bookId);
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
    const b = findBook(db, actor, bookId);
    b.tags = b.tags.filter((t) => t.name !== name);
    b.contacts.forEach((c) => { c.tags = c.tags.filter((t) => t !== name); });
    b.updatedAt = Date.now();
    return { ok: true };
  },

  // ---------- contacts ----------
  listContacts(db, actor, bookId) {
    const b = findBook(db, actor, bookId);
    const devs = new Map(db.devices.map((d) => [d.id, d]));
    const now = Date.now();
    return b.contacts.map((c) => {
      const d = devs.get(c.id);
      return { ...c, online: !!(d && now - d.lastSeen < ONLINE_MS), lastSeen: d ? d.lastSeen : null };
    });
  },

  saveContact(db, actor, bookId, data) {
    const b = findBook(db, actor, bookId);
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
      platform: PLATFORMS.includes(data.platform) ? data.platform : '',
      tags,
      note: clean(data.note, 1000),
    };
    const idx = key ? b.contacts.findIndex((x) => x.id === key) : -1;
    if (idx >= 0) b.contacts[idx] = { ...b.contacts[idx], ...c };
    else b.contacts.push({ ...c, createdAt: Date.now() });
    b.updatedAt = Date.now();
    return { ok: true };
  },

  deleteContact(db, actor, bookId, id) {
    const b = findBook(db, actor, bookId);
    b.contacts = b.contacts.filter((c) => c.id !== id);
    b.updatedAt = Date.now();
    return { ok: true };
  },

  // ---------- devices ----------
  listDevices(db, actor) {
    requireActor(actor);
    const now = Date.now();
    return db.devices
      .filter((d) => actor.isAdmin || d.userId === actor.id)
      .map((d) => {
        const u = db.users.find((x) => x.id === d.userId);
        return { ...d, owner: u ? u.name : '', online: now - d.lastSeen < ONLINE_MS };
      })
      .sort((a, b) => b.lastSeen - a.lastSeen);
  },

  saveDevice(db, actor, data) {
    requireActor(actor);
    const d = db.devices.find((x) => x.id === data.id);
    if (!d) throw new ApiError(404, 'Zařízení nenalezeno.');
    if (!actor.isAdmin && d.userId !== actor.id) throw new ApiError(403, 'K tomuto zařízení nemáte přístup.');
    d.note = clean(data.note, 500);
    if (actor.isAdmin && 'userId' in data) d.userId = db.users.some((u) => u.id === data.userId) ? data.userId : null;
    return { ok: true };
  },

  deleteDevice(db, actor, id) {
    requireActor(actor);
    const d = db.devices.find((x) => x.id === id);
    if (d && !actor.isAdmin && d.userId !== actor.id) throw new ApiError(403, 'K tomuto zařízení nemáte přístup.');
    db.devices = db.devices.filter((x) => x.id !== id);
    return { ok: true };
  },

  // ---------- server settings ----------
  getSettings(db, actor) {
    requireActor(actor);
    return { ...db.settings };
  },

  saveSettings(db, actor, data) {
    requireAdmin(actor);
    db.settings = {
      idServer: clean(data.idServer, 200),
      relayServer: clean(data.relayServer, 200),
      apiServer: clean(data.apiServer, 200),
      key: clean(data.key, 200),
    };
    return { ...db.settings };
  },
};

// ---------- RustDesk client protocol helpers ----------
export function touchDevice(db, info, userId) {
  const id = clean(info.id, 40);
  if (!id) return null;
  let d = db.devices.find((x) => x.id === id);
  if (!d) {
    d = { id, uuid: '', hostname: '', username: '', os: '', version: '', cpu: '', memory: '', note: '', userId: null, firstSeen: Date.now(), lastSeen: Date.now() };
    db.devices.push(d);
  }
  for (const k of ['uuid', 'hostname', 'username', 'os', 'version', 'cpu', 'memory']) {
    if (info[k]) d[k] = clean(info[k], 300);
  }
  if (info.ver && !info.version) d.version = clean(info.ver, 40);
  if (userId) d.userId = userId;
  d.lastSeen = Date.now();
  return d;
}

export function syncedBook(db, user) {
  let b = db.books.find((x) => x.ownerId === user.id && x.synced) || db.books.find((x) => x.ownerId === user.id);
  if (!b) {
    b = { id: newId('b'), name: 'Můj adresář', ownerId: user.id, synced: true, tags: [], contacts: [], updatedAt: Date.now() };
    db.books.push(b);
  }
  return b;
}

function hexToArgb(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return (0xff000000 + (Number.isFinite(n) ? n : 0x3b82f6)) >>> 0;
}
function argbToHex(n) {
  const v = Number(n) >>> 0;
  return '#' + (v & 0xffffff).toString(16).padStart(6, '0');
}

// Address book in the format the RustDesk app's (legacy) address book expects.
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
