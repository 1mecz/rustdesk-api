import { createStore } from './store.js';
import { PLATFORMS } from './core.js';

const $app = document.getElementById('app');
const $modal = document.getElementById('modal-root');
const $toasts = document.getElementById('toasts');

let store;
let me = null;
const state = { bookId: null, search: '', tagFilter: null, devSearch: '' };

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
  if (s < 60) return 'právě teď';
  if (s < 3600) return `před ${Math.round(s / 60)} min`;
  if (s < 86400) return `před ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? 'včera' : `před ${d} dny`;
}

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

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Zkopírováno');
  } catch {
    toast('Kopírování se nepovedlo', true);
  }
}

function modal({ title, body, submit = 'Uložit', danger = false, onSubmit }) {
  $modal.innerHTML = `<div class="modal-back"><form class="modal" novalidate>
    <header><h3>${esc(title)}</h3><button type="button" class="close" aria-label="Zavřít">×</button></header>
    <div class="body"><p class="form-error" hidden></p>${body}</div>
    <footer><button type="button" class="btn" data-cancel>Zrušit</button><button class="btn ${danger ? 'danger' : 'primary'}">${esc(submit)}</button></footer>
  </form></div>`;
  const form = $modal.querySelector('form');
  const close = () => { $modal.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  $modal.querySelector('.close').onclick = close;
  $modal.querySelector('[data-cancel]').onclick = close;
  $modal.querySelector('.modal-back').addEventListener('mousedown', (e) => { if (e.target.classList.contains('modal-back')) close(); });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    err.hidden = true;
    try {
      await onSubmit(new FormData(form), form);
      close();
      render();
    } catch (ex) {
      err.textContent = ex.message || String(ex);
      err.hidden = false;
    }
  };
  const first = form.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea');
  if (first) first.focus();
}

function confirmBox(title, text, onYes) {
  modal({ title, body: `<p>${esc(text)}</p>`, submit: 'Smazat', danger: true, onSubmit: onYes });
}

// ---------- routing ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  return h.split('?')[0] || 'home';
}
function goLogin() {
  if (location.pathname !== '/login' && location.pathname !== '/login/') history.replaceState(null, '', '/login' + location.hash);
  render();
}

window.addEventListener('hashchange', () => render());

// Overview and devices refresh themselves every 30 s (online status), unless a dialog is open or the user is typing.
setInterval(() => {
  if (!me || document.hidden || $modal.innerHTML || document.querySelector('.shell.menu-open')) return;
  if (!['home', 'devices'].includes(route())) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;
  render();
}, 30000);

async function start() {
  store = await createStore();
  try { me = await store.call('me'); } catch { me = null; }
  if (me && location.pathname.startsWith('/login')) history.replaceState(null, '', '/' + (location.hash || '#/'));
  render();
}

async function render() {
  if (!me) return renderLogin();
  if (location.pathname.startsWith('/login')) history.replaceState(null, '', '/' + (location.hash || '#/'));
  const r = route();
  const views = { home: viewHome, books: viewBooks, devices: viewDevices, users: viewUsers, server: viewServer, account: viewAccount };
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
    ...(me.isAdmin ? [['users', 'Uživatelé', 'users']] : []),
    ['server', 'Server a připojení', 'server'],
    ['account', 'Můj účet', 'user'],
  ];
  $app.innerHTML = `<div class="shell">
    <aside class="side">
      <div class="brand">${logo}<span>Vzdálená plocha</span></div>
      <nav class="nav">${nav.map(([k, t, i]) => `<a href="#/${k === 'home' ? '' : k}" class="${(r === k || (k === 'home' && !views[r])) ? 'active' : ''}">${icon(i)}<span>${t}</span></a>`).join('')}</nav>
      <div class="side-foot"><div class="who">${esc(me.name)}</div><div>${me.isAdmin ? 'Správce' : 'Uživatel'} · ${store.mode === 'demo' ? 'ukázka' : 'server'}</div><button data-logout>Odhlásit se</button></div>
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
  const reset = $app.querySelector('[data-reset]');
  if (reset) reset.onclick = async () => { await store.reset(); me = null; state.bookId = null; goLogin(); toast('Ukázková data obnovena'); };
  if (content.bind) content.bind($app.querySelector('.main'));
}

