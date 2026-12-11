// Web client page: pick a contact (or type an ID) and control the remote computer in the browser.
import { createStore } from '../store.js';
import { Session, decoderSupport, MOUSE, ControlKey } from './session.js';
import { startI18n, langSelect, bindLangSelect, locale, t as T } from '../i18n.js';
import { applyTheme, themeButton, bindThemeButton } from '../theme.js';

const $app = document.getElementById('app');
const $modal = document.getElementById('modal-root');
const $toasts = document.getElementById('toasts');

let store;
let me = null;
let cfg = null; // { idServer, key, books }
let support = null;
let session = null;
const ui = { search: '', book: '' };
const prefs = JSON.parse(localStorage.getItem('rdwc.prefs') || '{}');
const savePrefs = () => localStorage.setItem('rdwc.prefs', JSON.stringify(prefs));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICONS = {
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  clip: '<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2"/>',
  chat: '<path d="M4 5h16v11H8l-4 4z"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11.5v-7a1.5 1.5 0 0 1 3 0V12M14 6.5a1.5 1.5 0 0 1 3 0V13M17 9a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.6-2.8L3.5 15a1.5 1.5 0 0 1 2.4-1.8L8 15.5"/>',
  block: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4M3 21L21 3"/>',
  power: '<path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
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

// One submission at a time (a double click must not send the code or password twice).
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

function modal({ title, body, submit = 'OK', cancel = 'Zrušit', onSubmit, onCancel, extra }) {
  $modal.innerHTML = `<div class="modal-back"><form class="modal" novalidate>
    <header><h3>${esc(title)}</h3><button type="button" class="close" aria-label="Zavřít">×</button></header>
    <div class="body"><p class="form-error" hidden></p>${body}</div>
    <footer>${cancel ? `<button type="button" class="btn" data-cancel>${esc(cancel)}</button>` : ''}${extra ? `<button type="button" class="btn" data-extra>${extra.icon ? icon(extra.icon) : ''}${esc(extra.label)}</button>` : ''}${submit ? `<button class="btn primary">${esc(submit)}</button>` : ''}</footer></form></div>`;
  const form = $modal.querySelector('form');
  const close = (cancelled) => { $modal.innerHTML = ''; if (cancelled && onCancel) onCancel(); };
  $modal.querySelector('.close').onclick = () => close(true);
  const c = $modal.querySelector('[data-cancel]');
  if (c) c.onclick = () => close(true);
  const x = $modal.querySelector('[data-extra]');
  if (x) x.onclick = () => { $modal.innerHTML = ''; extra.onClick(new FormData(form)); };
  form.onsubmit = once(form, async () => {
    try { const keep = await onSubmit(new FormData(form), form); if (keep !== 'keep') close(false); } catch (ex) { const er = form.querySelector('.form-error'); er.textContent = ex.message; er.hidden = false; }
  });
  form.addEventListener('keydown', (e) => e.stopPropagation());
  const first = form.querySelector('input:not([type=checkbox]), textarea');
  if (first) setTimeout(() => first.focus(), 0);
  return form;
}

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, q] = h.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || 'home', arg: parts[1] || '', q: new URLSearchParams(q || '') };
}

window.addEventListener('hashchange', () => render());
const wsBase = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;

async function start() {
  applyTheme();
  startI18n();
  store = await createStore();
  try { me = await store.call('me'); } catch { me = null; }
  support = await decoderSupport();
  render();
}

async function render() {
  const r = route();
  if (r.name !== 'connect' && r.name !== 'share' && session) { session.end('Odpojeno.'); session = null; }
  if (r.name === 'share') return renderShare(r.arg);
  if (!me) return renderLogin();
  if (!cfg) {
    try { cfg = await store.call('webClientConfig'); } catch (e) { return renderMessage('Webový klient není dostupný', e.message); }
  }
  if (r.name === 'connect' && r.arg) return renderConnect(r.arg, r.q.get('book'));
  return renderHome();
}

function topbar(extra = '') {
  return `<header class="wc-top"><a class="brand" href="#/">${logo}<span>Vzdálená plocha</span><span class="wc-sub">Webový klient</span></a>${extra}
    <nav class="wc-nav">${me ? `<span class="wc-who">${esc(me.name)}</span>` : ''}${langSelect('wc-lang')}${themeButton('wc-theme')}<a href="/" class="btn small ghost">Administrace</a>${me ? '<button class="btn small ghost" data-logout>Odhlásit</button>' : ''}</nav></header>`;
}
function bindTop() {
  bindLangSelect($app);
  bindThemeButton($app);
  const lo = $app.querySelector('[data-logout]');
  if (lo) lo.onclick = async () => { await store.call('logout').catch(() => {}); me = null; cfg = null; render(); };
}

