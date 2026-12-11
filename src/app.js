import { createStore, setToken, getToken } from './store.js';
import { PLATFORMS, RULES, CONN_TYPES } from './core.js';
import { startI18n, langSelect, bindLangSelect, locale, t } from './i18n.js';
import { applyTheme, themeButton, bindThemeButton } from './theme.js';

const $app = document.getElementById('app');
const $modal = document.getElementById('modal-root');
const $toasts = document.getElementById('toasts');

let store;
let me = null;
let pub = { allowRegister: false, providers: [], webClient: true };
const state = { bookId: null, search: '', tagFilter: null, devSearch: '', devGroup: '', devOnline: '', logTab: 'conn', logSearch: '', groupTab: 'users', page: {}, sel: new Set(), devSel: new Set(), loginMode: 'login' };

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  book: '<path d="M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z"/><path d="M8 8h6M8 12h6"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  link: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  restore: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  save: '<path d="M5 4h11l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
const logo = `<span class="brand-logo"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><rect x="3" y="5" width="18" height="11" rx="2"/><path d="M8 20h8"/></svg></span>`;

function toast(msg, err = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  $toasts.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

const nKont = (n) => `${n} ${n === 1 ? 'kontakt' : n >= 2 && n <= 4 ? 'kontakty' : 'kontaktů'}`;

function ago(ts) {
  if (!ts) return '—';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 0) return 'za ' + until(ts);
  if (s < 60) return 'právě teď';
  if (s < 3600) return `před ${Math.round(s / 60)} min`;
  if (s < 86400) return `před ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? 'včera' : `před ${d} dny`;
}
function until(ts) {
  const s = Math.round((ts - Date.now()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} d`;
}
const dateTime = (ts) => (ts ? new Date(ts).toLocaleString(locale, { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
function duration(a, b) {
  const s = Math.max(0, Math.round(((b || Date.now()) - a) / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}
const size = (n) => (n >= 1 << 30 ? (n / (1 << 30)).toFixed(1) + ' GB' : n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' kB' : n + ' B');
const CLIENTS = { web: 'Administrace', app: 'Aplikace RustDesk', webclient: 'Webový klient' };

async function call(name, ...args) {
  try {
    return await store.call(name, ...args);
  } catch (e) {
    if (e.status === 401 && name !== 'login') {
      me = null;
      goLogin();
    }
    throw e;
  }
}

async function copy(text, msg = 'Zkopírováno') {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    modal({ title: 'Zkopírujte si ručně', body: `<textarea class="input mono" readonly style="min-height:90px">${esc(text)}</textarea>`, submit: 'Hotovo', onSubmit: () => {} });
  }
}

const webClientUrl = (id, bookId) => `/webclient/#/connect/${encodeURIComponent(id)}${bookId ? '?book=' + encodeURIComponent(bookId) : ''}`;
const shareUrl = (token) => `${location.origin}/webclient/#/share/${token}`;
// A real link (target=_blank) – browsers never block it as a pop-up, unlike window.open with a features string.
const wcLink = (id, bookId, cls, label = '') => `<a class="btn small ${cls}" href="${esc(webClientUrl(id, bookId))}" target="_blank" rel="noopener" title="Připojit v prohlížeči">${icon('globe')}${label}</a>`;
function openWebClient(id, bookId) {
  if (pub.webClient === false) return toast('Webový klient je v nastavení serveru vypnutý.', true);
  const w = window.open(webClientUrl(id, bookId), '_blank');
  if (w) w.opener = null;
  else location.href = webClientUrl(id, bookId); // pop-up blocked → open in this tab
}

// One submission at a time. A second click or Enter while the first request is still on its way would
// repeat the action – e.g. change the password again with the now-old password and show "nesouhlasí".
function once(form, handler) {
  return async (e) => {
    e.preventDefault();
    if (form.dataset.busy) return;
    form.dataset.busy = '1';
    const buttons = [...form.querySelectorAll('button:not([type=button])')];
    buttons.forEach((b) => { b.disabled = true; });
    try { await handler(e); } finally {
      delete form.dataset.busy;
      buttons.forEach((b) => { b.disabled = false; });
    }
  };
}

function modal({ title, body, submit = 'Uložit', danger = false, wide = false, onSubmit, cancel = 'Zrušit' }) {
  $modal.innerHTML = `<div class="modal-back"><form class="modal ${wide ? 'wide' : ''}" novalidate>
    <header><h3>${esc(title)}</h3><button type="button" class="close" aria-label="Zavřít">×</button></header>
    <div class="body"><p class="form-error" hidden></p>${body}</div>
    <footer>${cancel ? `<button type="button" class="btn" data-cancel>${esc(cancel)}</button>` : ''}${submit ? `<button class="btn ${danger ? 'danger' : 'primary'}">${esc(submit)}</button>` : ''}</footer>
  </form></div>`;
  const form = $modal.querySelector('form');
  const close = () => { $modal.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  $modal.querySelector('.close').onclick = close;
  const c = $modal.querySelector('[data-cancel]');
  if (c) c.onclick = close;
  $modal.querySelector('.modal-back').addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-back')) close(); });
  form.onsubmit = once(form, async () => {
    const err = form.querySelector('.form-error');
    err.hidden = true;
    try {
      const keep = await onSubmit(new FormData(form), form);
      if (keep === 'keep') return;
      close();
      render();
    } catch (ex) {
      err.textContent = ex.message || String(ex);
      err.hidden = false;
    }
  });
  const first = form.querySelector('input:not([type=hidden]):not([type=checkbox]):not([readonly]), select, textarea:not([readonly])');
  if (first) first.focus();
  return form;
}

function confirmBox(title, text, onYes, submit = 'Smazat') {
  modal({ title, body: `<p>${esc(text)}</p>`, submit, danger: true, onSubmit: onYes });
}

// Simple paging for long tables: 50 rows a page.
const PAGE = 50;
function paged(key, list) {
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const p = Math.min(state.page[key] || 1, pages);
  state.page[key] = p;
  return { rows: list.slice((p - 1) * PAGE, p * PAGE), bar: pages > 1 ? `<div class="pager"><span class="muted">${list.length} záznamů · strana ${p} z ${pages}</span><button type="button" class="btn small" data-page="${key}:${p - 1}" ${p <= 1 ? 'disabled' : ''}>‹ Předchozí</button><button type="button" class="btn small" data-page="${key}:${p + 1}" ${p >= pages ? 'disabled' : ''}>Další ›</button></div>` : '' };
}
function bindPager(root) {
  root.querySelectorAll('[data-page]').forEach((b) => b.onclick = () => { const [k, p] = b.dataset.page.split(':'); state.page[k] = Number(p); render(); });
}
function bindSearch(root, key, sel = '[data-search]') {
  const s = root.querySelector(sel);
  if (!s) return;
  s.oninput = () => { state[key] = s.value; state.page = {}; clearTimeout(s._t); s._t = setTimeout(async () => { await render(); const n = document.querySelector(sel); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 200); };
}

// ---------- routing ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  return h.split('?')[0] || 'home';
}
function hashParam(name) {
  const q = location.hash.split('?')[1] || '';
  return new URLSearchParams(q).get(name);
}
function goLogin() {
  if (location.pathname !== '/login' && location.pathname !== '/login/') history.replaceState(null, '', '/login' + location.hash);
  render();
}

window.addEventListener('hashchange', () => { state.sel.clear(); state.devSel.clear(); render(); });

// Overview, devices and logs refresh themselves every 30 s (online status), unless a dialog is open or the user is typing.
setInterval(() => {
  if (!me || document.hidden || $modal.innerHTML || document.querySelector('.shell.menu-open')) return;
  if (!['home', 'devices', 'logs'].includes(route())) return;
  if (state.devSel.size) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;
  render();
}, 30000);

async function start() {
  applyTheme();
  startI18n();
  store = await createStore();
  // returning from "sign in with Google/GitHub/..."
  const oauthToken = hashParam('oauth_token');
  if (oauthToken) { setToken(oauthToken); history.replaceState(null, '', '/#/'); }
  try { pub = await store.call('publicInfo'); } catch { /* older server */ }
  try { me = await store.call('me'); } catch { me = null; }
  if (me && location.pathname.startsWith('/login')) history.replaceState(null, '', '/' + (location.hash || '#/'));
  const bound = hashParam('bound');
  if (bound && me) { toast('Účet propojen: ' + bound); history.replaceState(null, '', '/#/account'); }
  render();
}

async function render() {
  if (!me) return renderLogin();
  if (location.pathname.startsWith('/login')) history.replaceState(null, '', '/' + (location.hash || '#/'));
  if (route() === 'import') history.replaceState(null, '', '/#/server?tab=import'); // old address
  const r = route();
  const views = { home: viewHome, books: viewBooks, devices: viewDevices, shares: viewShares, logs: viewLogs, users: viewUsers, groups: viewGroups, oauth: viewOauth, import: viewSettings, server: viewSettings, account: viewAccount };
  const view = views[r] || viewHome;
  let content;
  try {
    content = await view();
  } catch (e) {
    if (!me) return;
    content = { html: `<div class="card empty">${esc(e.message)}</div>` };
  }
  const nav = [
    ['home', 'Přehled', 'home'],
    ['books', 'Adresáře a kontakty', 'book'],
    ['devices', 'Zařízení', 'monitor'],
    ['shares', 'Sdílené odkazy', 'share'],
    ['logs', 'Záznamy', 'list'],
    ...(me.isAdmin ? [['sep', 'Správa'], ['users', 'Uživatelé', 'users'], ['groups', 'Skupiny', 'layers'], ['oauth', 'Přihlášení přes účty', 'key']] : []),
    ['server', 'Server a připojení', 'server'],
    ['account', 'Můj účet', 'user'],
  ];
  $app.innerHTML = `<div class="shell">
    <aside class="side">
      <div class="brand">${logo}<span>Vzdálená plocha</span></div>
      <nav class="nav">${nav.map(([k, t, i]) => (k === 'sep' ? `<div class="nav-sep">${t}</div>` : `<a href="#/${k === 'home' ? '' : k}" class="${(r === k || (k === 'home' && !views[r])) ? 'active' : ''}">${icon(i)}<span>${t}</span></a>`)).join('')}
        ${pub.webClient !== false ? `<a href="/webclient/" target="_blank" rel="noopener" class="nav-wc">${icon('globe')}<span>Webový klient</span></a>` : ''}</nav>
      <div class="side-foot"><div class="who">${esc(me.name)}</div><div>${me.isAdmin ? 'Správce' : 'Uživatel'}${me.groupName ? ' · ' + esc(me.groupName) : ''} · ${store.mode === 'demo' ? 'ukázka' : 'server'}</div><div class="side-prefs">${langSelect('side-lang')}${themeButton('side-theme')}</div><button data-logout>Odhlásit se</button></div>
    </aside>
    <div class="content">
      <header class="topbar"><button data-menu aria-label="Menu">${icon('menu').replace('<svg', '<svg width="18" height="18"')}</button><span>Vzdálená plocha</span></header>
      <main class="main">
        ${store.mode === 'demo' ? `<div class="banner"><span><strong>Ukázkový režim.</strong> Data jsou jen v tomto prohlížeči. Se skutečnými aplikacemi RustDesk se propojí, až administraci spustíte přes přiložený server.</span><button class="btn small" data-reset>Obnovit ukázková data</button></div>` : ''}
        ${content.html}
      </main>
      <footer class="foot">Vzdálená plocha · vlastní server pro RustDesk</footer>
    </div>
  </div>`;
  const shell = $app.querySelector('.shell');
  $app.querySelector('[data-menu]').onclick = () => shell.classList.toggle('menu-open');
  $app.querySelectorAll('.nav a').forEach((a) => a.addEventListener('click', () => shell.classList.remove('menu-open')));
  shell.addEventListener('click', (e) => { if (shell.classList.contains('menu-open') && !e.target.closest('.side') && !e.target.closest('[data-menu]')) shell.classList.remove('menu-open'); });
  $app.querySelector('[data-logout]').onclick = async () => { await call('logout').catch(() => {}); me = null; goLogin(); };
  bindLangSelect($app);
  bindThemeButton($app);
  const reset = $app.querySelector('[data-reset]');
  if (reset) reset.onclick = async () => { await store.reset(); me = null; state.bookId = null; goLogin(); toast('Ukázková data obnovena'); };
  const main = $app.querySelector('.main');
  bindPager(main);
  main.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => copy(b.dataset.copy));
  if (content.bind) content.bind(main);
}

// ---------- login / registration ----------
function renderLogin() {
  const reg = state.loginMode === 'register' && pub.allowRegister;
  $app.innerHTML = `<header class="login-top"><span class="brand">${logo}<span>Vzdálená plocha</span></span>
    <nav class="login-nav" aria-label="Odkazy"><a href="/login">Přihlášení</a>${pub.webClient !== false ? '<a href="/webclient/">Webový klient</a>' : ''}<a href="https://rustdesk.com/docs/" target="_blank" rel="noopener">Dokumentace RustDesk</a>${langSelect()}${themeButton()}</nav></header>
    <div class="login-wrap"><main class="login-main"><form class="card login" novalidate>
    <div class="brand">${logo}<span>Vzdálená plocha</span></div>
    <h1>${reg ? 'Nový účet' : 'Přihlášení'}</h1>
    <p>Správa adresářů, kontaktů a zařízení RustDesk.</p>
    <p class="form-error" hidden></p>
    <label class="field"><span>Uživatelské jméno</span><input class="input" name="username" autocomplete="username" required></label>
    ${reg ? '<label class="field"><span>Celé jméno</span><input class="input" name="name" autocomplete="name"></label><label class="field"><span>E-mail</span><input class="input" name="email" type="email" autocomplete="email"></label>' : ''}
    <label class="field"><span>Heslo</span><input class="input" name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required></label>
    <label class="field" data-otp hidden><span>Ověřovací kód z aplikace v telefonu</span><input class="input mono otp-input" name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456"></label>
    <button class="btn primary">${reg ? 'Založit účet' : 'Přihlásit se'}</button>
    ${!reg && pub.providers.length ? `<div class="or"><span>nebo</span></div><div class="providers">${pub.providers.map((p) => `<a class="btn" href="/api/oauth/login?provider=${encodeURIComponent(p.name)}">${providerMark(p.kind)}Přihlásit přes ${esc(p.label)}</a>`).join('')}</div>` : ''}
    ${pub.allowRegister ? `<div class="login-switch">${reg ? 'Už máte účet? <a href="#" data-mode="login">Přihlaste se</a>' : 'Nemáte účet? <a href="#" data-mode="register">Zaregistrujte se</a>'}</div>` : ''}
    ${store.mode === 'demo' ? '<div class="demo-note">Ukázka: přihlaste se jako <strong>admin</strong> / <strong>admin</strong> (správce) nebo <strong>jana</strong> / <strong>jana</strong> (běžný uživatel).</div>' : ''}
  </form></main><footer class="foot">Vzdálená plocha · vlastní server pro RustDesk</footer></div>`;
  const form = $app.querySelector('form');
  form.querySelector('input').focus();
  bindLangSelect($app);
  bindThemeButton($app);
  $app.querySelectorAll('[data-mode]').forEach((a) => a.onclick = (e) => { e.preventDefault(); state.loginMode = a.dataset.mode; renderLogin(); });
  form.onsubmit = once(form, async () => {
    const fd = new FormData(form);
    const err = form.querySelector('.form-error');
    try {
      me = reg
        ? await store.call('register', { username: fd.get('username'), password: fd.get('password'), name: fd.get('name'), email: fd.get('email') })
        : await store.call('login', fd.get('username'), fd.get('password'), 'web', fd.get('otp') || '');
      history.replaceState(null, '', '/' + (location.hash || '#/'));
      render();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      if (ex.needOtp) {
        const box = form.querySelector('[data-otp]');
        box.hidden = false;
        const inp = box.querySelector('input');
        inp.value = '';
        inp.focus();
      }
    }
  });
}

function providerMark(kind) {
  const letter = kind === 'github' ? 'G' : kind === 'google' ? 'G' : 'ID';
  return `<span class="pmark ${esc(kind)}">${letter}</span>`;
}

// ---------- home ----------
async function viewHome() {
  const [s, devices, books] = await Promise.all([call('stats'), call('listDevices'), call('listBooks')]);
  const card = (label, value, sub) => `<div class="card stat"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
  return {
    html: `<div class="page-head"><div><h1>Dobrý den, ${esc(me.name)}</h1><p>Přehled vašich vzdálených počítačů.</p></div>
      <a class="btn primary" href="#/books">${icon('plus')} Přidat kontakt</a></div>
      <div class="cards">
        ${card('Adresáře', s.books, 'seznamy kontaktů')}
        ${card('Kontakty', s.contacts, 've všech adresářích')}
        ${card('Zařízení online', `${s.online}<span class="muted" style="font-size:16px"> / ${s.devices}</span>`, 'hlásí se serveru')}
        ${card(me.isAdmin ? 'Uživatelé' : 'Probíhající připojení', me.isAdmin ? s.users : s.activeConns, me.isAdmin ? `účty na serveru · ${s.activeConns} připojení právě běží` : 'na vašich zařízeních')}
      </div>
      ${pub.webClient !== false ? `<form class="card quick" data-quick><div><h2>Připojit se v prohlížeči</h2><p class="muted">Zadejte RustDesk ID počítače. Otevře se webový klient v nové kartě.</p></div>
        <div class="toolbar"><input class="input mono" name="id" placeholder="např. 123456789" inputmode="numeric" autocomplete="off"><button class="btn primary">${icon('play')} Připojit</button></div></form>` : ''}
      <div class="grid-2">
        <div class="card"><div class="card-head"><h2>Naposledy viděná zařízení</h2><a href="#/devices" class="btn small">Vše</a></div>
          ${devices.length ? `<div class="table-wrap"><table><tbody>${devices.slice(0, 6).map((d) => `<tr><td class="name-cell"><strong><span class="dot ${d.online ? 'on' : ''}"></span>${esc(d.hostname || d.id)}</strong><small class="mono">${esc(d.id)}</small></td><td class="muted hide-sm">${esc(d.os)}</td><td class="muted">${d.online ? 'online' : ago(d.lastSeen)}</td><td class="actions">${pub.webClient !== false ? wcLink(d.id, '', 'icon') : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Zatím se nepřihlásilo žádné zařízení.</div>'}
        </div>
        <div class="card"><div class="card-head"><h2>Adresáře</h2><a href="#/books" class="btn small">Spravovat</a></div>
          ${books.length ? `<div class="table-wrap"><table><tbody>${books.map((b) => `<tr><td class="name-cell"><strong>${esc(b.name)}</strong><small>${b.mine ? '' : esc(b.owner) + ' · '}${nKont(b.count)}</small></td><td class="actions">${bookPills(b)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Žádné adresáře.</div>'}
        </div>
      </div>`,
    bind(root) {
      const q = root.querySelector('[data-quick]');
      if (q) q.onsubmit = (e) => { e.preventDefault(); const id = new FormData(q).get('id').replace(/\s+/g, ''); if (id) openWebClient(id); };
    },
  };
}

function bookPills(b) {
  const out = [];
  if (b.personal) out.push('<span class="pill" title="Osobní adresář: v aplikaci RustDesk je to „Můj adresář“">osobní</span>');
  if (b.shared) out.push(`<span class="pill grey" title="Sdílí ${esc(b.owner)}">${esc(RULES[b.rule] || '')}</span>`);
  else if (b.shares && b.shares.length) out.push(`<span class="pill violet" title="${esc(b.shares.map((s) => s.name).join(', '))}">sdíleno (${b.shares.length})</span>`);
  return out.join(' ');
}

// ---------- address books ----------
function tagStyle(color) { return `background:${esc(color)}`; }

async function viewBooks() {
  const books = await call('listBooks');
  if (!books.find((b) => b.id === state.bookId)) {
    state.bookId = (books.find((b) => b.mine && b.personal) || books[0] || {}).id || null;
    state.tagFilter = null;
    state.sel.clear();
  }
  const book = books.find((b) => b.id === state.bookId);
  const contacts = book ? await call('listContacts', book.id) : [];
  const q = state.search.toLowerCase();
  const shown = contacts.filter((c) => (!state.tagFilter || c.tags.includes(state.tagFilter))
    && (!q || [c.id, c.alias, c.hostname, c.username, c.note].some((v) => String(v || '').toLowerCase().includes(q))));
  const tagColor = (n) => (book.tags.find((t) => t.name === n) || {}).color || '#64748b';
  const canEdit = book && book.rule >= 2;
  const canAdmin = book && book.rule >= 3;
  for (const id of [...state.sel]) if (!contacts.some((c) => c.id === id)) state.sel.delete(id);
  const { rows, bar } = paged('contacts', shown);
  const mine = books.filter((b) => b.mine);
  const others = books.filter((b) => !b.mine);
  const item = (b) => `<button class="book-item ${b.id === state.bookId ? 'active' : ''}" data-book="${esc(b.id)}">${icon(b.shared || b.shares.length ? 'share' : 'book').replace('<svg', '<svg width="17" height="17"')}<span>${esc(b.name)}<span class="owner">${[!b.mine ? esc(b.owner) : '', b.personal ? 'osobní' : '', b.shared ? esc(RULES[b.rule]).toLowerCase() : (b.shares.length ? 'sdíleno' : '')].filter(Boolean).join(' · ')}</span></span><span class="count">${b.count}</span></button>`;

  const html = `<div class="page-head"><div><h1>Adresáře a kontakty</h1><p>Osobní adresář se v aplikaci RustDesk zobrazí jako „Můj adresář“, ostatní adresáře a ty sdílené s vámi jako další seznamy.</p></div>
    <button class="btn primary" data-new-book>${icon('plus')} Nový adresář</button></div>
    <div class="books">
      <div class="card book-list">${books.length ? `${mine.length ? `<div class="list-label">Moje</div>${mine.map(item).join('')}` : ''}${others.length ? `<div class="list-label">${me.isAdmin ? 'Ostatní' : 'Sdílené se mnou'}</div>${others.map(item).join('')}` : ''}` : '<div class="empty">Zatím žádný adresář.</div>'}</div>
      ${book ? `<div class="card">
        <div class="card-head"><div><h2>${esc(book.name)}</h2><div class="muted" style="font-size:13px">${!book.mine ? 'Vlastník: ' + esc(book.owner) + ' · ' : ''}${nKont(book.count)} ${bookPills(book)}${book.note ? ' · ' + esc(book.note) : ''}</div></div>
          <div class="toolbar"><button class="btn small" data-export title="Stáhnout kontakty jako tabulku (CSV)">Stáhnout</button>${canEdit ? `<label class="btn small" title="Nahrát kontakty z tabulky (CSV)">Nahrát<input type="file" accept=".csv,text/csv" data-import hidden></label>` : ''}${canAdmin && !book.personal ? `<button class="btn small" data-share-book>${icon('share')} Sdílet</button>` : ''}${canAdmin ? `<button class="btn small" data-edit-book>${icon('edit')} Upravit</button><button class="btn small danger" data-del-book>${icon('trash')} Smazat</button>` : ''}</div></div>
        <div class="card-body" style="padding-bottom:12px"><div class="toolbar">
          <input class="input" type="search" placeholder="Hledat ID, název, uživatele…" value="${esc(state.search)}" data-search>
          ${canEdit ? `<button class="btn primary" data-new-contact>${icon('plus')} Přidat kontakt</button>` : ''}</div></div>
        <div class="tag-bar"><span class="muted" style="font-size:13px">Štítky:</span>
          <button class="tag-filter ${!state.tagFilter ? 'on' : ''}" data-tag="">Vše</button>
          ${book.tags.map((t) => `<button class="tag-filter ${state.tagFilter === t.name ? 'on' : ''}" data-tag="${esc(t.name)}" ${canEdit ? 'title="Dvojklikem upravíte"' : ''}><i style="${tagStyle(t.color)}"></i>${esc(t.name)}</button>`).join('')}
          ${canEdit ? `<button class="btn small" data-new-tag>${icon('plus')} Štítek</button>` : ''}</div>
        ${state.sel.size ? `<div class="bulk"><strong>Označeno: ${state.sel.size}</strong>
          ${canEdit && book.tags.length ? `<button class="btn small" data-bulk="tag">Přidat štítek</button><button class="btn small" data-bulk="untag">Odebrat štítek</button>` : ''}
          <button class="btn small" data-bulk="copy">Kopírovat do adresáře…</button>
          ${canEdit ? `<button class="btn small danger" data-bulk="delete">${icon('trash')} Smazat</button>` : ''}
          <button class="btn small" data-bulk="none">Zrušit výběr</button></div>` : ''}
        ${shown.length ? `<div class="table-wrap"><table><thead><tr><th class="check-col"><input type="checkbox" data-all aria-label="Označit vše" ${rows.length && rows.every((c) => state.sel.has(c.id)) ? 'checked' : ''}></th><th>Kontakt</th><th>ID</th><th class="hide-sm">Systém</th><th class="hide-sm">Štítky</th><th></th></tr></thead><tbody>
          ${rows.map((c) => `<tr class="${state.sel.has(c.id) ? 'selected' : ''}">
            <td class="check-col"><input type="checkbox" data-sel="${esc(c.id)}" ${state.sel.has(c.id) ? 'checked' : ''} aria-label="Označit"></td>
            <td class="name-cell"><strong><span class="dot ${c.online ? 'on' : ''}" title="${c.online ? 'online' : 'offline'}"></span>${esc(c.alias || c.hostname || c.id)}${c.hasPassword ? ' <span class="key-mark" title="Heslo je uložené: webový klient se připojí bez ptaní">' + icon('key') + '</span>' : ''}</strong><small>${esc([c.username, c.hostname].filter(Boolean).join('@'))}${c.note ? ' · ' + esc(c.note) : ''}</small></td>
            <td class="mono">${esc(c.id)}</td>
            <td class="hide-sm muted">${esc(c.platform || '—')}</td>
            <td class="hide-sm">${c.tags.map((t) => `<span class="tag" style="${tagStyle(tagColor(t))}">${esc(t)}</span>`).join('')}</td>
            <td class="actions">${pub.webClient !== false ? wcLink(c.id, book.id, 'primary-soft', '<span class="hide-sm">Připojit</span>') : ''}
              <a class="btn icon small" href="rustdesk://${encodeURIComponent(c.id)}" title="Otevřít v aplikaci RustDesk">${icon('link')}</a>
              ${canEdit ? `<button class="btn icon small" data-share-link="${esc(c.id)}" title="Sdílet odkazem (bez účtu)">${icon('share')}</button>` : ''}
              <button class="btn icon small hide-sm" data-copy="${esc(c.id)}" title="Kopírovat ID">${icon('copy')}</button>
              ${canEdit ? `<button class="btn icon small" data-edit="${esc(c.id)}" title="Upravit">${icon('edit')}</button>
              <button class="btn icon small danger" data-del="${esc(c.id)}" title="Smazat">${icon('trash')}</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>${bar}` : `<div class="empty">${contacts.length ? 'Nic neodpovídá hledání.' : canEdit ? 'Adresář je prázdný. Přidejte první kontakt.' : 'Adresář je prázdný.'}</div>`}
      </div>` : '<div class="card empty">Vytvořte si první adresář.</div>'}
    </div>`;

  const bind = (root) => {
    root.querySelectorAll('[data-book]').forEach((b) => b.onclick = () => { state.bookId = b.dataset.book; state.tagFilter = null; state.search = ''; state.sel.clear(); state.page = {}; render(); });
    root.querySelector('[data-new-book]').onclick = () => bookForm(null);
    if (!book) return;
    const on = (sel, fn) => { const el = root.querySelector(sel); if (el) el.onclick = fn; };
    on('[data-edit-book]', () => bookForm(book));
    on('[data-share-book]', () => shareForm(book));
    on('[data-del-book]', () => confirmBox('Smazat adresář', `Opravdu smazat adresář „${book.name}“ i se všemi kontakty (${book.count})?`, () => call('deleteBook', book.id)));
    bindSearch(root, 'search');
    on('[data-new-contact]', () => contactForm(book, null));
    on('[data-new-tag]', () => tagForm(book, null));
    root.querySelector('[data-export]').onclick = () => {
      const blob = new Blob(['﻿' + contactsToCsv(contacts)], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${book.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'adresar'}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const imp = root.querySelector('[data-import]');
    if (imp) imp.onchange = async () => {
      const file = imp.files[0];
      if (!file) return;
      try {
        const rows2 = csvToContacts(await file.text());
        let added = 0, updated = 0;
        const existing = new Set(contacts.map((c) => c.id));
        for (const r2 of rows2) {
          for (const t of r2.tags) if (!book.tags.some((x) => x.name === t)) { await call('saveTag', book.id, { name: t, color: '#3b82f6' }); book.tags.push({ name: t, color: '#3b82f6' }); }
          const was = existing.has(r2.id);
          await call('saveContact', book.id, { ...r2, key: was ? r2.id : null });
          existing.add(r2.id);
          if (was) updated++; else added++;
        }
        toast(`Nahráno: ${added} nových, ${updated} upravených`);
      } catch (e) {
        toast('Nahrání se nepovedlo: ' + e.message, true);
      }
      render();
    };
    root.querySelectorAll('[data-tag]').forEach((b) => {
      b.onclick = () => { state.tagFilter = b.dataset.tag || null; state.page = {}; render(); };
      if (b.dataset.tag && canEdit) b.ondblclick = () => tagForm(book, book.tags.find((t) => t.name === b.dataset.tag));
    });
    root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => contactForm(book, contacts.find((c) => c.id === b.dataset.edit)));
    root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirmBox('Smazat kontakt', `Smazat kontakt ${b.dataset.del} z adresáře?`, () => call('deleteContact', book.id, b.dataset.del)));
    root.querySelectorAll('[data-share-link]').forEach((b) => b.onclick = () => shareLinkForm(book, contacts.find((c) => c.id === b.dataset.shareLink)));
    root.querySelectorAll('[data-sel]').forEach((b) => b.onchange = () => { if (b.checked) state.sel.add(b.dataset.sel); else state.sel.delete(b.dataset.sel); render(); });
    const all = root.querySelector('[data-all]');
    if (all) all.onchange = () => { rows.forEach((c) => (all.checked ? state.sel.add(c.id) : state.sel.delete(c.id))); render(); };
    root.querySelectorAll('[data-bulk]').forEach((b) => b.onclick = () => bulkAction(b.dataset.bulk, book, books));
  };
  return { html, bind };
}

function bulkAction(kind, book, books) {
  const ids = [...state.sel];
  if (kind === 'none') { state.sel.clear(); return render(); }
  if (kind === 'delete') return confirmBox('Smazat kontakty', `Smazat ${ids.length} označených kontaktů z adresáře „${book.name}“?`, async () => { await call('deleteContacts', book.id, ids); state.sel.clear(); toast('Smazáno'); });
  if (kind === 'tag' || kind === 'untag') {
    return modal({
      title: kind === 'tag' ? 'Přidat štítek' : 'Odebrat štítek',
      body: `<p class="muted" style="margin-top:0">Označené kontakty: ${ids.length}</p><div class="tag-pick">${book.tags.map((t) => `<label><input type="checkbox" name="tags" value="${esc(t.name)}"><i class="dot" style="${tagStyle(t.color)};margin:0"></i>${esc(t.name)}</label>`).join('')}</div><div style="height:14px"></div>`,
      submit: kind === 'tag' ? 'Přidat' : 'Odebrat',
      onSubmit: async (fd) => { await call('tagContacts', book.id, ids, fd.getAll('tags'), kind === 'tag' ? 'add' : 'remove'); toast('Štítky upraveny'); },
    });
  }
  if (kind === 'copy') {
    const targets = books.filter((b) => b.id !== book.id && b.rule >= 2);
    if (!targets.length) return toast('Nemáte jiný adresář, do kterého můžete zapisovat.', true);
    return modal({
      title: 'Kopírovat do adresáře',
      body: `<p class="muted" style="margin-top:0">Označené kontakty: ${ids.length}. Kontakty, které už v cílovém adresáři jsou, se přeskočí.</p>
        <label class="field"><span>Cílový adresář</span><select class="input" name="to">${targets.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}${b.mine ? '' : ' (' + esc(b.owner) + ')'}</option>`).join('')}</select></label>`,
      submit: 'Kopírovat',
      onSubmit: async (fd) => { const r = await call('copyContacts', book.id, ids, fd.get('to')); state.sel.clear(); toast(`Zkopírováno: ${r.added}`); },
    });
  }
}

// ---------- CSV (backup / import) ----------
const CSV_COLS = [['id', 'ID'], ['alias', 'Nazev'], ['hostname', 'Pocitac'], ['username', 'Uzivatel'], ['platform', 'System'], ['tags', 'Stitky'], ['note', 'Poznamka']];

function contactsToCsv(list) {
  const cell = (v) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [CSV_COLS.map((c) => c[1]).join(';')];
  for (const c of list) lines.push(CSV_COLS.map(([k]) => cell(k === 'tags' ? c.tags.join(', ') : String(c[k] ?? ''))).join(';'));
  return lines.join('\r\n');
}

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}

function csvToContacts(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('soubor je prázdný');
  const norm = (s) => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const head = rows[0].map(norm);
  const idx = {};
  CSV_COLS.forEach(([k, label]) => { idx[k] = head.findIndex((h) => h === k || h === norm(label)); });
  if (idx.id < 0) throw new Error('chybí sloupec „ID“');
  return rows.slice(1).map((r) => {
    const get = (k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
    return {
      id: get('id').replace(/\s+/g, ''), alias: get('alias'), hostname: get('hostname'), username: get('username'),
      platform: PLATFORMS.find((p) => p.toLowerCase() === get('platform').toLowerCase()) || '',
      tags: get('tags').split(/\s*,\s*/).filter(Boolean), note: get('note'),
    };
  }).filter((c) => c.id);
}

async function bookForm(book) {
  const users = !book && me.isAdmin ? await call('listUsers') : [];
  modal({
    title: book ? 'Upravit adresář' : 'Nový adresář',
    body: `<label class="field"><span>Název</span><input class="input" name="name" value="${esc(book?.name || '')}" required maxlength="100"></label>
      <label class="field"><span>Poznámka</span><input class="input" name="note" value="${esc(book?.note || '')}" maxlength="500"></label>
      ${users.length ? `<label class="field"><span>Vlastník</span><select class="input" name="ownerId">${users.map((u) => `<option value="${esc(u.id)}" ${u.id === me.id ? 'selected' : ''}>${esc(u.name)} (${esc(u.username)})</option>`).join('')}</select></label>` : ''}
      ${book?.personal ? '<div class="hint" style="margin:-4px 0 14px">Toto je osobní adresář vlastníka. V aplikaci RustDesk se zobrazuje jako „Můj adresář“.</div>' : `<label class="check"><input type="checkbox" name="personal"> Nastavit jako osobní adresář</label>
      <div class="hint" style="margin:-8px 0 14px">Osobní adresář má každý jeden; v aplikaci RustDesk je to „Můj adresář“. Ostatní adresáře se v aplikaci zobrazí jako další seznamy a dají se sdílet s ostatními.</div>`}`,
    onSubmit: async (fd) => {
      const r = await call('saveBook', { id: book?.id, name: fd.get('name'), note: fd.get('note'), ownerId: fd.get('ownerId') || undefined, personal: fd.get('personal') === 'on' });
      state.bookId = r.id;
      toast(book ? 'Adresář uložen' : 'Adresář vytvořen');
    },
  });
}

async function shareForm(book) {
  const people = await call('listPeople');
  let shares = book.shares.map((s) => ({ kind: s.kind, id: s.id, rule: s.rule }));
  const label = (s) => (s.kind === 'user' ? (people.users.find((u) => u.id === s.id) || {}).name : '👥 ' + (people.groups.find((g) => g.id === s.id) || {}).name) || '?';
  const form = modal({
    title: `Sdílet „${book.name}“`,
    wide: true,
    body: `<p class="muted" style="margin-top:0">Lidé a skupiny níže uvidí tento adresář na svém účtu i v aplikaci RustDesk.</p>
      <div data-list></div>
      <div class="share-add"><select class="input" data-who><option value="">Přidat uživatele nebo skupinu…</option>
        ${people.groups.length ? `<optgroup label="Skupiny">${people.groups.map((g) => `<option value="group:${esc(g.id)}">${esc(g.name)}</option>`).join('')}</optgroup>` : ''}
        <optgroup label="Uživatelé">${people.users.filter((u) => u.id !== book.ownerId).map((u) => `<option value="user:${esc(u.id)}">${esc(u.name)} (${esc(u.username)})</option>`).join('')}</optgroup></select>
        <select class="input" data-rule style="max-width:180px">${[1, 2, 3].map((r) => `<option value="${r}">${RULES[r]}</option>`).join('')}</select>
        <button type="button" class="btn" data-add>${icon('plus')} Přidat</button></div>
      <div class="hint" style="margin:10px 0 14px"><strong>Jen čtení</strong>: vidí a připojuje se. <strong>Čtení a úpravy</strong>: přidává a upravuje kontakty. <strong>Plná správa</strong>: i maže štítky.</div>`,
    onSubmit: async () => { await call('saveShares', book.id, shares); toast('Sdílení uloženo'); },
  });
  const list = form.querySelector('[data-list]');
  const draw = () => {
    list.innerHTML = shares.length ? `<div class="share-list">${shares.map((s, i) => `<div class="share-row"><span>${esc(label(s))}</span>
      <select class="input" data-r="${i}">${[1, 2, 3].map((r) => `<option value="${r}" ${s.rule === r ? 'selected' : ''}>${RULES[r]}</option>`).join('')}</select>
      <button type="button" class="btn icon small danger" data-rm="${i}" title="Přestat sdílet">${icon('x')}</button></div>`).join('')}</div>` : '<div class="empty" style="padding:16px">Zatím s nikým nesdíleno.</div>';
    list.querySelectorAll('[data-r]').forEach((el) => el.onchange = () => { shares[el.dataset.r].rule = Number(el.value); });
    list.querySelectorAll('[data-rm]').forEach((el) => el.onclick = () => { shares.splice(Number(el.dataset.rm), 1); draw(); });
  };
  draw();
  form.querySelector('[data-add]').onclick = () => {
    const v = form.querySelector('[data-who]').value;
    if (!v) return;
    const [kind, id] = v.split(':');
    const rule = Number(form.querySelector('[data-rule]').value);
    const ex = shares.find((s) => s.kind === kind && s.id === id);
    if (ex) ex.rule = rule; else shares.push({ kind, id, rule });
    form.querySelector('[data-who]').value = '';
    draw();
  };
}

function contactForm(book, c) {
  modal({
    title: c ? 'Upravit kontakt' : 'Nový kontakt',
    body: `<label class="field"><span>RustDesk ID</span><input class="input mono" name="id" value="${esc(c?.id || '')}" required placeholder="např. 123456789" inputmode="numeric"><div class="hint">Číslo, které aplikace RustDesk ukazuje na druhém počítači.</div></label>
      <label class="field"><span>Název (přezdívka)</span><input class="input" name="alias" value="${esc(c?.alias || '')}" placeholder="např. Táta – PC"></label>
      <div class="grid-2" style="gap:12px">
        <label class="field"><span>Název počítače</span><input class="input" name="hostname" value="${esc(c?.hostname || '')}"></label>
        <label class="field"><span>Uživatel</span><input class="input" name="username" value="${esc(c?.username || '')}"></label>
      </div>
      <label class="field"><span>Systém</span><select class="input" name="platform"><option value="">Neuvedeno</option>${PLATFORMS.map((p) => `<option ${c?.platform === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      ${book.tags.length ? `<div class="field" style="margin-bottom:14px"><span style="display:block;font-size:13px;font-weight:600;margin-bottom:5px">Štítky</span><div class="tag-pick">${book.tags.map((t) => `<label><input type="checkbox" name="tags" value="${esc(t.name)}" ${c?.tags.includes(t.name) ? 'checked' : ''}><i class="dot" style="${tagStyle(t.color)};margin:0"></i>${esc(t.name)}</label>`).join('')}</div></div>` : ''}
      <label class="field"><span>Heslo vzdáleného počítače (nepovinné)</span><input class="input" name="password" type="password" autocomplete="new-password" placeholder="${c?.hasPassword ? 'uloženo – nechte prázdné, pokud neměníte' : 'webový klient se pak nebude ptát'}">
        <div class="hint">Uloží se na server a použije ho webový klient${book.personal ? '' : ' i aplikace RustDesk u lidí, se kterými adresář sdílíte'}.</div></label>
      ${c?.hasPassword ? '<label class="check"><input type="checkbox" name="clearPassword"> Smazat uložené heslo</label>' : ''}
      <label class="field"><span>Poznámka</span><textarea class="input" name="note">${esc(c?.note || '')}</textarea></label>`,
    onSubmit: async (fd) => {
      await call('saveContact', book.id, {
        key: c?.id, id: fd.get('id'), alias: fd.get('alias'), hostname: fd.get('hostname'), username: fd.get('username'),
        platform: fd.get('platform'), tags: fd.getAll('tags'), note: fd.get('note'), password: fd.get('password') || undefined, clearPassword: fd.get('clearPassword') === 'on',
      });
      toast(c ? 'Kontakt uložen' : 'Kontakt přidán');
    },
  });
}

function shareLinkForm(book, c) {
  modal({
    title: 'Sdílet odkazem',
    body: `<p class="muted" style="margin-top:0">Kdo dostane odkaz, připojí se k počítači <strong>${esc(c.alias || c.hostname || c.id)}</strong> přímo v prohlížeči, bez účtu a bez zadávání hesla. Odkaz můžete kdykoli zrušit.</p>
      <label class="field"><span>Heslo vzdáleného počítače</span><input class="input" name="password" type="password" autocomplete="new-password" placeholder="${c.hasPassword ? 'použije se uložené heslo' : 'povinné'}"></label>
      <label class="field"><span>Platnost</span><select class="input" name="hours"><option value="1">1 hodina</option><option value="24" selected>24 hodin</option><option value="168">7 dní</option><option value="720">30 dní</option><option value="0">Bez omezení</option></select></label>
      <label class="check"><input type="checkbox" name="viewOnly" checked> Jen sledování (bez myši a klávesnice)</label>`,
    submit: 'Vytvořit odkaz',
    onSubmit: async (fd) => {
      const r = await call('createShareLink', { bookId: book.id, contactId: c.id, password: fd.get('password'), hours: Number(fd.get('hours')), viewOnly: fd.get('viewOnly') === 'on' });
      setTimeout(() => modal({
        title: 'Odkaz je připravený',
        body: `<p class="muted" style="margin-top:0">Pošlete ho tomu, kdo se má připojit. Seznam odkazů najdete na stránce „Sdílené odkazy“.</p><div class="toolbar"><input class="input mono" readonly value="${esc(shareUrl(r.token))}"><button type="button" class="btn primary" data-cp>${icon('copy')} Kopírovat</button></div><div style="height:14px"></div>`,
        submit: '', cancel: 'Zavřít', onSubmit: () => {},
      }).querySelector('[data-cp]').onclick = () => copy(shareUrl(r.token), 'Odkaz zkopírován'), 0);
    },
  });
}

function tagForm(book, t) {
  modal({
    title: t ? 'Upravit štítek' : 'Nový štítek',
    body: `<label class="field"><span>Název</span><input class="input" name="name" value="${esc(t?.name || '')}" required maxlength="40"></label>
      <label class="field"><span>Barva</span><input class="input" type="color" name="color" value="${esc(t?.color || '#3b82f6')}" style="height:42px;padding:4px"></label>
      ${t && book.rule >= 3 ? '<button type="button" class="btn small danger" data-del-tag>Smazat štítek</button><div style="height:14px"></div>' : ''}`,
    onSubmit: async (fd) => {
      await call('saveTag', book.id, { oldName: t?.name, name: fd.get('name'), color: fd.get('color') });
      toast('Štítek uložen');
    },
  });
  const del = $modal.querySelector('[data-del-tag]');
  if (del) del.onclick = async () => { await call('deleteTag', book.id, t.name); $modal.innerHTML = ''; if (state.tagFilter === t.name) state.tagFilter = null; render(); toast('Štítek smazán'); };
}

// ---------- devices ----------
async function viewDevices() {
  const [devices, books, groups] = await Promise.all([call('listDevices'), call('listBooks'), call('listDeviceGroups')]);
  const q = state.devSearch.toLowerCase();
  const shown = devices.filter((d) => (!q || [d.id, d.hostname, d.username, d.os, d.owner, d.note, d.groupName].some((v) => String(v || '').toLowerCase().includes(q)))
    && (!state.devGroup || (state.devGroup === '-' ? !d.groupId : d.groupId === state.devGroup))
    && (!state.devOnline || (state.devOnline === 'on' ? d.online : !d.online)));
  for (const id of [...state.devSel]) if (!devices.some((d) => d.id === id)) state.devSel.delete(id);
  const writable = books.filter((b) => b.rule >= 2);
  const { rows, bar } = paged('devices', shown);
  const html = `<div class="page-head"><div><h1>Zařízení</h1><p>Počítače s aplikací RustDesk, které se hlásí tomuto serveru.</p></div></div>
    <div class="card">
      <div class="card-body" style="padding-bottom:12px"><div class="toolbar"><input class="input" type="search" placeholder="Hledat zařízení…" value="${esc(state.devSearch)}" data-search>
        <select class="input narrow" data-filter="devGroup"><option value="">Všechny skupiny</option>${groups.map((g) => `<option value="${esc(g.id)}" ${state.devGroup === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}<option value="-" ${state.devGroup === '-' ? 'selected' : ''}>Bez skupiny</option></select>
        <select class="input narrow" data-filter="devOnline"><option value="">Online i offline</option><option value="on" ${state.devOnline === 'on' ? 'selected' : ''}>Jen online</option><option value="off" ${state.devOnline === 'off' ? 'selected' : ''}>Jen offline</option></select></div></div>
      ${state.devSel.size ? `<div class="bulk"><strong>Označeno: ${state.devSel.size}</strong><button class="btn small" data-bulk="add" ${writable.length ? '' : 'disabled'}>${icon('plus')} Do adresáře…</button>${me.isAdmin ? `<button class="btn small" data-bulk="group">Skupina…</button>` : ''}<button class="btn small danger" data-bulk="delete">${icon('trash')} Odebrat</button><button class="btn small" data-bulk="none">Zrušit výběr</button></div>` : ''}
      ${shown.length ? `<div class="table-wrap"><table><thead><tr><th class="check-col"><input type="checkbox" data-all aria-label="Označit vše" ${rows.length && rows.every((d) => state.devSel.has(d.id)) ? 'checked' : ''}></th><th>Zařízení</th><th>ID</th><th class="hide-sm">Systém</th><th class="hide-sm">Skupina</th>${me.isAdmin ? '<th class="hide-sm">Účet</th>' : ''}<th>Stav</th><th></th></tr></thead><tbody>
        ${rows.map((d) => `<tr class="${state.devSel.has(d.id) ? 'selected' : ''}">
          <td class="check-col"><input type="checkbox" data-sel="${esc(d.id)}" ${state.devSel.has(d.id) ? 'checked' : ''} aria-label="Označit"></td>
          <td class="name-cell"><strong>${esc(d.hostname || '—')}</strong><small>${esc([d.username, d.version ? 'RustDesk ' + d.version : '', d.note].filter(Boolean).join(' · '))}</small></td>
          <td class="mono">${esc(d.id)}</td>
          <td class="hide-sm muted">${esc(d.os || '—')}</td>
          <td class="hide-sm">${esc(d.groupName || '—')}</td>
          ${me.isAdmin ? `<td class="hide-sm">${esc(d.owner || '—')}</td>` : ''}
          <td>${d.online ? `<span class="pill">online</span>${d.conns ? ` <span class="pill violet" title="Právě se k němu někdo připojuje">připojeno ${d.conns}</span>` : ''}` : `<span class="pill grey">${ago(d.lastSeen)}</span>`}</td>
          <td class="actions">${pub.webClient !== false ? wcLink(d.id, '', 'primary-soft', '<span class="hide-sm">Připojit</span>') : ''}
            <button class="btn icon small" data-edit="${esc(d.id)}" title="Podrobnosti a poznámka">${icon('edit')}</button>
            <button class="btn icon small danger" data-del="${esc(d.id)}" title="Odebrat">${icon('trash')}</button></td></tr>`).join('')}
      </tbody></table></div>${bar}` : `<div class="empty">${devices.length ? 'Nic neodpovídá hledání.' : 'Zatím se nepřihlásilo žádné zařízení. Nastavte aplikaci RustDesk podle stránky „Server a připojení“.'}</div>`}
    </div>`;
  const bind = (root) => {
    bindSearch(root, 'devSearch');
    root.querySelectorAll('[data-filter]').forEach((s) => s.onchange = () => { state[s.dataset.filter] = s.value; state.page = {}; render(); });
    root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirmBox('Odebrat zařízení', `Odebrat zařízení ${b.dataset.del} ze seznamu? Až se znovu ozve, objeví se tu zase.`, () => call('deleteDevice', b.dataset.del)));
    root.querySelectorAll('[data-sel]').forEach((b) => b.onchange = () => { if (b.checked) state.devSel.add(b.dataset.sel); else state.devSel.delete(b.dataset.sel); render(); });
    const all = root.querySelector('[data-all]');
    if (all) all.onchange = () => { rows.forEach((d) => (all.checked ? state.devSel.add(d.id) : state.devSel.delete(d.id))); render(); };
    root.querySelectorAll('[data-bulk]').forEach((b) => b.onclick = () => {
      const ids = [...state.devSel];
      if (b.dataset.bulk === 'none') { state.devSel.clear(); return render(); }
      if (b.dataset.bulk === 'delete') return confirmBox('Odebrat zařízení', `Odebrat ${ids.length} zařízení ze seznamu?`, async () => { await call('deleteDevices', ids); state.devSel.clear(); });
      if (b.dataset.bulk === 'group') return modal({
        title: 'Skupina zařízení', body: `<label class="field"><span>Přesunout ${ids.length} zařízení do skupiny</span><select class="input" name="g"><option value="">— bez skupiny —</option>${groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select></label>`,
        onSubmit: async (fd) => { for (const id of ids) { const d = devices.find((x) => x.id === id); await call('saveDevice', { id, note: d.note || '', groupId: fd.get('g') || null }); } state.devSel.clear(); toast('Uloženo'); },
      });
      return modal({
        title: 'Přidat do adresáře',
        body: `<p class="muted" style="margin-top:0">Označená zařízení: ${ids.length}</p><label class="field"><span>Adresář</span><select class="input" name="book">${writable.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.mine ? '' : ' (' + esc(x.owner) + ')'}</option>`).join('')}</select></label>`,
        submit: 'Přidat',
        onSubmit: async (fd) => { const r = await call('addDevicesToBook', fd.get('book'), ids); state.devSel.clear(); toast(`Přidáno: ${r.added}`); },
      });
    });
    root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = async () => {
      const d = devices.find((x) => x.id === b.dataset.edit);
      const users = me.isAdmin ? await call('listUsers') : [];
      modal({
        title: 'Zařízení ' + d.id,
        body: `<div class="kv" style="margin-bottom:16px;grid-template-columns:130px minmax(0,1fr)">
            <div class="k">Počítač</div><div class="v">${esc(d.hostname || '—')}</div>
            <div class="k">Systém</div><div class="v">${esc(d.os || '—')}</div>
            <div class="k">Procesor</div><div class="v">${esc(d.cpu || '—')}</div>
            <div class="k">Paměť</div><div class="v">${esc(d.memory || '—')}</div>
            <div class="k">Verze RustDesk</div><div class="v">${esc(d.version || '—')}</div>
            <div class="k">Poprvé</div><div class="v">${dateTime(d.firstSeen)}</div>
            <div class="k">Naposledy</div><div class="v">${d.online ? 'online' : ago(d.lastSeen)}</div></div>
          ${me.isAdmin ? `<div class="grid-2" style="gap:12px"><label class="field"><span>Účet</span><select class="input" name="userId"><option value="">— nikdo —</option>${users.map((u) => `<option value="${esc(u.id)}" ${u.id === d.userId ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
            <label class="field"><span>Skupina</span><select class="input" name="groupId"><option value="">— bez skupiny —</option>${groups.map((g) => `<option value="${esc(g.id)}" ${g.id === d.groupId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label></div>` : ''}
          <label class="field"><span>Poznámka</span><textarea class="input" name="note">${esc(d.note || '')}</textarea></label>`,
        onSubmit: async (fd) => {
          await call('saveDevice', me.isAdmin ? { id: d.id, note: fd.get('note'), userId: fd.get('userId') || null, groupId: fd.get('groupId') || null } : { id: d.id, note: fd.get('note') });
          toast('Uloženo');
        },
      });
    });
  };
  return { html, bind };
}

// ---------- share links ----------
async function viewShares() {
  const links = await call('listShareLinks');
  const { rows, bar } = paged('shares', links);
  const html = `<div class="page-head"><div><h1>Sdílené odkazy</h1><p>Odkazy, přes které se lze připojit k jednomu počítači ve webovém klientovi bez účtu. Nový odkaz vytvoříte v adresáři u kontaktu (ikona sdílení).</p></div></div>
    <div class="card">${links.length ? `<div class="table-wrap"><table><thead><tr><th>Počítač</th><th class="hide-sm">Adresář</th>${me.isAdmin ? '<th class="hide-sm">Vytvořil</th>' : ''}<th>Platnost</th><th class="hide-sm">Režim</th><th></th></tr></thead><tbody>
      ${rows.map((s) => `<tr><td class="name-cell"><strong>${esc(s.alias || s.contactId)}</strong><small class="mono">${esc(s.contactId)}</small></td>
        <td class="hide-sm">${esc(s.book || '—')}</td>${me.isAdmin ? `<td class="hide-sm">${esc(s.user)}</td>` : ''}
        <td>${s.expired ? '<span class="pill red">vypršel</span>' : s.expiresAt ? `<span class="pill">ještě ${until(s.expiresAt)}</span>` : '<span class="pill grey">bez omezení</span>'}<br><small class="muted">vytvořen ${ago(s.createdAt)}</small></td>
        <td class="hide-sm">${s.viewOnly ? 'jen sledování' : 'plné ovládání'}</td>
        <td class="actions">${!s.expired ? `<button class="btn small" data-copy="${esc(shareUrl(s.token))}">${icon('copy')}<span class="hide-sm">Kopírovat odkaz</span></button>` : ''}<button class="btn icon small danger" data-del="${esc(s.id)}" title="Zrušit odkaz">${icon('trash')}</button></td></tr>`).join('')}
    </tbody></table></div>${bar}` : '<div class="empty">Zatím žádné sdílené odkazy.</div>'}</div>`;
  return {
    html,
    bind(root) {
      root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirmBox('Zrušit odkaz', 'Odkaz přestane fungovat. Pokračovat?', () => call('deleteShareLink', b.dataset.del), 'Zrušit odkaz'));
    },
  };
}

// ---------- logs ----------
async function viewLogs() {
  const tab = state.logTab;
  const list = await call(tab === 'login' ? 'listLoginLogs' : tab === 'file' ? 'listFileLogs' : 'listConnLogs');
  const q = state.logSearch.toLowerCase();
  const shown = !q ? list : list.filter((x) => JSON.stringify(x).toLowerCase().includes(q));
  const { rows, bar } = paged('logs-' + tab, shown);
  let table = '';
  if (tab === 'conn') {
    table = `<thead><tr><th>Počítač</th><th>Kdo se připojil</th><th class="hide-sm">Druh</th><th>Začátek</th><th class="hide-sm">Délka</th><th class="hide-sm">IP adresa</th><th></th></tr></thead><tbody>
      ${rows.map((c) => `<tr><td class="name-cell"><strong>${esc(c.hostname || c.deviceId)}</strong><small class="mono">${esc(c.deviceId)}</small></td>
        <td class="name-cell"><strong>${esc(c.peerName || '—')}</strong><small class="mono">${esc(c.peerId === 'web' ? 'webový klient' : c.peerId)}</small></td>
        <td class="hide-sm">${esc(CONN_TYPES[c.type] || 'Jiné')}</td><td>${dateTime(c.startedAt)}</td>
        <td class="hide-sm">${c.closedAt ? duration(c.startedAt, c.closedAt) : '<span class="pill">právě běží</span>'}</td><td class="hide-sm mono">${esc(c.ip)}</td>
        <td class="actions">${me.isAdmin && !c.closedAt ? `<button class="btn small danger" data-kick="${esc(c.id)}" ${c.kickRequested ? 'disabled title="Odpojení odesláno"' : 'title="Zařízení připojení ukončí do pár sekund"'}>${c.kickRequested ? 'Odpojuji…' : 'Odpojit'}</button>` : ''}</td></tr>`).join('')}</tbody>`;
  } else if (tab === 'file') {
    table = `<thead><tr><th>Počítač</th><th>Kdo</th><th>Směr</th><th>Soubory</th><th class="hide-sm">Kdy</th></tr></thead><tbody>
      ${rows.map((f) => `<tr><td class="name-cell"><strong>${esc(f.hostname || f.deviceId)}</strong><small class="mono">${esc(f.deviceId)}</small></td>
        <td class="name-cell"><strong>${esc(f.peerName || '—')}</strong><small class="mono">${esc(f.peerId)}</small></td>
        <td>${f.direction === 'download' ? 'stažení z počítače' : 'nahrání do počítače'}</td>
        <td class="name-cell"><strong class="mono" style="font-weight:500">${esc(f.path)}</strong><small>${f.num} ${f.num === 1 ? 'soubor' : 'souborů'}${f.files.length ? ': ' + f.files.slice(0, 3).map((x) => esc(x[0] || 'soubor') + ' (' + size(x[1]) + ')').join(', ') : ''}</small></td>
        <td class="hide-sm">${dateTime(f.at)}</td></tr>`).join('')}</tbody>`;
  } else {
    table = `<thead><tr><th>Kdy</th>${me.isAdmin ? '<th>Uživatel</th>' : ''}<th>Odkud</th><th class="hide-sm">Způsob</th><th class="hide-sm">IP adresa</th></tr></thead><tbody>
      ${rows.map((l) => `<tr><td>${dateTime(l.at)}</td>${me.isAdmin ? `<td>${esc(l.user || '—')}</td>` : ''}
        <td class="name-cell"><strong style="font-weight:500">${esc(CLIENTS[l.client] || l.client)}</strong><small>${esc([l.deviceId, l.platform].filter(Boolean).join(' · '))}</small></td>
        <td class="hide-sm">${esc(l.method)}</td><td class="hide-sm mono">${esc(l.ip)}</td></tr>`).join('')}</tbody>`;
  }
  const tabs = [['conn', 'Připojení'], ['file', 'Přenosy souborů'], ['login', 'Přihlášení']];
  const html = `<div class="page-head"><div><h1>Záznamy</h1><p>Kdo se kdy připojil k vašim počítačům, jaké soubory přenášel a kdy se kdo přihlásil. Připojení a soubory hlásí samy aplikace RustDesk.</p></div>
      ${me.isAdmin && list.length ? '<button class="btn danger" data-clear>Smazat tyto záznamy</button>' : ''}</div>
    <div class="tabs">${tabs.map(([k, t]) => `<button class="tab ${tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('')}</div>
    <div class="card"><div class="card-body" style="padding-bottom:12px"><div class="toolbar"><input class="input" type="search" placeholder="Hledat…" value="${esc(state.logSearch)}" data-search></div></div>
      ${shown.length ? `<div class="table-wrap"><table>${table}</table></div>${bar}` : `<div class="empty">${list.length ? 'Nic neodpovídá hledání.' : 'Zatím žádné záznamy.'}</div>`}</div>`;
  return {
    html,
    bind(root) {
      bindSearch(root, 'logSearch');
      root.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { state.logTab = b.dataset.tab; state.logSearch = ''; render(); });
      root.querySelectorAll('[data-kick]').forEach((b) => b.onclick = async () => { await call('disconnectConn', b.dataset.kick); toast('Odpojení odesláno, zařízení ho provede při dalším ohlášení'); render(); });
      const cl = root.querySelector('[data-clear]');
      if (cl) cl.onclick = () => confirmBox('Smazat záznamy', `Smazat všechny záznamy v kartě „${tabs.find((t) => t[0] === tab)[1]}“?`, () => call('clearLogs', tab, 'all'));
    },
  };
}

// ---------- users ----------
async function viewUsers() {
  if (!me.isAdmin) return { html: '<div class="card empty">Tuto stránku vidí jen správce.</div>' };
  const [users, groups] = await Promise.all([call('listUsers'), call('listGroups')]);
  const html = `<div class="page-head"><div><h1>Uživatelé</h1><p>Účty, kterými se lidé přihlašují do aplikace RustDesk, webového klienta i této administrace.</p></div>
    <button class="btn primary" data-new>${icon('plus')} Nový uživatel</button></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>Uživatel</th><th class="hide-sm">E-mail</th><th class="hide-sm">Skupina</th><th>Role</th><th class="hide-sm">Adresáře</th><th class="hide-sm">Přihlášen</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr>
        <td class="name-cell"><strong>${esc(u.name)}</strong><small>${esc(u.username)}${u.oauth.length ? ' · ' + u.oauth.map(esc).join(', ') : ''}</small></td>
        <td class="hide-sm">${esc(u.email || '—')}</td>
        <td class="hide-sm">${esc(u.groupName || '—')}</td>
        <td>${u.status === 0 ? '<span class="pill red">zablokován</span>' : u.isAdmin ? '<span class="pill">správce</span>' : '<span class="pill grey">uživatel</span>'}${u.otp ? ' <span class="pill violet" title="Dvoufázové ověření zapnuto">OTP</span>' : ''}</td>
        <td class="hide-sm">${u.books}</td>
        <td class="hide-sm muted">${ago(u.lastLogin)}</td>
        <td class="actions">${u.otp ? `<button class="btn icon small" data-otp-off="${esc(u.id)}" title="Vypnout dvoufázové ověření (OTP)">${icon('shield')}</button>` : ''}<button class="btn icon small" data-edit="${esc(u.id)}" title="Upravit">${icon('edit')}</button>
          ${u.id !== me.id ? `<button class="btn icon small danger" data-del="${esc(u.id)}" title="Smazat">${icon('trash')}</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div></div>`;
  const bind = (root) => {
    root.querySelector('[data-new]').onclick = () => userForm(null, groups);
    root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => userForm(users.find((u) => u.id === b.dataset.edit), groups));
    root.querySelectorAll('[data-otp-off]').forEach((b) => b.onclick = () => {
      const u = users.find((x) => x.id === b.dataset.otpOff);
      confirmBox('Vypnout dvoufázové ověření', `Uživatel ${u.name} se pak přihlásí jen heslem. Ověření si může znovu zapnout v Můj účet.`, () => call('otpReset', u.id), 'Vypnout');
    });
    root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
      const u = users.find((x) => x.id === b.dataset.del);
      confirmBox('Smazat uživatele', `Smazat uživatele ${u.name} i s jeho adresáři?`, () => call('deleteUser', u.id));
    });
  };
  return { html, bind };
}

function userForm(u, groups) {
  modal({
    title: u ? 'Upravit uživatele' : 'Nový uživatel',
    body: `<label class="field"><span>Uživatelské jméno</span><input class="input" name="username" value="${esc(u?.username || '')}" ${u ? 'disabled' : 'required'}></label>
      <label class="field"><span>Celé jméno</span><input class="input" name="name" value="${esc(u?.name || '')}"></label>
      <label class="field"><span>E-mail</span><input class="input" name="email" type="email" value="${esc(u?.email || '')}"></label>
      <label class="field"><span>Skupina</span><select class="input" name="groupId"><option value="">— bez skupiny —</option>${groups.map((g) => `<option value="${esc(g.id)}" ${u?.groupId === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      <label class="field"><span>${u ? 'Nové heslo' : 'Heslo'}</span><input class="input" name="password" type="password" autocomplete="new-password" ${u ? 'placeholder="Nechte prázdné, pokud neměníte"' : 'required'}></label>
      <label class="field"><span>Poznámka</span><input class="input" name="note" value="${esc(u?.note || '')}"></label>
      <label class="check"><input type="checkbox" name="isAdmin" ${u?.isAdmin ? 'checked' : ''}> Správce (vidí a spravuje vše)</label>
      <label class="check"><input type="checkbox" name="blocked" ${u?.status === 0 ? 'checked' : ''}> Zablokovat účet</label>
      ${u?.otp ? '<label class="check"><input type="checkbox" name="otpReset"> Vypnout dvoufázové ověření (ztracený telefon)</label>' : ''}`,
    onSubmit: async (fd) => {
      await call('saveUser', { id: u?.id, username: fd.get('username'), name: fd.get('name'), email: fd.get('email'), note: fd.get('note'), groupId: fd.get('groupId') || null, password: fd.get('password'), isAdmin: fd.get('isAdmin') === 'on', status: fd.get('blocked') === 'on' ? 0 : 1 });
      if (fd.get('otpReset') === 'on') await call('otpReset', u.id);
      toast('Uživatel uložen');
    },
  });
}

// ---------- groups ----------
async function viewGroups() {
  if (!me.isAdmin) return { html: '<div class="card empty">Tuto stránku vidí jen správce.</div>' };
  const users = state.groupTab === 'users';
  const list = await call(users ? 'listGroups' : 'listDeviceGroups');
  const html = `<div class="page-head"><div><h1>Skupiny</h1><p>${users ? 'Skupiny lidí: adresář můžete sdílet s celou skupinou. Ve „sdílené“ skupině členové navzájem vidí svá zařízení.' : 'Skupiny zařízení pro přehled a filtrování. Aplikace RustDesk je ukazuje v seznamu dostupných zařízení.'}</p></div>
    <button class="btn primary" data-new>${icon('plus')} Nová skupina</button></div>
    <div class="tabs"><button class="tab ${users ? 'on' : ''}" data-tab="users">Skupiny uživatelů</button><button class="tab ${!users ? 'on' : ''}" data-tab="devices">Skupiny zařízení</button></div>
    <div class="card">${list.length ? `<div class="table-wrap"><table><thead><tr><th>Název</th><th class="hide-sm">Poznámka</th>${users ? '<th>Typ</th><th>Členů</th>' : '<th>Zařízení</th>'}<th></th></tr></thead><tbody>
      ${list.map((g) => `<tr><td><strong>${esc(g.name)}</strong></td><td class="hide-sm muted">${esc(g.note || '—')}</td>
        ${users ? `<td>${g.shared ? '<span class="pill violet">sdílená</span>' : '<span class="pill grey">běžná</span>'}</td><td>${g.members}</td>` : `<td>${g.devices}</td>`}
        <td class="actions"><button class="btn icon small" data-edit="${esc(g.id)}" title="Upravit">${icon('edit')}</button><button class="btn icon small danger" data-del="${esc(g.id)}" title="Smazat">${icon('trash')}</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Zatím žádné skupiny.</div>'}</div>`;
  const form = (g) => modal({
    title: g ? 'Upravit skupinu' : 'Nová skupina',
    body: `<label class="field"><span>Název</span><input class="input" name="name" value="${esc(g?.name || '')}" required maxlength="60"></label>
      <label class="field"><span>Poznámka</span><input class="input" name="note" value="${esc(g?.note || '')}"></label>
      ${users ? `<label class="check"><input type="checkbox" name="shared" ${g?.shared ? 'checked' : ''}> Sdílená skupina: členové navzájem vidí svá zařízení</label>` : ''}`,
    onSubmit: async (fd) => { await call(users ? 'saveGroup' : 'saveDeviceGroup', { id: g?.id, name: fd.get('name'), note: fd.get('note'), shared: fd.get('shared') === 'on' }); toast('Skupina uložena'); },
  });
  return {
    html,
    bind(root) {
      root.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { state.groupTab = b.dataset.tab; render(); });
      root.querySelector('[data-new]').onclick = () => form(null);
      root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => form(list.find((g) => g.id === b.dataset.edit)));
      root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirmBox('Smazat skupinu', 'Smazat skupinu? Členové ani zařízení se nesmažou, jen ze skupiny vypadnou.', () => call(users ? 'deleteGroup' : 'deleteDeviceGroup', b.dataset.del)));
    },
  };
}

// ---------- sign-in providers ----------
async function viewOauth() {
  if (!me.isAdmin) return { html: '<div class="card empty">Tuto stránku vidí jen správce.</div>' };
  const [list, info] = await Promise.all([call('listOauth'), call('serverInfo').catch(() => ({}))]);
  const kinds = { github: 'GitHub', google: 'Google', oidc: 'OpenID Connect' };
  const html = `<div class="page-head"><div><h1>Přihlášení přes účty</h1><p>Lidé se mohou přihlásit účtem Google, GitHub nebo jiným poskytovatelem s OpenID Connect (Microsoft, Keycloak, Authentik…), v administraci i v aplikaci RustDesk.</p></div>
    <button class="btn primary" data-new>${icon('plus')} Přidat poskytovatele</button></div>
    <div class="card" style="margin-bottom:16px"><div class="card-body"><strong>Adresa pro přesměrování (Redirect URI)</strong>
      <p class="muted" style="margin:4px 0 10px">Tuto adresu zadejte u poskytovatele při zakládání aplikace. Musí přesně sedět s adresou, na které tuto administraci otevíráte (nastavte ji v „Server a připojení“ jako API server).</p>
      <div class="toolbar"><input class="input mono" readonly value="${esc(info.callback || '')}"><button class="btn" data-copy="${esc(info.callback || '')}">${icon('copy')} Kopírovat</button></div></div></div>
    <div class="card">${list.length ? `<div class="table-wrap"><table><thead><tr><th>Název</th><th>Druh</th><th class="hide-sm">Client ID</th><th class="hide-sm">Nové účty</th><th></th></tr></thead><tbody>
      ${list.map((o) => `<tr><td class="name-cell"><strong>${providerMark(o.kind)}${esc(o.label)}</strong><small class="mono">${esc(o.name)}</small></td><td>${kinds[o.kind]}</td><td class="hide-sm mono">${esc(o.clientId)}</td>
        <td class="hide-sm">${o.autoRegister ? 'zakládat automaticky' : 'jen propojené účty'}</td>
        <td class="actions"><button class="btn icon small" data-edit="${esc(o.id)}" title="Upravit">${icon('edit')}</button><button class="btn icon small danger" data-del="${esc(o.id)}" title="Smazat">${icon('trash')}</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Zatím žádný poskytovatel. Bez něj se lidé přihlašují jménem a heslem.</div>'}</div>`;
  const form = (o) => {
    const f = modal({
      title: o ? 'Upravit poskytovatele' : 'Nový poskytovatel',
      body: `<label class="field"><span>Druh</span><select class="input" name="kind">${Object.entries(kinds).map(([k, t]) => `<option value="${k}" ${o?.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <div class="grid-2" style="gap:12px"><label class="field"><span>Krátký název</span><input class="input mono" name="name" value="${esc(o?.name || '')}" placeholder="google" required><div class="hint">Malá písmena, bez mezer.</div></label>
        <label class="field"><span>Popisek na tlačítku</span><input class="input" name="label" value="${esc(o?.label || '')}" placeholder="Google"></label></div>
        <label class="field" data-issuer><span>Adresa poskytovatele (Issuer)</span><input class="input mono" name="issuer" value="${esc(o?.issuer || '')}" placeholder="https://login.microsoftonline.com/<tenant>/v2.0"></label>
        <label class="field"><span>Client ID</span><input class="input mono" name="clientId" value="${esc(o?.clientId || '')}" required></label>
        <label class="field"><span>Client Secret</span><input class="input mono" name="clientSecret" type="password" value="${esc(o?.clientSecret || '')}" autocomplete="off"></label>
        <label class="field"><span>Oprávnění (scopes)</span><input class="input mono" name="scopes" value="${esc(o?.scopes || '')}" placeholder="nechte prázdné pro výchozí"></label>
        <label class="check"><input type="checkbox" name="autoRegister" ${o?.autoRegister ? 'checked' : ''}> Zakládat nové účty automaticky (jinak se účet musí nejdřív propojit v „Můj účet“)</label>
        <label class="check"><input type="checkbox" name="pkce" ${o?.pkce !== false ? 'checked' : ''}> Používat PKCE (doporučeno)</label>`,
      onSubmit: async (fd) => {
        await call('saveOauth', { id: o?.id, kind: fd.get('kind'), name: fd.get('name'), label: fd.get('label'), issuer: fd.get('issuer'), clientId: fd.get('clientId'), clientSecret: fd.get('clientSecret'), scopes: fd.get('scopes'), autoRegister: fd.get('autoRegister') === 'on', pkce: fd.get('pkce') === 'on' });
        toast('Uloženo');
      },
    });
    const kind = f.querySelector('[name=kind]');
    const sync = () => { f.querySelector('[data-issuer]').hidden = kind.value !== 'oidc'; };
    kind.onchange = sync;
    sync();
  };
  return {
    html,
    bind(root) {
      root.querySelector('[data-new]').onclick = () => form(null);
      root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => form(list.find((o) => o.id === b.dataset.edit)));
      root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirmBox('Smazat poskytovatele', 'Propojení účtů s tímto poskytovatelem se zruší.', () => call('deleteOauth', b.dataset.del)));
    },
  };
}

// ---------- server ----------
// ---------- import from lejianwen/rustdesk-api ----------
async function viewImport() {
  if (!me.isAdmin) return { html: '<div class="card empty">Tuto stránku vidí jen správce.</div>' };
  const demo = store.mode === 'demo';
  const html = `<div class="page-head"><div><h1>Převod ze starého serveru</h1><p>Přenese data z dosavadního rustdesk-api (lejianwen) do tohoto serveru.</p></div></div><!--tabs-->
    <div class="grid-2">
      <div class="card"><div class="card-head"><h2>Nahrát databázi</h2></div><div class="card-body">
        ${demo ? '<div class="banner"><span>Převod funguje jen na skutečném serveru, ne v ukázce.</span></div>' : ''}
        <ol class="steps">
          <li>${t('Na starém serveru najděte ve složce s daty soubor {0} (v Dockeru je to složka připojená jako {1}).', '<code>rustdeskapi.db</code>', '<code>/app/data</code>')}</li>
          <li>Stáhněte si ho do počítače a nahrajte sem.</li>
          <li>${t('Klíč RustDesk Serveru ({0} a {1}) zkopírujte do složky {2} nového serveru a restartujte ho. Aplikace pak nemusíte nastavovat znovu.', '<code>id_ed25519</code>', '<code>id_ed25519.pub</code>', '<code>rustdesk-data</code>')}</li>
        </ol>
        <form data-import-form class="import-form">
          <label class="btn ${demo ? 'disabled' : ''}">${icon('upload')} Vybrat soubor rustdeskapi.db<input type="file" name="file" accept=".db,.sqlite,.sqlite3,application/octet-stream" hidden ${demo ? 'disabled' : ''}></label>
          <span class="muted" data-file-name>Soubor nevybrán</span>
          <button class="btn primary" data-run disabled>Převést</button>
        </form>
        <div data-result></div>
      </div></div>
      <div class="card"><div class="card-head"><h2>Co se přenese</h2></div><div class="card-body">
        <ul class="steps plain">
          <li>Uživatelé včetně hesel (fungují dál), správci, zablokované účty a skupiny.</li>
          <li>Osobní i sdílené adresáře, kontakty, štítky s barvami a sdílení s lidmi a skupinami.</li>
          <li>Zařízení a skupiny zařízení.</li>
          <li>Platná přihlášení aplikací RustDesk – zůstanou přihlášené.</li>
          <li>Přihlášení přes GitHub / Google / OIDC i propojené účty.</li>
          <li>Záznamy o připojeních, přenosech souborů a přihlášeních.</li>
        </ul>
        <p class="hint">Data se přidají k současným. Účet se stejným jménem se spojí a dostane heslo ze starého serveru. Před převodem se uloží záloha. Převod lze bezpečně spustit znovu, nic se nezdvojí. Podporovaná je databáze SQLite (výchozí); z MySQL nebo PostgreSQL ji převeďte nejdřív na SQLite.</p>
      </div></div>
    </div>`;
  const bind = (root) => {
    const form = root.querySelector('[data-import-form]');
    const input = form.querySelector('input[type=file]');
    const run = form.querySelector('[data-run]');
    input.onchange = () => { root.querySelector('[data-file-name]').textContent = input.files[0] ? input.files[0].name : 'Soubor nevybrán'; run.disabled = !input.files[0]; };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const f = input.files[0];
      if (!f) return;
      run.disabled = true;
      run.textContent = 'Převádím…';
      const out = root.querySelector('[data-result]');
      try {
        const r = await fetch('/admin-api/importLejianwen', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + getToken() }, body: f });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Převod se nepovedl.');
        const rows = [['Nové účty', j.users], ['Spojené účty', j.merged], ['Skupiny', j.groups + j.deviceGroups], ['Adresáře', j.books], ['Kontakty', j.contacts], ['Štítky', j.tags], ['Zařízení', j.devices], ['Přihlášené aplikace', j.tokens], ['Poskytovatelé přihlášení', j.providers], ['Záznamy', j.logs]];
        out.innerHTML = `<div class="import-done"><strong>Hotovo, data jsou převedená.</strong><div class="kv" style="grid-template-columns:200px minmax(0,1fr)">${rows.map(([k, v]) => `<div class="k">${k}</div><div class="v">${Number(v) || 0}</div>`).join('')}</div></div>`;
        toast('Převod dokončen');
        me = { ...me, ...(await call('me')) };
      } catch (ex) {
        out.innerHTML = `<p class="form-error">${esc(ex.message)}</p>`;
      } finally {
        run.disabled = false;
        run.textContent = 'Převést';
      }
    };
  };
  return { html, bind };
}

// The text RustDesk can paste in Settings → Network ("Import server config"): base64url of
// {"host","relay","api","key"} written backwards, the same format the RustDesk app exports.
function serverConfigString(host, relay, api, key) {
  const bytes = new TextEncoder().encode(JSON.stringify({ host: host || '', relay: relay || '', api: api || '', key: key || '' }));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').split('').reverse().join('');
}

// "Server a připojení" with tabs: connection details, backup & restore, import from the old server.
async function viewSettings() {
  const tabs = [['connection', 'Údaje pro připojení'], ['backup', 'Záloha a obnova'], ['import', 'Převod ze starého serveru']];
  const tab = me.isAdmin && tabs.some(([k]) => k === hashParam('tab')) ? hashParam('tab') : 'connection';
  const v = tab === 'backup' ? await viewBackup() : tab === 'import' ? await viewImport() : await viewServer();
  if (!me.isAdmin) return v;
  const bar = `<div class="tabs settings-tabs">${tabs.map(([k, t]) => `<a class="tab ${k === tab ? 'on' : ''}" href="#/server${k === 'connection' ? '' : '?tab=' + k}">${t}</a>`).join('')}</div>`;
  // the tabs go right under the page heading
  const html = v.html.includes('<!--tabs-->') ? v.html.replace('<!--tabs-->', bar) : bar + v.html;
  return { ...v, html };
}

// Downloads a backup: the current data (no name) or a stored backup file.
async function downloadBackup(name) {
  let blob;
  let fname = name || `rustdesk-zaloha-${new Date().toISOString().slice(0, 10)}.json`;
  if (store.mode === 'demo') {
    blob = new Blob([await call('backupDownload')], { type: 'application/json' });
  } else {
    const r = await fetch('/admin-api/backupDownload', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() }, body: JSON.stringify({ args: name ? [name] : [] }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Stažení se nepovedlo.');
    const cd = r.headers.get('Content-Disposition') || '';
    const m = /filename="([^"]+)"/.exec(cd);
    if (m) fname = m[1];
    blob = await r.blob();
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// After a restore the signed-in account may no longer exist: reload who we are.
async function afterRestore() {
  toast('Data obnovena');
  try { me = await store.call('me'); render(); } catch { me = null; goLogin(); }
}

async function viewBackup() {
  if (!me.isAdmin) return { html: '<div class="card empty">Tuto stránku vidí jen správce.</div>' };
  const info = await call('backupList');
  const demo = store.mode === 'demo';
  const KIND = { auto: 'automatická (denní)', manual: 'ruční', before: 'před převodem / obnovou' };
  const html = `<div class="page-head"><div><h1>Záloha a obnova</h1><p>Všechna data administrace v jednom souboru: uživatelé, adresáře, zařízení, záznamy a nastavení.</p></div></div><!--tabs-->
    <div class="grid-2">
      <div class="card"><div class="card-head"><h2>Zálohovat</h2></div><div class="card-body">
        <p style="margin-top:0">Stáhněte si zálohu do počítače. Soubor obsahuje i otisky hesel a klíče pro ověřovací kódy – uložte ho bezpečně.</p>
        <div class="toolbar"><button class="btn primary" data-dl>${icon('download')} Stáhnout zálohu</button>${demo ? '' : `<button class="btn" data-now>${icon('save')} Uložit zálohu na server</button>`}</div>
        <p class="hint">${t('Klíče RustDesk Serveru (složka {0}) v záloze nejsou – zálohujte je zvlášť.', '<code>rustdesk-data</code>')}</p>
      </div></div>
      <div class="card"><div class="card-head"><h2>Obnovit ze souboru</h2></div><div class="card-body">
        <p style="margin-top:0">Nahrajte dříve staženou zálohu. Současná data se nahradí; server si je předtím uloží stranou.</p>
        <form class="import-form" data-restore-form style="margin-top:0">
          <label class="btn">${icon('upload')} Vybrat soubor zálohy<input type="file" name="file" accept=".json,application/json" hidden></label>
          <span class="muted" data-file-name>Soubor nevybrán</span>
          <button class="btn danger" data-run disabled>${icon('restore')} Obnovit</button>
        </form>
      </div></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>Zálohy na serveru</h2></div>
      ${demo ? '<div class="empty">V ukázce se zálohy na server neukládají.</div>' : info.list.length ? `<div class="table-wrap"><table><thead><tr><th>Soubor</th><th>Druh</th><th>Kdy</th><th>Velikost</th><th></th></tr></thead><tbody>
        ${info.list.map((b) => `<tr><td class="mono">${esc(b.name)}</td><td>${KIND[b.kind] || ''}</td><td>${dateTime(b.at)}</td><td>${size(b.size)}</td><td class="actions">
          <button class="btn icon small" data-get="${esc(b.name)}" title="Stáhnout">${icon('download')}</button>
          <button class="btn icon small" data-back="${esc(b.name)}" title="Obnovit z této zálohy">${icon('restore')}</button>
          <button class="btn icon small danger" data-del="${esc(b.name)}" title="Smazat">${icon('trash')}</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Zatím žádné zálohy.</div>'}
      ${demo ? '' : `<div class="card-body hint" style="padding-top:10px">${t('Automatická záloha se dělá jednou denně, server si nechává posledních {0} dní. Složka na serveru: {1}', info.keepDays, '<code>' + esc(info.dir) + '</code>')}</div>`}
    </div>`;
  const bind = (root) => {
    root.querySelector('[data-dl]').onclick = () => downloadBackup().catch((e) => toast(e.message, true));
    const now = root.querySelector('[data-now]');
    if (now) now.onclick = async () => { const r = await call('backupNow'); toast('Záloha uložena: ' + r.name); render(); };
    root.querySelectorAll('[data-get]').forEach((b) => b.onclick = () => downloadBackup(b.dataset.get).catch((e) => toast(e.message, true)));
    root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirmBox('Smazat zálohu', `Smazat zálohu ${b.dataset.del}?`, () => call('backupDelete', b.dataset.del)));
    root.querySelectorAll('[data-back]').forEach((b) => b.onclick = () => modal({
      title: 'Obnovit ze zálohy', danger: true, submit: 'Obnovit',
      body: `<p style="margin-top:0">${t('Všechna současná data se nahradí zálohou {0}. Současný stav se předtím uloží stranou.', '<strong>' + esc(b.dataset.back) + '</strong>')}</p>`,
      onSubmit: async () => { await call('backupRestore', b.dataset.back); await afterRestore(); },
    }));
    const form = root.querySelector('[data-restore-form]');
    const input = form.querySelector('input[type=file]');
    const run = form.querySelector('[data-run]');
    input.onchange = () => { root.querySelector('[data-file-name]').textContent = input.files[0] ? input.files[0].name : 'Soubor nevybrán'; run.disabled = !input.files[0]; };
    form.onsubmit = (e) => {
      e.preventDefault();
      const f = input.files[0];
      if (!f) return;
      modal({
        title: 'Obnovit ze zálohy', danger: true, submit: 'Obnovit',
        body: `<p style="margin-top:0">${t('Všechna současná data se nahradí zálohou {0}. Současný stav se předtím uloží stranou.', '<strong>' + esc(f.name) + '</strong>')}</p>`,
        onSubmit: async () => {
          if (demo) await call('restoreUpload', await f.text());
          else {
            const r = await fetch('/admin-api/restoreUpload', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() }, body: f });
            if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Obnova se nepovedla.');
          }
          await afterRestore();
        },
      });
    };
  };
  return { html, bind };
}

async function viewServer() {
  const s = await call('getSettings');
  const api = s.apiServer || (store.mode === 'server' ? location.origin : '');
  const row = (k, v) => `<div class="k">${k}</div><div class="v mono">${v ? esc(v) : '<span class="muted">nevyplněno</span>'}</div><div>${v ? `<button class="btn icon small" data-copy="${esc(v)}" title="Kopírovat">${icon('copy')}</button>` : ''}</div>`;
  const html = `<div class="page-head"><div><h1>Server a připojení</h1><p>Údaje, které zadáte do aplikace RustDesk na každém počítači.</p></div>
    ${me.isAdmin ? '<button class="btn primary" data-edit>' + icon('edit') + ' Upravit nastavení</button>' : ''}</div><!--tabs-->
    <div class="grid-2">
      <div class="card"><div class="card-head"><h2>Údaje pro aplikaci</h2></div><div class="card-body"><div class="kv">
        ${row('ID server', s.idServer)}${row('Relay server', s.relayServer)}${row('API server', api)}${row('Klíč', s.key)}
      </div>
      ${s.idServer ? `<div class="config-string"><div class="k">Konfigurační řetězec</div><div class="toolbar"><input class="input mono" readonly value="${esc(serverConfigString(s.idServer, s.relayServer, api, s.key))}" data-config><button class="btn" data-copy="${esc(serverConfigString(s.idServer, s.relayServer, api, s.key))}">${icon('copy')} Kopírovat</button></div>
        <div class="hint">Všechny čtyři údaje najednou. V aplikaci RustDesk otevřete Nastavení → Síť → ID/Relay server a použijte tlačítko pro vložení ze schránky (Import). Totéž umí i mobilní aplikace.</div></div>` : ''}
      </div></div>
      <div class="card"><div class="card-head"><h2>Jak nastavit aplikaci RustDesk</h2></div><div class="card-body"><ol class="steps">
        <li>${t('V aplikaci otevřete {0} a odemkněte nastavení sítě.', '<strong>' + t('Nastavení → Síť') + '</strong>')}</li>
        <li>${t('Do polí {0}, {1}, {2} a {3} vložte údaje vlevo.', '<strong>ID server</strong>', '<strong>Relay server</strong>', '<strong>API server</strong>', '<strong>' + t('Klíč') + '</strong>')}</li>
        <li>Uložte a v aplikaci se přihlaste (vpravo nahoře, ikona účtu) jménem a heslem z této administrace${pub.providers.length ? ' nebo přes ' + pub.providers.map((p) => esc(p.label)).join(', ') : ''}.</li>
        <li>${t('Na kartě {0} uvidíte svůj osobní adresář („Můj adresář“) i adresáře sdílené s vámi. Změny z aplikace se ukládají sem.', '<strong>' + t('Adresář') + '</strong>')}</li>
      </ol></div></div>
    </div>
    ${me.isAdmin ? `<div class="card" style="margin-top:16px"><div class="card-head"><h2>Volby serveru</h2></div><div class="card-body"><div class="kv" style="grid-template-columns:220px minmax(0,1fr)">
      <div class="k">Webový klient</div><div class="v">${s.webClient !== false ? '<span class="pill">zapnutý</span>' : '<span class="pill grey">vypnutý</span>'}</div>
      <div class="k">Registrace nových účtů</div><div class="v">${s.allowRegister ? '<span class="pill">povolená</span>' : '<span class="pill grey">jen správce zakládá účty</span>'}</div>
    </div></div></div>` : ''}
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>Co kde běží</h2></div><div class="card-body">
      <p style="margin-top:0">${t('{0} zajišťuje oficiální otevřený RustDesk Server (programy hbbs a hbbr) – zprostředkuje spojení mezi počítači. Klíč najdete v jeho souboru {1}.', '<strong>' + t('ID a Relay server') + '</strong>', '<code>id_ed25519.pub</code>')}</p>
      <p>${t('{0} je tato administrace spuštěná přes přiložený server: uchovává účty, adresáře, zařízení a záznamy.', '<strong>API server</strong>')}</p>
      <p style="margin-bottom:0">${t('{0} běží na adrese {1}. Do RustDesk Serveru se připojuje přes tuto administraci (porty 21118 a 21119 stačí mít otevřené jen uvnitř serveru). Kvůli obrazu potřebuje zabezpečené připojení HTTPS (nebo localhost). Postup je v souboru README.', '<strong>' + t('Webový klient') + '</strong>', '<code>' + esc((api || location.origin) + '/webclient/') + '</code>')}</p>
    </div></div>`;
  const bind = (root) => {
    const ed = root.querySelector('[data-edit]');
    if (ed) ed.onclick = () => modal({
      title: 'Nastavení serveru',
      body: `<label class="field"><span>ID server</span><input class="input" name="idServer" value="${esc(s.idServer)}" placeholder="rustdesk.mojedomena.cz"></label>
        <label class="field"><span>Relay server</span><input class="input" name="relayServer" value="${esc(s.relayServer)}" placeholder="rustdesk.mojedomena.cz"></label>
        <label class="field"><span>API server</span><input class="input" name="apiServer" value="${esc(s.apiServer)}" placeholder="https://rustdesk.mojedomena.cz"><div class="hint">Adresa, na které běží tato administrace. Použije se i pro přihlášení přes účty.</div></label>
        <label class="field"><span>Klíč (veřejný)</span><input class="input mono" name="key" value="${esc(s.key)}"><div class="hint">Obsah souboru id_ed25519.pub z RustDesk Serveru. Potřebuje ho i webový klient.</div></label>
        <label class="check"><input type="checkbox" name="webClient" ${s.webClient !== false ? 'checked' : ''}> Zapnout webového klienta (připojení v prohlížeči)</label>
        <label class="check"><input type="checkbox" name="allowRegister" ${s.allowRegister ? 'checked' : ''}> Povolit registraci nových účtů na přihlašovací stránce</label>`,
      onSubmit: async (fd) => {
        await call('saveSettings', { idServer: fd.get('idServer'), relayServer: fd.get('relayServer'), apiServer: fd.get('apiServer'), key: fd.get('key'), webClient: fd.get('webClient') === 'on', allowRegister: fd.get('allowRegister') === 'on' });
        pub.webClient = fd.get('webClient') === 'on';
        pub.allowRegister = fd.get('allowRegister') === 'on';
        toast('Uloženo');
      },
    });
  };
  return { html, bind };
}

// ---------- account ----------
async function viewAccount() {
  const [sessions, info] = await Promise.all([call('listSessions'), call('me')]);
  me = { ...me, ...info };
  const mine = sessions.filter((s) => s.userId === me.id);
  const others = me.isAdmin ? sessions.filter((s) => s.userId !== me.id) : [];
  const currentId = (getToken() || '').slice(0, 12);
  const sessRows = (list, showUser) => list.map((s) => `<tr><td class="name-cell"><strong style="font-weight:500">${esc(CLIENTS[s.client] || s.client)}${s.id === currentId ? ' <span class="pill">toto okno</span>' : ''}</strong><small>${esc([s.deviceId, s.platform].filter(Boolean).join(' · ').slice(0, 90))}</small></td>
    ${showUser ? `<td>${esc(s.user)}</td>` : ''}<td class="hide-sm mono">${esc(s.ip || '—')}</td><td class="muted">${ago(s.lastUsed)}</td>
    <td class="actions">${s.id === currentId ? '' : `<button class="btn small danger" data-revoke="${esc(s.id)}">Odhlásit</button>`}</td></tr>`).join('');
  const linked = new Map((me.oauth || []).map((o) => [o.provider, o]));
  const html = `<div class="page-head"><div><h1>Můj účet</h1><p>${esc(me.name)} · ${esc(me.username)}${me.groupName ? ' · skupina ' + esc(me.groupName) : ''}</p></div></div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h2>${me.hasPassword ? 'Změna hesla' : 'Nastavit heslo'}</h2></div><form class="card-body" novalidate data-pw>
        <p class="form-error" hidden></p>
        ${me.hasPassword ? '<label class="field"><span>Současné heslo</span><input class="input" type="password" name="old" autocomplete="current-password"></label>' : '<p class="muted" style="margin-top:0">Přihlašujete se přes poskytovatele. Heslo si můžete nastavit pro přihlášení v aplikaci RustDesk.</p>'}
        <label class="field"><span>Nové heslo</span><input class="input" type="password" name="new" autocomplete="new-password"></label>
        <label class="field"><span>Nové heslo znovu</span><input class="input" type="password" name="new2" autocomplete="new-password"></label>
        <button class="btn primary">${me.hasPassword ? 'Změnit heslo' : 'Nastavit heslo'}</button></form></div>
      <div class="card"><div class="card-head"><h2>Propojené účty</h2></div><div class="card-body">
        ${pub.providers.length ? `<div class="share-list">${pub.providers.map((p) => `<div class="share-row"><span>${providerMark(p.kind)}${esc(p.label)}${linked.has(p.name) ? `<br><small class="muted">${esc(linked.get(p.name).name)}</small>` : ''}</span>
          ${linked.has(p.name) ? `<button class="btn small danger" data-unbind="${esc(p.name)}">Odpojit</button>` : `<button class="btn small" data-bind="${esc(p.name)}">Propojit</button>`}</div>`).join('')}</div>
          <p class="hint">Po propojení se můžete přihlásit tlačítkem „Přihlásit přes …“ tady i v aplikaci RustDesk.</p>` : '<p class="muted" style="margin:0">Správce zatím nenastavil přihlášení přes Google, GitHub ani jiné účty.</p>'}
      </div></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>${icon('shield')} Dvoufázové ověření (OTP)</h2>${me.otp ? '<span class="pill">zapnuto</span>' : '<span class="pill grey">vypnuto</span>'}</div><div class="card-body otp-card">
      <p style="margin-top:0">${me.otp
        ? 'Při přihlášení heslem (administrace, webový klient i aplikace RustDesk) se kromě hesla zadává i 6místný kód z aplikace v telefonu.'
        : 'Ke heslu přidá 6místný kód z aplikace v telefonu (Google Authenticator, Microsoft Authenticator, Aegis, 2FAS…). Kdo zná jen heslo, nepřihlásí se. Platí pro administraci, webového klienta i aplikaci RustDesk.'}</p>
      ${me.otp ? '<button class="btn danger" data-otp-off>Vypnout ověřovací kódy</button>' : `<button class="btn primary" data-otp-on>${icon('shield')} Zapnout ověřovací kódy</button>`}
    </div></div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>Kde jsem přihlášen</h2>${mine.length > 1 ? '<button class="btn small danger" data-revoke-others>Odhlásit všude jinde</button>' : ''}</div>
      ${mine.length ? `<div class="table-wrap"><table><thead><tr><th>Odkud</th><th class="hide-sm">IP adresa</th><th>Naposledy</th><th></th></tr></thead><tbody>${sessRows(mine, false)}</tbody></table></div>` : '<div class="empty">Žádná přihlášení.</div>'}</div>
    ${others.length ? `<div class="card" style="margin-top:16px"><div class="card-head"><h2>Přihlášení ostatních uživatelů</h2></div>
      <div class="table-wrap"><table><thead><tr><th>Odkud</th><th>Uživatel</th><th class="hide-sm">IP adresa</th><th>Naposledy</th><th></th></tr></thead><tbody>${sessRows(paged('sess', others).rows, true)}</tbody></table></div>${paged('sess', others).bar}</div>` : ''}`;
  const bind = (root) => {
    const f = root.querySelector('[data-pw]');
    f.onsubmit = once(f, async () => {
      const fd = new FormData(f);
      const err = f.querySelector('.form-error');
      err.hidden = true;
      try {
        if (fd.get('new') !== fd.get('new2')) throw new Error('Nová hesla se neshodují.');
        await call('changePassword', fd.get('old') || '', fd.get('new'));
        f.reset();
        toast(me.hasPassword ? 'Heslo změněno' : 'Heslo nastaveno');
        render();
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      }
    });
    root.querySelectorAll('[data-revoke]').forEach((b) => b.onclick = async () => { await call('revokeSession', b.dataset.revoke); toast('Odhlášeno'); render(); });
    const ro = root.querySelector('[data-revoke-others]');
    if (ro) ro.onclick = async () => {
      for (const s of mine) if (s.id !== currentId) await call('revokeSession', s.id);
      toast('Odhlášeno všude jinde');
      render();
    };
    root.querySelectorAll('[data-bind]').forEach((b) => b.onclick = async () => { try { const r = await call('oauthBindUrl', b.dataset.bind); location.href = r.url; } catch (e) { toast(e.message, true); } });
    root.querySelectorAll('[data-unbind]').forEach((b) => b.onclick = () => confirmBox('Odpojit účet', 'Přestanete se moci přihlašovat přes tohoto poskytovatele.', async () => { await call('unbindOauth', b.dataset.unbind); }, 'Odpojit'));
    const on = root.querySelector('[data-otp-on]');
    if (on) on.onclick = otpSetupDialog;
    const off = root.querySelector('[data-otp-off]');
    if (off) off.onclick = () => modal({
      title: 'Vypnout ověřovací kódy', submit: 'Vypnout', danger: true,
      body: '<p style="margin-top:0">Pro potvrzení zadejte aktuální kód z aplikace v telefonu.</p><label class="field"><span>Ověřovací kód</span><input class="input mono otp-input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456"></label>',
      onSubmit: async (fd) => { await call('otpDisable', fd.get('code')); toast('Ověřovací kódy vypnuty'); },
    });
  };
  return { html, bind };
}

// Shows the QR code for the authenticator app and switches codes on after the first good code.
async function otpSetupDialog() {
  const s = await call('otpSetup');
  const form = modal({
    title: 'Zapnout ověřovací kódy', submit: 'Zapnout',
    body: `<ol class="steps">
        <li>V telefonu otevřete aplikaci pro ověřovací kódy (Google Authenticator, Microsoft Authenticator, Aegis, 2FAS…) a přidejte nový účet.</li>
        <li>Naskenujte QR kód, nebo opište klíč ručně.</li>
        <li>Opište 6místný kód, který aplikace ukáže.</li></ol>
      <div class="otp-qr" data-qr></div>
      <div class="otp-secret"><span class="muted">Klíč:</span> <code class="no-i18n">${esc(s.secret.replace(/(.{4})/g, '$1 ').trim())}</code> <button type="button" class="btn icon small" data-copy-secret title="Kopírovat">${icon('copy')}</button></div>
      <label class="field"><span>Kód z aplikace</span><input class="input mono otp-input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456"></label>`,
    onSubmit: async (fd) => { await call('otpEnable', fd.get('code')); toast('Ověřovací kódy zapnuty'); },
  });
  form.querySelector('[data-copy-secret]').onclick = () => copy(s.secret);
  form.querySelector('input[name=code]').focus();
  try {
    const { qrSvg } = await import('./qr.js');
    form.querySelector('[data-qr]').innerHTML = qrSvg(s.uri);
  } catch { /* the key can still be typed in */ }
}

start();