// ---------- login ----------
function renderLogin() {
  $app.innerHTML = `<header class="login-top"><span class="brand">${logo}<span>Vzdálená plocha</span></span>
    <nav class="login-nav" aria-label="Odkazy"><a href="/login">Přihlášení</a><a href="https://rustdesk.com/docs/" target="_blank" rel="noopener">Dokumentace RustDesk</a></nav></header>
    <div class="login-wrap"><main class="login-main"><form class="card login" novalidate>
    <div class="brand">${logo}<span>Vzdálená plocha</span></div>
    <h1>Přihlášení</h1>
    <p>Správa adresářů, kontaktů a zařízení RustDesk.</p>
    <p class="form-error" hidden></p>
    <label class="field"><span>Uživatelské jméno</span><input class="input" name="username" autocomplete="username" required></label>
    <label class="field"><span>Heslo</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>
    <button class="btn primary">Přihlásit se</button>
    ${store.mode === 'demo' ? '<div class="demo-note">Ukázka: přihlaste se jako <strong>admin</strong> / <strong>admin</strong> (správce) nebo <strong>jana</strong> / <strong>jana</strong> (běžný uživatel).</div>' : ''}
  </form></main><footer class="foot">Vzdálená plocha · vlastní server pro RustDesk</footer></div>`;
  const form = $app.querySelector('form');
  form.querySelector('input').focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const err = form.querySelector('.form-error');
    try {
      me = await store.call('login', fd.get('username'), fd.get('password'));
      history.replaceState(null, '', '/' + (location.hash || '#/'));
      render();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  };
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
        ${card('Uživatelé', s.users, me.isAdmin ? 'účty na serveru' : 'váš účet')}
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-head"><h2>Naposledy viděná zařízení</h2><a href="#/devices" class="btn small">Vše</a></div>
          ${devices.length ? `<div class="table-wrap"><table><tbody>${devices.slice(0, 6).map((d) => `<tr><td class="name-cell"><strong><span class="dot ${d.online ? 'on' : ''}"></span>${esc(d.hostname || d.id)}</strong><small class="mono">${esc(d.id)}</small></td><td class="muted hide-sm">${esc(d.os)}</td><td class="muted">${d.online ? 'online' : ago(d.lastSeen)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Zatím se nepřihlásilo žádné zařízení.</div>'}
        </div>
        <div class="card"><div class="card-head"><h2>Adresáře</h2><a href="#/books" class="btn small">Spravovat</a></div>
          ${books.length ? `<div class="table-wrap"><table><tbody>${books.map((b) => `<tr><td class="name-cell"><strong>${esc(b.name)}</strong><small>${me.isAdmin ? esc(b.owner) + ' · ' : ''}${nKont(b.count)}</small></td><td class="actions">${b.synced ? '<span class="pill">v aplikaci</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Žádné adresáře.</div>'}
        </div>
      </div>`,
  };
}

// ---------- address books ----------
function tagStyle(color) { return `background:${esc(color)}`; }

async function viewBooks() {
  const books = await call('listBooks');
  if (!books.find((b) => b.id === state.bookId)) {
    state.bookId = (books.find((b) => b.ownerId === me.id && b.synced) || books[0] || {}).id || null;
    state.tagFilter = null;
  }
  const book = books.find((b) => b.id === state.bookId);
  const contacts = book ? await call('listContacts', book.id) : [];
  const q = state.search.toLowerCase();
  const shown = contacts.filter((c) => (!state.tagFilter || c.tags.includes(state.tagFilter))
    && (!q || [c.id, c.alias, c.hostname, c.username, c.note].some((v) => String(v || '').toLowerCase().includes(q))));
  const tagColor = (n) => (book.tags.find((t) => t.name === n) || {}).color || '#64748b';

  const html = `<div class="page-head"><div><h1>Adresáře a kontakty</h1><p>Adresář označený „v aplikaci“ se po přihlášení zobrazí v aplikaci RustDesk.</p></div>
    <button class="btn primary" data-new-book>${icon('plus')} Nový adresář</button></div>
    <div class="books">
      <div class="card book-list">${books.length ? books.map((b) => `<button class="book-item ${b.id === state.bookId ? 'active' : ''}" data-book="${esc(b.id)}">${icon('book').replace('<svg', '<svg width="17" height="17"')}<span>${esc(b.name)}${me.isAdmin ? `<span class="owner">${esc(b.owner)}${b.synced ? ' · v aplikaci' : ''}</span>` : (b.synced ? '<span class="owner">v aplikaci</span>' : '')}</span><span class="count">${b.count}</span></button>`).join('') : '<div class="empty">Zatím žádný adresář.</div>'}</div>
      ${book ? `<div class="card">
        <div class="card-head"><div><h2>${esc(book.name)}</h2><div class="muted" style="font-size:13px">${me.isAdmin ? 'Vlastník: ' + esc(book.owner) + ' · ' : ''}${nKont(book.count)} ${book.synced ? '· <span class="pill">v aplikaci</span>' : ''}</div></div>
          <div class="toolbar"><button class="btn small" data-export title="Stáhnout kontakty jako tabulku (CSV)">Stáhnout</button><label class="btn small" title="Nahrát kontakty z tabulky (CSV)">Nahrát<input type="file" accept=".csv,text/csv" data-import hidden></label><button class="btn small" data-edit-book>${icon('edit')} Upravit</button><button class="btn small danger" data-del-book>${icon('trash')} Smazat</button></div></div>
        <div class="card-body" style="padding-bottom:12px"><div class="toolbar">
          <input class="input" type="search" placeholder="Hledat ID, název, uživatele…" value="${esc(state.search)}" data-search>
          <button class="btn primary" data-new-contact>${icon('plus')} Přidat kontakt</button></div></div>
        <div class="tag-bar"><span class="muted" style="font-size:13px">Štítky:</span>
          <button class="tag-filter ${!state.tagFilter ? 'on' : ''}" data-tag="">Vše</button>
          ${book.tags.map((t) => `<button class="tag-filter ${state.tagFilter === t.name ? 'on' : ''}" data-tag="${esc(t.name)}" title="Dvojklikem upravíte"><i style="${tagStyle(t.color)}"></i>${esc(t.name)}</button>`).join('')}
          <button class="btn small" data-new-tag>${icon('plus')} Štítek</button></div>
        ${shown.length ? `<div class="table-wrap"><table><thead><tr><th>Kontakt</th><th>ID</th><th class="hide-sm">Systém</th><th class="hide-sm">Štítky</th><th></th></tr></thead><tbody>
          ${shown.map((c) => `<tr>
            <td class="name-cell"><strong><span class="dot ${c.online ? 'on' : ''}" title="${c.online ? 'online' : 'offline'}"></span>${esc(c.alias || c.hostname || c.id)}</strong><small>${esc([c.username, c.hostname].filter(Boolean).join('@'))}${c.note ? ' · ' + esc(c.note) : ''}</small></td>
            <td class="mono">${esc(c.id)}</td>
            <td class="hide-sm muted">${esc(c.platform || '—')}</td>
            <td class="hide-sm">${c.tags.map((t) => `<span class="tag" style="${tagStyle(tagColor(t))}">${esc(t)}</span>`).join('')}</td>
            <td class="actions"><a class="btn small" href="rustdesk://${encodeURIComponent(c.id)}" title="Otevřít v aplikaci RustDesk">${icon('link')}<span class="hide-sm">Připojit</span></a>
              <button class="btn icon small" data-copy="${esc(c.id)}" title="Kopírovat ID">${icon('copy')}</button>
              <button class="btn icon small" data-edit="${esc(c.id)}" title="Upravit">${icon('edit')}</button>
              <button class="btn icon small danger" data-del="${esc(c.id)}" title="Smazat">${icon('trash')}</button></td></tr>`).join('')}
        </tbody></table></div>` : `<div class="empty">${contacts.length ? 'Nic neodpovídá hledání.' : 'Adresář je prázdný. Přidejte první kontakt.'}</div>`}
      </div>` : '<div class="card empty">Vytvořte si první adresář.</div>'}
    </div>`;

  const bind = (root) => {
    root.querySelectorAll('[data-book]').forEach((b) => b.onclick = () => { state.bookId = b.dataset.book; state.tagFilter = null; state.search = ''; render(); });
    root.querySelector('[data-new-book]').onclick = () => bookForm(null);
    if (!book) return;
    root.querySelector('[data-edit-book]').onclick = () => bookForm(book);
    root.querySelector('[data-del-book]').onclick = () => confirmBox('Smazat adresář', `Opravdu smazat adresář „${book.name}“ i se všemi kontakty (${book.count})?`, () => call('deleteBook', book.id));
    const s = root.querySelector('[data-search]');
    s.oninput = () => { state.search = s.value; clearTimeout(s._t); s._t = setTimeout(async () => { await render(); const n = document.querySelector('[data-search]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
    root.querySelector('[data-new-contact]').onclick = () => contactForm(book, null);
    root.querySelector('[data-export]').onclick = () => {
      const blob = new Blob(['﻿' + contactsToCsv(contacts)], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${book.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'adresar'}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const imp = root.querySelector('[data-import]');
    imp.onchange = async () => {
      const file = imp.files[0];
      if (!file) return;
      try {
        const rows = csvToContacts(await file.text());
        let added = 0, updated = 0;
        const existing = new Set(contacts.map((c) => c.id));
        for (const r of rows) {
          for (const t of r.tags) if (!book.tags.some((x) => x.name === t)) { await call('saveTag', book.id, { name: t, color: '#3b82f6' }); book.tags.push({ name: t, color: '#3b82f6' }); }
          const was = existing.has(r.id);
          await call('saveContact', book.id, { ...r, key: was ? r.id : null });
          existing.add(r.id);
          if (was) updated++; else added++;
        }
        toast(`Nahráno: ${added} nových, ${updated} upravených`);
      } catch (e) {
        toast('Nahrání se nepovedlo: ' + e.message, true);
      }
      render();
    };
    root.querySelector('[data-new-tag]').onclick = () => tagForm(book, null);
    root.querySelectorAll('[data-tag]').forEach((b) => {
      b.onclick = () => { state.tagFilter = b.dataset.tag || null; render(); };
      if (b.dataset.tag) b.ondblclick = () => tagForm(book, book.tags.find((t) => t.name === b.dataset.tag));
    });
    root.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => copy(b.dataset.copy));
    root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => contactForm(book, contacts.find((c) => c.id === b.dataset.edit)));
    root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirmBox('Smazat kontakt', `Smazat kontakt ${b.dataset.del} z adresáře?`, () => call('deleteContact', book.id, b.dataset.del)));
  };
  return { html, bind };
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
      ${users.length ? `<label class="field"><span>Vlastník</span><select class="input" name="ownerId">${users.map((u) => `<option value="${esc(u.id)}" ${u.id === me.id ? 'selected' : ''}>${esc(u.name)} (${esc(u.username)})</option>`).join('')}</select></label>` : ''}
      <label class="check"><input type="checkbox" name="synced" ${book?.synced ? 'checked' : ''}> Zobrazovat v aplikaci RustDesk</label>
      <div class="hint" style="margin:-8px 0 14px">Každý uživatel má v aplikaci jeden adresář. Zaškrtnutím tento adresář nastavíte místo dosavadního.</div>`,
    onSubmit: async (fd) => {
      const r = await call('saveBook', { id: book?.id, name: fd.get('name'), ownerId: fd.get('ownerId') || undefined, synced: fd.get('synced') === 'on' });
      state.bookId = r.id;
      toast(book ? 'Adresář uložen' : 'Adresář vytvořen');
    },
  });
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
      <label class="field"><span>Poznámka</span><textarea class="input" name="note">${esc(c?.note || '')}</textarea><div class="hint">Poznámka zůstává jen v administraci.</div></label>`,
    onSubmit: async (fd) => {
      await call('saveContact', book.id, {
        key: c?.id, id: fd.get('id'), alias: fd.get('alias'), hostname: fd.get('hostname'), username: fd.get('username'),
        platform: fd.get('platform'), tags: fd.getAll('tags'), note: fd.get('note'),
      });
      toast(c ? 'Kontakt uložen' : 'Kontakt přidán');
    },
  });
}

function tagForm(book, t) {
  modal({
    title: t ? 'Upravit štítek' : 'Nový štítek',
    body: `<label class="field"><span>Název</span><input class="input" name="name" value="${esc(t?.name || '')}" required maxlength="40"></label>
      <label class="field"><span>Barva</span><input class="input" type="color" name="color" value="${esc(t?.color || '#3b82f6')}" style="height:42px;padding:4px"></label>
      ${t ? '<button type="button" class="btn small danger" data-del-tag>Smazat štítek</button><div style="height:14px"></div>' : ''}`,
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
  const [devices, books] = await Promise.all([call('listDevices'), call('listBooks')]);
  const q = state.devSearch.toLowerCase();
  const shown = devices.filter((d) => !q || [d.id, d.hostname, d.username, d.os, d.owner, d.note].some((v) => String(v || '').toLowerCase().includes(q)));
  const html = `<div class="page-head"><div><h1>Zařízení</h1><p>Počítače s aplikací RustDesk, které se hlásí tomuto serveru.</p></div></div>
    <div class="card">
      <div class="card-body" style="padding-bottom:12px"><div class="toolbar"><input class="input" type="search" placeholder="Hledat zařízení…" value="${esc(state.devSearch)}" data-search></div></div>
      ${shown.length ? `<div class="table-wrap"><table><thead><tr><th>Zařízení</th><th>ID</th><th class="hide-sm">Systém</th>${me.isAdmin ? '<th class="hide-sm">Účet</th>' : ''}<th>Stav</th><th></th></tr></thead><tbody>
        ${shown.map((d) => `<tr>
          <td class="name-cell"><strong>${esc(d.hostname || '—')}</strong><small>${esc(d.username || '')}${d.version ? ' · RustDesk ' + esc(d.version) : ''}${d.note ? ' · ' + esc(d.note) : ''}</small></td>
          <td class="mono">${esc(d.id)}</td>
          <td class="hide-sm muted">${esc(d.os || '—')}</td>
          ${me.isAdmin ? `<td class="hide-sm">${esc(d.owner || '—')}</td>` : ''}
          <td>${d.online ? '<span class="pill">online</span>' : `<span class="pill grey">${ago(d.lastSeen)}</span>`}</td>
          <td class="actions"><button class="btn small" data-add="${esc(d.id)}" ${books.length ? '' : 'disabled'}>${icon('plus')}<span class="hide-sm">Do adresáře</span></button>
            <button class="btn icon small" data-edit="${esc(d.id)}" title="Poznámka">${icon('edit')}</button>
            <button class="btn icon small danger" data-del="${esc(d.id)}" title="Odebrat">${icon('trash')}</button></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="empty">${devices.length ? 'Nic neodpovídá hledání.' : 'Zatím se nepřihlásilo žádné zařízení. Nastavte aplikaci RustDesk podle stránky „Server a připojení“.'}</div>`}
    </div>`;
  const bind = (root) => {
    const s = root.querySelector('[data-search]');
    s.oninput = () => { state.devSearch = s.value; clearTimeout(s._t); s._t = setTimeout(async () => { await render(); const n = document.querySelector('[data-search]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
    root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirmBox('Odebrat zařízení', `Odebrat zařízení ${b.dataset.del} ze seznamu? Až se znovu ozve, objeví se tu zase.`, () => call('deleteDevice', b.dataset.del)));
    root.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => {
      const d = devices.find((x) => x.id === b.dataset.add);
      const platform = PLATFORMS.find((p) => (d.os || '').toLowerCase().includes(p.toLowerCase().split(' ')[0])) || (/(ubuntu|debian|fedora|linux)/i.test(d.os) ? 'Linux' : /mac/i.test(d.os) ? 'Mac OS' : '');
      modal({
        title: 'Přidat do adresáře',
        body: `<p class="muted" style="margin-top:0">${esc(d.hostname || d.id)} · <span class="mono">${esc(d.id)}</span></p>
          <label class="field"><span>Adresář</span><select class="input" name="book">${books.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${me.isAdmin ? ' (' + esc(x.owner) + ')' : ''}</option>`).join('')}</select></label>
          <label class="field"><span>Název (přezdívka)</span><input class="input" name="alias" value="${esc(d.hostname || '')}"></label>`,
        submit: 'Přidat',
        onSubmit: async (fd) => {
          await call('saveContact', fd.get('book'), { id: d.id, alias: fd.get('alias'), hostname: d.hostname, username: d.username, platform, tags: [] });
          toast('Přidáno do adresáře');
        },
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
            <div class="k">Naposledy</div><div class="v">${d.online ? 'online' : ago(d.lastSeen)}</div></div>
          ${me.isAdmin ? `<label class="field"><span>Účet</span><select class="input" name="userId"><option value="">— nikdo —</option>${users.map((u) => `<option value="${esc(u.id)}" ${u.id === d.userId ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : ''}
          <label class="field"><span>Poznámka</span><textarea class="input" name="note">${esc(d.note || '')}</textarea></label>`,
        onSubmit: async (fd) => {
          await call('saveDevice', me.isAdmin ? { id: d.id, note: fd.get('note'), userId: fd.get('userId') || null } : { id: d.id, note: fd.get('note') });
          toast('Uloženo');
        },
      });
    });
  };
  return { html, bind };
}

// ---------- users ----------
async function viewUsers() {
  if (!me.isAdmin) return { html: '<div class="card empty">Tuto stránku vidí jen správce.</div>' };
  const users = await call('listUsers');
  const html = `<div class="page-head"><div><h1>Uživatelé</h1><p>Účty, kterými se lidé přihlašují do aplikace RustDesk i do této administrace.</p></div>
    <button class="btn primary" data-new>${icon('plus')} Nový uživatel</button></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>Uživatel</th><th class="hide-sm">E-mail</th><th>Role</th><th class="hide-sm">Adresáře</th><th class="hide-sm">Přihlášen</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr>
        <td class="name-cell"><strong>${esc(u.name)}</strong><small>${esc(u.username)}</small></td>
        <td class="hide-sm">${esc(u.email || '—')}</td>
        <td>${u.status === 0 ? '<span class="pill red">zablokován</span>' : u.isAdmin ? '<span class="pill">správce</span>' : '<span class="pill grey">uživatel</span>'}</td>
        <td class="hide-sm">${u.books}</td>
        <td class="hide-sm muted">${ago(u.lastLogin)}</td>
        <td class="actions"><button class="btn icon small" data-edit="${esc(u.id)}" title="Upravit">${icon('edit')}</button>
          ${u.id !== me.id ? `<button class="btn icon small danger" data-del="${esc(u.id)}" title="Smazat">${icon('trash')}</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div></div>`;
  const bind = (root) => {
    root.querySelector('[data-new]').onclick = () => userForm(null);
    root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => userForm(users.find((u) => u.id === b.dataset.edit)));
    root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
      const u = users.find((x) => x.id === b.dataset.del);
      confirmBox('Smazat uživatele', `Smazat uživatele ${u.name} i s jeho adresáři?`, () => call('deleteUser', u.id));
    });
  };
  return { html, bind };
}

function userForm(u) {
  modal({
    title: u ? 'Upravit uživatele' : 'Nový uživatel',
    body: `<label class="field"><span>Uživatelské jméno</span><input class="input" name="username" value="${esc(u?.username || '')}" ${u ? 'disabled' : 'required'}></label>
      <label class="field"><span>Celé jméno</span><input class="input" name="name" value="${esc(u?.name || '')}"></label>
      <label class="field"><span>E-mail</span><input class="input" name="email" type="email" value="${esc(u?.email || '')}"></label>
      <label class="field"><span>${u ? 'Nové heslo' : 'Heslo'}</span><input class="input" name="password" type="password" autocomplete="new-password" ${u ? 'placeholder="Nechte prázdné, pokud neměníte"' : 'required'}></label>
      <label class="check"><input type="checkbox" name="isAdmin" ${u?.isAdmin ? 'checked' : ''}> Správce (vidí a spravuje vše)</label>
      <label class="check"><input type="checkbox" name="blocked" ${u?.status === 0 ? 'checked' : ''}> Zablokovat účet</label>`,
    onSubmit: async (fd) => {
      await call('saveUser', { id: u?.id, username: fd.get('username'), name: fd.get('name'), email: fd.get('email'), password: fd.get('password'), isAdmin: fd.get('isAdmin') === 'on', status: fd.get('blocked') === 'on' ? 0 : 1 });
      toast('Uživatel uložen');
    },
  });
}

// ---------- server ----------
async function viewServer() {
  const s = await call('getSettings');
  const api = s.apiServer || (store.mode === 'server' ? location.origin : '');
  const row = (k, v) => `<div class="k">${k}</div><div class="v mono">${v ? esc(v) : '<span class="muted">nevyplněno</span>'}</div><div>${v ? `<button class="btn icon small" data-copy="${esc(v)}" title="Kopírovat">${icon('copy')}</button>` : ''}</div>`;
  const html = `<div class="page-head"><div><h1>Server a připojení</h1><p>Údaje, které zadáte do aplikace RustDesk na každém počítači.</p></div>
    ${me.isAdmin ? '<button class="btn primary" data-edit>' + icon('edit') + ' Upravit údaje</button>' : ''}</div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h2>Údaje pro aplikaci</h2></div><div class="card-body"><div class="kv">
        ${row('ID server', s.idServer)}${row('Relay server', s.relayServer)}${row('API server', api)}${row('Klíč', s.key)}
      </div></div></div>
      <div class="card"><div class="card-head"><h2>Jak nastavit aplikaci RustDesk</h2></div><div class="card-body"><ol class="steps">
        <li>V aplikaci otevřete <strong>Nastavení → Síť</strong> a odemkněte nastavení sítě.</li>
        <li>Do polí <strong>ID server</strong>, <strong>Relay server</strong>, <strong>API server</strong> a <strong>Klíč</strong> vložte údaje vlevo.</li>
        <li>Uložte a v aplikaci se přihlaste (vpravo nahoře, ikona účtu) jménem a heslem z této administrace.</li>
        <li>Na kartě <strong>Adresář</strong> v aplikaci uvidíte kontakty z adresáře označeného „v aplikaci“. Změny z aplikace se ukládají sem.</li>
      </ol></div></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>Co kde běží</h2></div><div class="card-body">
      <p style="margin-top:0"><strong>ID a Relay server</strong> zajišťuje oficiální otevřený RustDesk Server (programy hbbs a hbbr) – zprostředkuje spojení mezi počítači. Klíč najdete v jeho souboru <code>id_ed25519.pub</code>.</p>
      <p style="margin-bottom:0"><strong>API server</strong> je tato administrace spuštěná přes přiložený server: uchovává účty, adresáře a seznam zařízení. Postup spuštění je v souboru README.</p>
    </div></div>`;
  const bind = (root) => {
    root.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => copy(b.dataset.copy));
    const ed = root.querySelector('[data-edit]');
    if (ed) ed.onclick = () => modal({
      title: 'Údaje serveru',
      body: `<label class="field"><span>ID server</span><input class="input" name="idServer" value="${esc(s.idServer)}" placeholder="rustdesk.mojedomena.cz"></label>
        <label class="field"><span>Relay server</span><input class="input" name="relayServer" value="${esc(s.relayServer)}" placeholder="rustdesk.mojedomena.cz"></label>
        <label class="field"><span>API server</span><input class="input" name="apiServer" value="${esc(s.apiServer)}" placeholder="https://rustdesk.mojedomena.cz"><div class="hint">Adresa, na které běží tato administrace.</div></label>
        <label class="field"><span>Klíč (veřejný)</span><input class="input mono" name="key" value="${esc(s.key)}"><div class="hint">Obsah souboru id_ed25519.pub z RustDesk Serveru.</div></label>`,
      onSubmit: async (fd) => {
        await call('saveSettings', Object.fromEntries(fd));
        toast('Uloženo');
      },
    });
  };
  return { html, bind };
}

// ---------- account ----------
async function viewAccount() {
  const html = `<div class="page-head"><div><h1>Můj účet</h1><p>${esc(me.name)} · ${esc(me.username)}</p></div></div>
    <div class="card" style="max-width:520px"><div class="card-head"><h2>Změna hesla</h2></div><form class="card-body" novalidate>
      <p class="form-error" hidden></p>
      <label class="field"><span>Současné heslo</span><input class="input" type="password" name="old" autocomplete="current-password"></label>
      <label class="field"><span>Nové heslo</span><input class="input" type="password" name="new" autocomplete="new-password"></label>
      <label class="field"><span>Nové heslo znovu</span><input class="input" type="password" name="new2" autocomplete="new-password"></label>
      <button class="btn primary">Změnit heslo</button></form></div>`;
  const bind = (root) => {
    const f = root.querySelector('form');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const err = f.querySelector('.form-error');
      err.hidden = true;
      try {
        if (fd.get('new') !== fd.get('new2')) throw new Error('Nová hesla se neshodují.');
        await call('changePassword', fd.get('old'), fd.get('new'));
        f.reset();
        toast('Heslo změněno');
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      }
    };
  };
  return { html, bind };
}

start();