function renderMessage(title, text) {
  $app.innerHTML = `${topbar()}<main class="wc-main"><div class="card empty" style="max-width:520px;margin:40px auto"><h2 style="margin-top:0;color:var(--text)">${esc(title)}</h2><p>${esc(text)}</p><a class="btn" href="/">Do administrace</a></div></main>`;
  bindTop();
}

function insecureNote() {
  if (window.isSecureContext && support && Object.values(support).some(Boolean)) return '';
  const why = !window.isSecureContext
    ? T('Stránka je otevřená přes nezabezpečené {0}. Prohlížeče dovolí přehrávat obraz vzdálené plochy jen přes {1} (nebo na localhost). Dejte server za HTTPS, postup je v README.', '<strong>http://</strong>', '<strong>https://</strong>')
    : 'Tento prohlížeč neumí dekódovat video (WebCodecs). Použijte aktuální Chrome, Edge, Firefox nebo Safari.';
  return `<div class="banner"><span>${why}</span></div>`;
}

// ---------- login ----------
function renderLogin() {
  $app.innerHTML = `${topbar()}<div class="login-wrap wc-login"><main class="login-main"><form class="card login" novalidate>
    <div class="brand">${logo}<span>Webový klient</span></div><h1>Přihlášení</h1><p>Přihlaste se stejným účtem jako do administrace. Uvidíte své adresáře a připojíte se jedním kliknutím.</p>
    <p class="form-error" hidden></p>
    <label class="field"><span>Uživatelské jméno</span><input class="input" name="username" autocomplete="username"></label>
    <label class="field"><span>Heslo</span><input class="input" name="password" type="password" autocomplete="current-password"></label>
    <label class="field" data-otp hidden><span>Ověřovací kód z aplikace v telefonu</span><input class="input mono otp-input" name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456"></label>
    <button class="btn primary">Přihlásit se</button>
    ${store.mode === 'demo' ? '<div class="demo-note">' + T('Ukázka: {0}. Skutečné připojení funguje až na serveru.', '<strong>admin</strong> / <strong>admin</strong>') + '</div>' : ''}
  </form></main></div>`;
  bindTop();
  const form = $app.querySelector('form');
  form.querySelector('input').focus();
  form.onsubmit = once(form, async () => {
    const fd = new FormData(form);
    try { me = await store.call('login', fd.get('username'), fd.get('password'), 'webclient', fd.get('otp') || ''); render(); } catch (ex) {
      const er = form.querySelector('.form-error'); er.textContent = ex.message; er.hidden = false;
      if (ex.needOtp) { const box = form.querySelector('[data-otp]'); box.hidden = false; const i = box.querySelector('input'); i.value = ''; i.focus(); }
    }
  });
}

// ---------- home: address books ----------
function renderHome() {
  const books = cfg.books;
  const q = ui.search.toLowerCase();
  const all = [];
  for (const b of books) for (const c of b.contacts) all.push({ ...c, book: b });
  const list = all.filter((c) => (!ui.book || c.book.id === ui.book) && (!q || [c.id, c.alias, c.hostname, c.username, c.note].some((v) => String(v || '').toLowerCase().includes(q))));
  const seen = new Set();
  const uniq = ui.book ? list : list.filter((c) => (seen.has(c.id) ? false : seen.add(c.id)));
  uniq.sort((a, b) => (b.online - a.online) || String(a.alias || a.hostname || a.id).localeCompare(String(b.alias || b.hostname || b.id), 'cs'));
  $app.innerHTML = `${topbar()}<main class="wc-main">
    ${insecureNote()}
    ${store.mode === 'demo' ? '<div class="banner"><span><strong>Ukázkový režim.</strong> Webový klient se ke skutečným počítačům připojí, až administraci spustíte přes přiložený server s RustDesk Serverem.</span></div>' : ''}
    <div class="wc-grid">
      <form class="card wc-connect" data-connect>
        <h2>Připojit k počítači</h2>
        <p class="muted">RustDesk ID najdete v aplikaci RustDesk na druhém počítači.</p>
        <label class="field"><span>RustDesk ID</span><input class="input mono wc-id" name="id" placeholder="123 456 789" inputmode="numeric" autocomplete="off" required></label>
        <label class="field"><span>Heslo</span><input class="input" name="password" type="password" autocomplete="off" placeholder="heslo z aplikace RustDesk na druhém počítači"></label>
        <div class="wc-go-row">
          <button class="btn primary wc-go">${icon('key')} Připojit s heslem</button>
          <button type="button" class="btn wc-go" data-ask title="Na druhém počítači se objeví dotaz a jeho uživatel připojení přijme">${icon('hand')} Požádat o přijetí</button>
        </div>
        <details class="wc-opts"><summary>Možnosti připojení</summary>
          <label class="field"><span>Kvalita obrazu</span><select class="input" name="quality">${[['balanced', 'Vyvážená'], ['best', 'Nejlepší obraz'], ['low', 'Úsporná (pomalé připojení)']].map(([v, t]) => `<option value="${v}" ${prefs.quality === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="field"><span>Kodek</span><select class="input" name="codec"><option value="">Automaticky</option>${[['vp9', 'VP9', 'vp9s'], ['vp8', 'VP8', 'vp8s'], ['av1', 'AV1', 'av1s'], ['h264', 'H.264', 'h264s'], ['h265', 'H.265', 'h265s']].filter((x) => support[x[2]]).map(([v, t]) => `<option value="${v}" ${prefs.codec === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="check"><input type="checkbox" name="viewOnly" ${prefs.viewOnly ? 'checked' : ''}> Jen sledovat (neposílat myš a klávesnici)</label>
          <label class="check"><input type="checkbox" name="muted" ${prefs.muted ? 'checked' : ''}> Bez zvuku</label>
        </details>
      </form>
      <div class="card">
        <div class="card-head"><h2>Moje kontakty</h2><div class="toolbar wc-filter"><select class="input narrow" data-book><option value="">Všechny adresáře</option>${books.map((b) => `<option value="${esc(b.id)}" ${ui.book === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select><input class="input" type="search" placeholder="Hledat…" value="${esc(ui.search)}" data-search></div></div>
        ${uniq.length ? `<div class="wc-list">${uniq.map((c) => `<button class="wc-item" data-go="${esc(c.id)}" data-book="${esc(c.book.id)}">
            <span class="wc-os">${esc((c.platform || '?').slice(0, 3))}</span>
            <span class="wc-item-main"><strong><span class="dot ${c.online ? 'on' : ''}"></span>${esc(c.alias || c.hostname || c.id)}${c.hash || c.password ? `<span class="key-mark" title="Heslo uložené">${icon('key')}</span>` : ''}</strong><small><span class="mono">${esc(c.id)}</span>${c.hostname && c.alias ? ' · ' + esc(c.hostname) : ''}${!ui.book ? ' · ' + esc(c.book.name) : ''}</small></span>
            <span class="btn small primary-soft">${icon('play')}<span class="hide-sm">Připojit</span></span></button>`).join('')}</div>`
          : `<div class="empty">${all.length ? 'Nic neodpovídá hledání.' : 'Ve vašich adresářích zatím nejsou žádné kontakty. Přidáte je v administraci.'}</div>`}
      </div>
    </div></main>`;
  bindTop();
  const f = $app.querySelector('[data-connect]');
  const go = (ask) => {
    const fd = new FormData(f);
    const id = String(fd.get('id')).replace(/\s+/g, '');
    if (!id) { f.querySelector('[name=id]').focus(); return; }
    prefs.quality = fd.get('quality'); prefs.codec = fd.get('codec'); prefs.viewOnly = fd.get('viewOnly') === 'on'; prefs.muted = fd.get('muted') === 'on';
    savePrefs();
    ui.typedPassword = ask ? '' : fd.get('password') || '';
    ui.askMode = ask;
    location.hash = '#/connect/' + encodeURIComponent(id);
  };
  f.onsubmit = (e) => { e.preventDefault(); go(false); };
  f.querySelector('[data-ask]').onclick = () => go(true);
  $app.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { location.hash = `#/connect/${encodeURIComponent(b.dataset.go)}?book=${encodeURIComponent(b.dataset.book)}`; });
  const s = $app.querySelector('[data-search]');
  s.oninput = () => { ui.search = s.value; clearTimeout(s._t); s._t = setTimeout(() => { renderHome(); const n = $app.querySelector('[data-search]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 150); };
  $app.querySelector('[data-book]').onchange = (e) => { ui.book = e.target.value; renderHome(); };
}

// ---------- share link ----------
async function renderShare(token) {
  let info;
  try { info = await store.call('sharedPeer', token); } catch (e) { return renderMessage('Odkaz nefunguje', e.message); }
  const p = info.peer;
  startSession({ id: p.id, key: info.key, hash: p.hash, password: p.password, title: p.alias || p.hostname || p.id, viewOnly: p.viewOnly, shared: true, expiresAt: info.expiresAt });
}

// ---------- session ----------
function renderConnect(id, bookId) {
  const contacts = cfg.books.flatMap((b) => b.contacts.map((c) => ({ ...c, bookId: b.id, writable: b.mine || b.personal })));
  const c = contacts.find((x) => x.id === id && (!bookId || x.bookId === bookId)) || contacts.find((x) => x.id === id) || {};
  const typed = ui.typedPassword;
  const ask = ui.askMode;
  ui.typedPassword = '';
  ui.askMode = false;
  startSession({ id, key: cfg.key, hash: typed || ask ? '' : c.hash, password: ask ? '' : typed || c.password, mode: ask ? 'ask' : '', title: c.alias || c.hostname || id, bookId: c.bookId || bookId, viewOnly: !!prefs.viewOnly });
}

function startSession(o) {
  if (session) session.end('Odpojeno.');
  const shareNote = o.shared ? `<span class="pill grey">sdílený odkaz${o.expiresAt ? ' · platí do ' + new Date(o.expiresAt).toLocaleString(locale, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}</span>` : '';
  $app.innerHTML = `<div class="wc-session">
    <header class="wc-bar">
      ${o.shared ? `<span class="brand">${logo}</span>` : `<a class="btn icon small ghost" href="#/" title="Zpět na kontakty">${icon('back')}</a>`}
      <div class="wc-title"><strong>${esc(o.title)}</strong><small class="mono">${esc(o.id)}</small></div>${shareNote}
      <span class="wc-stats" data-stats></span>
      <div class="wc-tools" data-tools hidden>
        <select class="input wc-sel" data-display title="Obrazovka" hidden></select>
        <select class="input wc-sel" data-scale title="Velikost obrazu"><option value="fit">Přizpůsobit</option><option value="1">Skutečná velikost</option></select>
        <select class="input wc-sel hide-sm" data-quality title="Kvalita obrazu"><option value="balanced">Vyvážená</option><option value="best">Nejlepší</option><option value="low">Úsporná</option></select>
        ${o.viewOnly ? '<span class="pill grey">jen sledování</span>' : `<button class="btn small ghost" data-cad title="Odeslat Ctrl+Alt+Del">Ctrl+Alt+Del</button>
        <button class="btn icon small ghost" data-keys title="Klávesy a zkratky">${icon('keyboard')}</button>
        <button class="btn icon small ghost" data-paste title="Vložit text do vzdáleného počítače">${icon('clip')}</button>`}
        <span class="wc-sep"></span>
        <button class="btn icon small ghost" data-refresh title="Obnovit obraz">${icon('refresh')}</button>
        ${o.viewOnly ? '' : `<button class="btn icon small ghost" data-lock title="Zamknout obrazovku vzdáleného počítače">${icon('lock')}</button>
        <button class="btn icon small ghost" data-block title="Zablokovat myš a klávesnici na druhé straně" aria-pressed="false">${icon('block')}</button>
        <button class="btn small ghost wc-restart" data-restart title="Restartovat vzdálený počítač">${icon('power')}<span class="wc-confirm">Restartovat?</span></button>`}
        <span class="wc-sep"></span>
        <button class="btn icon small ghost" data-chat title="Chat">${icon('chat')}</button>
        <button class="btn icon small ghost" data-sound title="Zvuk">${icon(prefs.muted ? 'mute' : 'sound')}</button>
        <button class="btn icon small ghost" data-full title="Celá obrazovka">${icon('full')}</button>
        <button class="btn icon small ghost" data-info title="Informace o počítači a schránka">${icon('info')}</button>
      </div>
      <button class="btn small danger-solid" data-end>${icon('x')}<span class="hide-sm">Odpojit</span></button>
    </header>
    <div class="wc-stage" data-stage>
      <canvas class="wc-canvas" tabindex="0" data-canvas hidden></canvas>
      <div class="wc-overlay" data-overlay><div class="wc-spinner"></div><div data-status>Připojuji…</div></div>
      <input class="wc-ime" data-ime autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Psaní na vzdálený počítač">
    </div>
    <aside class="wc-panel" data-panel hidden></aside>
  </div>`;
  const $ = (s) => $app.querySelector(s);
  const canvas = $('[data-canvas]');
  const ctx = canvas.getContext('2d');
  const stage = $('[data-stage]');
  const overlay = $('[data-overlay]');
  const statusEl = $('[data-status]');
  let scale = prefs.scale || 'fit';
  $('[data-scale]').value = scale;
  $('[data-quality]').value = prefs.quality || 'balanced';
  let disp = null;
  const chatLog = [];
  let lastClipboard = '';

  const layout = () => {
    if (!disp) return;
    const w = canvas.width || disp.width, h = canvas.height || disp.height;
    if (scale === 'fit') {
      const k = Math.min(stage.clientWidth / w, stage.clientHeight / h);
      canvas.style.width = Math.floor(w * k) + 'px';
      canvas.style.height = Math.floor(h * k) + 'px';
      stage.classList.remove('scroll');
    } else {
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      stage.classList.add('scroll');
    }
  };
  window.onresize = layout;
  document.onfullscreenchange = () => setTimeout(layout, 50);

  const showOverlay = (text, kind) => {
    overlay.hidden = false;
    overlay.className = 'wc-overlay' + (kind ? ' ' + kind : '');
    statusEl.innerHTML = text;
  };

  const s = new Session({ ...o, wsBase: wsBase(), myName: me ? me.name : 'Webový klient', support, quality: prefs.quality, codec: prefs.codec, muted: !!prefs.muted }, {
    status: (t, kind) => { if (kind === 'ok') { showOverlay(esc(t)); return; } showOverlay(esc(t)); },
    needPassword: (err) => new Promise((resolve) => {
      modal({
        title: 'Heslo vzdáleného počítače',
        body: `${err ? `<p class="form-error">${esc(err)}</p>` : `<p class="muted" style="margin-top:0">${T('Zadejte heslo, které je nastavené v aplikaci RustDesk na počítači {0}.', '<strong>' + esc(o.title) + '</strong>')}</p>`}
          <label class="field"><span>Heslo</span><input class="input" name="password" type="password" autocomplete="off"></label>
          ${o.bookId && !o.shared ? '<label class="check"><input type="checkbox" name="remember" checked> Zapamatovat v adresáři (příště se nebudu ptát)</label>' : ''}
          <div class="hint">Nebo požádejte o přijetí: na druhém počítači se objeví dotaz a jeho uživatel připojení potvrdí.</div>`,
        submit: 'Připojit s heslem', cancel: 'Zrušit',
        extra: { label: 'Požádat o přijetí', icon: 'hand', onClick: () => resolve({ ask: true }) },
        onSubmit: (fd) => {
          if (!fd.get('password')) throw new Error('Zadejte heslo, nebo zvolte „Požádat o přijetí“.');
          resolve({ password: fd.get('password'), remember: fd.get('remember') === 'on' });
        },
        onCancel: () => resolve(null),
      });
    }),
    waitApproval: () => {
      showOverlay(`${esc('Čekám, až uživatel vzdáleného počítače připojení přijme…')}<div class="toolbar" style="justify-content:center;margin-top:14px"><button class="btn" data-use-pw>${icon('key')} Zadat heslo</button><button class="btn ghost" data-stop>Zrušit</button></div>`);
      overlay.querySelector('[data-use-pw]').onclick = () => s.askPassword();
      overlay.querySelector('[data-stop]').onclick = () => s.end('Připojení zrušeno.');
    },
    need2fa: () => new Promise((resolve) => {
      modal({ title: 'Dvoufázové ověření', body: '<label class="field"><span>Kód z ověřovací aplikace</span><input class="input mono" name="code" inputmode="numeric" autocomplete="one-time-code"></label>', submit: 'Ověřit', onSubmit: (fd) => resolve(fd.get('code')), onCancel: () => resolve(null) });
    }),
    passwordOk: (hash) => {
      if (!o.bookId || o.shared) return;
      store.call('rememberPassword', o.bookId, o.id, hash).then(() => { toast('Heslo uloženo v adresáři'); cfg = null; }).catch(() => {});
    },
    peerInfo: (pi) => {
      $('[data-tools]').hidden = false;
      const sel = $('[data-display]');
      if (pi.displays.length > 1) {
        sel.hidden = false;
        sel.innerHTML = pi.displays.map((d, i) => `<option value="${i}">Obrazovka ${i + 1} (${d.width}×${d.height})</option>`).join('');
        sel.value = String(pi.current_display || 0);
      }
      document.title = `${o.title} – Webový klient`;
    },
    display: (d) => {
      disp = d;
      const sel = $('[data-display]');
      if (!sel.hidden) sel.value = String(d.index);
      layout();
    },
    frame: (frame) => {
      if (canvas.hidden) { canvas.hidden = false; overlay.hidden = true; canvas.focus(); }
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth; canvas.height = frame.displayHeight;
        layout();
      }
      ctx.drawImage(frame, 0, 0);
      frame.close();
    },
    cursor: (url, x, y) => { if (!o.viewOnly) canvas.style.cursor = url ? `url(${url}) ${x} ${y}, default` : 'default'; },
    clipboard: (text) => {
      lastClipboard = text;
      if (navigator.clipboard && document.hasFocus()) navigator.clipboard.writeText(text).then(() => toast('Schránka ze vzdáleného počítače zkopírována')).catch(() => toast('Ve vzdáleném počítači se změnila schránka (najdete ji pod ikonou ⓘ)'));
    },
    chat: (text) => { chatLog.push({ me: false, text }); openChat(true); },
    message: (title, text, type) => toast([title, text].filter(Boolean).join(': '), /error/.test(type)),
    closed: (reason) => {
      canvas.hidden = true;
      $('[data-tools]').hidden = true;
      $('[data-end]').hidden = true; // nothing left to disconnect – the overlay offers "Připojit znovu"
      showOverlay(`<div class="wc-end"><strong>${esc(reason)}</strong><div class="toolbar" style="justify-content:center;margin-top:14px"><button class="btn primary" data-again>${icon('refresh')} Připojit znovu</button>${o.shared ? '' : '<a class="btn" href="#/">Zpět na kontakty</a>'}</div></div>`, 'ended');
      const again = overlay.querySelector('[data-again]');
      if (again) again.onclick = () => startSession({ ...o, hash: s.o.hash, password: s.o.password });
      document.title = 'Webový klient – Vzdálená plocha';
    },
  });
  session = s;
  s.start();

  // stats
  const statsTimer = setInterval(() => {
    if (s.ended) { clearInterval(statsTimer); return; }
    const el = $('[data-stats]');
    if (el && s.peer) el.textContent = `${s.stats.fps} fps · ${s.stats.kbps} kb/s${s.stats.delay ? ' · ' + s.stats.delay + ' ms' : ''}${s.codec ? ' · ' + s.codec.replace(/s$/, '').toUpperCase() : ''}${s.secured === false ? ' · nešifrováno' : ''}`;
  }, 1000);

  // toolbar
  $('[data-end]').onclick = () => { s.end('Odpojili jste se.'); };
  $('[data-scale]').onchange = (e) => { scale = e.target.value; prefs.scale = scale; savePrefs(); layout(); };
  $('[data-quality]').onchange = (e) => { prefs.quality = e.target.value; savePrefs(); s.setQuality(e.target.value); };
  $('[data-display]').onchange = (e) => s.switchDisplay(Number(e.target.value));
  $('[data-full]').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else $app.querySelector('.wc-session').requestFullscreen?.().catch(() => {}); };
  $('[data-sound]').onclick = (e) => { prefs.muted = !prefs.muted; savePrefs(); s.setMuted(prefs.muted); e.currentTarget.innerHTML = icon(prefs.muted ? 'mute' : 'sound'); };
  const cad = $('[data-cad]');
  if (cad) cad.onclick = () => { s.ctrlAltDel(); canvas.focus(); };
  const paste = $('[data-paste]');
  if (paste) paste.onclick = () => modal({
    title: 'Vložit text', body: '<label class="field"><span>Text se napíše na vzdáleném počítači tam, kde je kurzor.</span><textarea class="input" name="text" style="min-height:120px"></textarea></label><label class="check"><input type="checkbox" name="clip"> Jen vložit do schránky vzdáleného počítače (nepsat)</label>',
    submit: 'Odeslat',
    onSubmit: (fd) => { const t = fd.get('text'); if (fd.get('clip') === 'on') { s.sendClipboard(t); toast('Text je ve schránce vzdáleného počítače'); } else s.typeText(t); setTimeout(() => canvas.focus(), 0); },
  });
  const keys = $('[data-keys]');
  if (keys) keys.onclick = () => {
    const list = [
      ['Windows / Start', () => s.pressKey(ControlKey.Meta)], ['Alt+Tab', () => s.pressKey(ControlKey.Tab, [ControlKey.Alt])], ['Alt+F4', () => s.pressKey(ControlKey.F4, [ControlKey.Alt])],
      ['Esc', () => s.pressKey(ControlKey.Escape)], ['Print Screen', () => s.pressKey(ControlKey.Snapshot)], ['Ctrl+Shift+Esc', () => s.pressKey(ControlKey.Escape, [ControlKey.Control, ControlKey.Shift])],
      ['Win+D (plocha)', () => s.key({ chr: 100, down: true, modifiers: [ControlKey.Meta] }) || s.key({ chr: 100, down: false, modifiers: [ControlKey.Meta] })],
      ['Win+L (zamknout)', () => s.lockScreen()], ['Ctrl+Alt+Del', () => s.ctrlAltDel()],
      ['F11', () => s.pressKey(ControlKey.F11)], ['F5', () => s.pressKey(ControlKey.F5)],
      ...(matchMedia('(pointer: coarse)').matches ? [['Ukázat klávesnici', () => { const ime = $('[data-ime]'); ime.focus(); }]] : []),
    ];
    const f = modal({ title: 'Klávesy a zkratky', body: `<div class="wc-keys">${list.map(([t], i) => `<button type="button" class="btn" data-k="${i}">${esc(t)}</button>`).join('')}</div><div style="height:12px"></div>`, submit: '', cancel: 'Zavřít', onSubmit: () => {} });
    f.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => { list[Number(b.dataset.k)][1](); $modal.innerHTML = ''; if (!b.textContent.includes('klávesnici')) canvas.focus(); });
  };
  const panel = $('[data-panel]');
  function openChat(force) {
    if (!panel.hidden && panel.dataset.kind === 'chat' && !force) { panel.hidden = true; return; }
    panel.hidden = false;
    panel.dataset.kind = 'chat';
    panel.innerHTML = `<div class="card-head"><h2>Chat</h2><button class="btn icon small" data-close>${icon('x')}</button></div><div class="wc-chat">${chatLog.map((m) => `<div class="msg ${m.me ? 'me' : ''}">${esc(m.text)}</div>`).join('') || '<div class="muted" style="padding:10px">Napište zprávu člověku u vzdáleného počítače.</div>'}</div><form class="wc-chat-form"><input class="input" name="t" placeholder="Zpráva…" autocomplete="off"><button class="btn primary">Poslat</button></form>`;
    panel.querySelector('[data-close]').onclick = () => { panel.hidden = true; canvas.focus(); };
    const box = panel.querySelector('.wc-chat');
    box.scrollTop = box.scrollHeight;
    const cf = panel.querySelector('form');
    cf.addEventListener('keydown', (e) => e.stopPropagation());
    cf.onsubmit = (e) => { e.preventDefault(); const t = cf.t.value.trim(); if (!t) return; s.chat(t); chatLog.push({ me: true, text: t }); openChat(true); panel.querySelector('input').focus(); };
    if (!force) cf.t.focus();
  }
  $('[data-chat]').onclick = () => openChat(false);
  $('[data-refresh]').onclick = () => { s.refresh(); toast('Obraz se obnovuje'); canvas.focus(); };
  const lock = $('[data-lock]');
  if (lock) lock.onclick = () => { s.lockScreen(); toast('Obrazovka vzdáleného počítače se zamyká'); canvas.focus(); };
  const block = $('[data-block]');
  if (block) block.onclick = () => {
    const on = block.getAttribute('aria-pressed') !== 'true';
    s.blockInput(on);
    block.setAttribute('aria-pressed', String(on));
    block.classList.toggle('on', on);
    block.title = on ? 'Odblokovat myš a klávesnici na druhé straně' : 'Zablokovat myš a klávesnici na druhé straně';
    toast(on ? 'Myš a klávesnice na druhé straně jsou zablokované (funguje na Windows)' : 'Myš a klávesnice na druhé straně jsou odblokované');
    canvas.focus();
  };
  // restart: first click asks (the button turns red), a second click within 4 s restarts
  const restart = $('[data-restart]');
  if (restart) restart.onclick = () => {
    if (!restart.classList.contains('armed')) {
      restart.classList.add('armed');
      restart.title = 'Klikněte znovu pro restart';
      clearTimeout(restart._t);
      restart._t = setTimeout(() => { restart.classList.remove('armed'); restart.title = 'Restartovat vzdálený počítač'; }, 4000);
      return;
    }
    clearTimeout(restart._t);
    restart.classList.remove('armed');
    s.restart();
    toast('Vzdálený počítač se restartuje');
  };
  $('[data-info]').onclick = () => {
    if (!panel.hidden && panel.dataset.kind === 'info') { panel.hidden = true; canvas.focus(); return; }
    panel.hidden = false;
    panel.dataset.kind = 'info';
    panel.innerHTML = `<div class="card-head"><h2>Informace</h2><button class="btn icon small" data-close>${icon('x')}</button></div>
      <div class="wc-info">${s.peer ? `<div class="kv" style="grid-template-columns:100px minmax(0,1fr)"><div class="k">Počítač</div><div class="v">${esc(s.peer.hostname)}</div><div class="k">Uživatel</div><div class="v">${esc(s.peer.username)}</div><div class="k">Systém</div><div class="v">${esc(s.peer.platform)}</div><div class="k">RustDesk</div><div class="v">${esc(s.peer.version)}</div><div class="k">Šifrování</div><div class="v">${s.secured ? 'zapnuto' : '<span style="color:var(--danger)">vypnuto – chybí klíč serveru</span>'}</div></div>` : ''}
      <label class="field" style="margin-top:14px"><span>Poslední schránka ze vzdáleného počítače</span><textarea class="input" readonly style="min-height:90px">${esc(lastClipboard)}</textarea></label></div>`;
    panel.querySelector('[data-close]').onclick = () => { panel.hidden = true; canvas.focus(); };
  };

  if (o.viewOnly) return;
  bindInput(s, canvas, $('[data-ime]'));
}

// ---------- mouse + keyboard ----------
const SPECIAL = {
  Backspace: 'Backspace', Tab: 'Tab', Enter: 'Return', Escape: 'Escape', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'UpArrow', ArrowDown: 'DownArrow', ArrowLeft: 'LeftArrow', ArrowRight: 'RightArrow', Insert: 'Insert', CapsLock: 'CapsLock', ' ': 'Space',
  ContextMenu: 'Apps', PrintScreen: 'Snapshot', Pause: 'Pause', ScrollLock: 'Scroll', NumLock: 'NumLock',
  F1: 'F1', F2: 'F2', F3: 'F3', F4: 'F4', F5: 'F5', F6: 'F6', F7: 'F7', F8: 'F8', F9: 'F9', F10: 'F10', F11: 'F11', F12: 'F12',
};
const NUMPAD = { NumpadMultiply: 'Multiply', NumpadAdd: 'Add', NumpadSubtract: 'Subtract', NumpadDecimal: 'Decimal', NumpadDivide: 'Divide', NumpadEnter: 'NumpadEnter' };
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'OS']);

function bindInput(s, canvas, ime) {
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    const d = s.display || { width: canvas.width, height: canvas.height };
    return { x: ((e.clientX - r.left) / r.width) * d.width, y: ((e.clientY - r.top) / r.height) * d.height };
  };
  let pending = null;
  const flushMove = () => { if (pending) { s.mouse(MOUSE.MOVE, 0, pending.x, pending.y, pending.e); pending = null; } };
  canvas.addEventListener('pointermove', (e) => {
    const p = pos(e);
    if (!pending) requestAnimationFrame(flushMove);
    pending = { ...p, e };
  });
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    flushMove();
    const p = pos(e);
    s.mouse(MOUSE.MOVE, 0, p.x, p.y, e);
    s.mouse(MOUSE.DOWN, e.button, p.x, p.y, e);
    e.preventDefault();
  });
  canvas.addEventListener('pointerup', (e) => {
    flushMove();
    const p = pos(e);
    s.mouse(MOUSE.UP, e.button, p.x, p.y, e);
    e.preventDefault();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  let acc = { x: 0, y: 0 };
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1;
    acc.y += e.deltaY * k;
    acc.x += e.deltaX * k;
    while (Math.abs(acc.y) >= 50) { s.mouse(MOUSE.WHEEL, 0, 0, 0, e, { x: 0, y: acc.y > 0 ? -1 : 1 }); acc.y -= Math.sign(acc.y) * 50; }
    while (Math.abs(acc.x) >= 50) { s.mouse(MOUSE.WHEEL, 0, 0, 0, e, { x: acc.x > 0 ? 1 : -1, y: 0 }); acc.x -= Math.sign(acc.x) * 50; }
  }, { passive: false });

  const held = new Map(); // e.code -> key event sent on keydown (to release on keyup)
  let metaAlone = false;
  const mods = (e) => s.mods(e);
  canvas.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const altGr = e.getModifierState && e.getModifierState('AltGraph');
    if (MODIFIER_KEYS.has(e.key)) { metaAlone = e.key === 'Meta' || e.key === 'OS'; e.preventDefault(); return; }
    metaAlone = false;
    let name = NUMPAD[e.code] || SPECIAL[e.key];
    if (!name && /^Numpad\d$/.test(e.code) && e.getModifierState('NumLock') === false) name = { Numpad0: 'Insert', Numpad1: 'End', Numpad2: 'DownArrow', Numpad3: 'PageDown', Numpad4: 'LeftArrow', Numpad6: 'RightArrow', Numpad7: 'Home', Numpad8: 'UpArrow', Numpad9: 'PageUp' }[e.code];
    const hot = (e.ctrlKey || e.altKey || e.metaKey) && !altGr;
    // Ctrl+V: put the local clipboard on the remote computer first, then paste there
    if (hot && (e.key === 'v' || e.key === 'V') && !e.altKey && navigator.clipboard && navigator.clipboard.readText) {
      e.preventDefault();
      const ev = { chr: 118, modifiers: mods(e) };
      navigator.clipboard.readText().then((t) => { if (t) s.sendClipboard(t); }).catch(() => {}).finally(() => setTimeout(() => { s.key({ ...ev, down: true }); s.key({ ...ev, down: false }); }, 60));
      return;
    }
    if (name && name !== 'Space') {
      const ev = { control_key: ControlKey[name], modifiers: mods(e) };
      s.key({ ...ev, down: true });
      held.set(e.code, ev);
      e.preventDefault();
      return;
    }
    if (hot || (name === 'Space' && (e.ctrlKey || e.altKey || e.metaKey))) {
      let ch = e.key.length === 1 ? e.key.toLowerCase() : '';
      const m = e.code.match(/^Key([A-Z])$/) || e.code.match(/^Digit(\d)$/);
      if (m) ch = m[1].toLowerCase();
      if (name === 'Space') ch = ' ';
      if (ch) {
        const ev = { chr: ch.charCodeAt(0), modifiers: mods(e) };
        s.key({ ...ev, down: true });
        held.set(e.code, ev);
        e.preventDefault();
      }
      return;
    }
    if (name === 'Space') { s.typeText(' '); e.preventDefault(); return; }
    if (e.key.length === 1) { s.typeText(e.key); e.preventDefault(); return; }
    if (e.key === 'Dead') return;
  });
  canvas.addEventListener('keyup', (e) => {
    if ((e.key === 'Meta' || e.key === 'OS') && metaAlone) { s.pressKey(ControlKey.Meta); metaAlone = false; }
    const ev = held.get(e.code);
    if (ev) { s.key({ ...ev, down: false }); held.delete(e.code); }
    e.preventDefault();
  });
  canvas.addEventListener('compositionend', (e) => { if (e.data) s.typeText(e.data); });
  canvas.addEventListener('blur', () => { for (const ev of held.values()) s.key({ ...ev, down: false }); held.clear(); });

  // phones / tablets: hidden text field that brings up the on-screen keyboard
  ime.addEventListener('input', () => { if (ime.value) { s.typeText(ime.value); ime.value = ''; } });
  ime.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace') { s.pressKey(ControlKey.Backspace); e.preventDefault(); }
    if (e.key === 'Enter') { s.pressKey(ControlKey.Return); e.preventDefault(); }
  });
}

start();
