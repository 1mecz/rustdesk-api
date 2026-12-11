// Languages for the admin and the web client. The pages are written in Czech; for other languages every
// text on the page (text nodes, title / placeholder / aria-label, dialogs, the window title) is replaced
// from the dictionary in i18n-dict.js, which is keyed by the Czech text. Keys may contain {0}, {1}…
// for changing parts (names, numbers); those parts are translated too when they are known texts.
import DICT from './i18n-dict.js';

export const LANGS = [['cs', 'Čeština'], ['en', 'English'], ['de', 'Deutsch'], ['pl', 'Polski'], ['es', 'Español']];
const INDEX = { en: 0, de: 1, pl: 2, es: 3 };
const LOCALES = { cs: 'cs-CZ', en: 'en-GB', de: 'de-DE', pl: 'pl-PL', es: 'es-ES' };
const KEY = 'rd.lang';

function detect() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && LANGS.some(([c]) => c === saved)) return saved;
  } catch { /* storage blocked */ }
  for (const l of navigator.languages || [navigator.language || '']) {
    const c = String(l).slice(0, 2).toLowerCase();
    if (c === 'sk') return 'cs';
    if (LANGS.some(([x]) => x === c)) return c;
  }
  return 'en';
}

export const lang = detect();
export const locale = LOCALES[lang];

export function setLang(code) {
  try { localStorage.setItem(KEY, code); } catch { /* ignore */ }
  location.reload();
}

// ---------- dictionary ----------
const exact = new Map();
const patterns = [];
if (lang !== 'cs') {
  const i = INDEX[lang];
  for (const [cs, list] of Object.entries(DICT)) {
    const tr = list[i];
    if (tr == null) continue;
    if (/\{\d\}/.test(cs)) {
      const parts = cs.split(/(\{\d\})/);
      const order = [];
      const re = parts.map((p) => { const m = /^\{(\d)\}$/.exec(p); if (m) { order.push(Number(m[1])); return '(.+?)'; } return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('');
      const literal = parts.filter((p) => !/^\{\d\}$/.test(p)).sort((a, b) => b.length - a.length)[0] || '';
      patterns.push({ re: new RegExp('^' + re + '$', 's'), order, tr, literal });
    } else exact.set(cs, tr);
  }
  patterns.sort((a, b) => b.literal.length - a.literal.length);
}

const cache = new Map();
// Translates one Czech text (already trimmed). Returns the input when nothing matches.
export function tr(text, depth = 0) {
  if (lang === 'cs' || !text) return text;
  if (exact.has(text)) return exact.get(text);
  if (cache.has(text)) return cache.get(text);
  let out = text;
  let done = false;
  for (const p of patterns) {
    if (p.literal && !text.includes(p.literal)) continue;
    const m = p.re.exec(text);
    if (!m) continue;
    const vals = {};
    p.order.forEach((n, k) => { vals[n] = depth < 3 ? tr(m[k + 1].trim(), depth + 1) : m[k + 1]; });
    out = p.tr.replace(/\{(\d)\}/g, (_, n) => vals[n] ?? '');
    done = true;
    break;
  }
  if (!done && depth < 3) {
    for (const sep of [' · ', ' – ', ': ']) {
      if (text.includes(sep)) {
        const parts = text.split(sep);
        const t = parts.map((x) => tr(x.trim(), depth + 1));
        if (t.some((x, k) => x !== parts[k].trim())) { out = t.join(sep); break; }
      }
    }
  }
  if (cache.size > 5000) cache.clear();
  cache.set(text, out);
  return out;
}

// t('Czech {0}', value) for texts built in code
export function t(cs, ...vals) {
  const s = vals.length ? cs.replace(/\{(\d)\}/g, (_, n) => vals[n] ?? '') : cs;
  return tr(s);
}

// ---------- page translation ----------
const ATTRS = ['title', 'placeholder', 'aria-label'];
const SKIP = 'script,style,textarea,code,.mono,.no-i18n,.msg,[contenteditable]';

function trNode(node) {
  const v = node.nodeValue;
  if (!v || !/[A-Za-zÀ-ž]/.test(v)) return;
  const p = node.parentElement;
  if (!p || p.closest(SKIP)) return;
  const core = v.trim();
  const t2 = tr(core.replace(/\s+/g, ' '));
  if (t2 !== core.replace(/\s+/g, ' ')) node.nodeValue = v.replace(core, t2);
}
function trAttrs(el) {
  if (el.closest && el.closest('.no-i18n')) return;
  for (const a of ATTRS) {
    const v = el.getAttribute && el.getAttribute(a);
    if (v) { const t2 = tr(v.trim()); if (t2 !== v.trim()) el.setAttribute(a, t2); }
  }
}
function walk(root) {
  if (root.nodeType === 3) return trNode(root);
  if (root.nodeType !== 1) return;
  trAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = w.nextNode())) { if (n.nodeType === 3) trNode(n); else trAttrs(n); }
}

export function startI18n() {
  document.documentElement.lang = lang;
  if (lang === 'cs') return;
  const origConfirm = window.confirm.bind(window);
  const origAlert = window.alert.bind(window);
  window.confirm = (m) => origConfirm(tr(String(m)));
  window.alert = (m) => origAlert(tr(String(m)));
  walk(document.documentElement);
  document.title = tr(document.title);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') trNode(m.target);
      else if (m.type === 'attributes') trAttrs(m.target);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

// <select> for choosing the language
export function langSelect(cls = '') {
  return `<select class="lang-select no-i18n ${cls}" aria-label="Language" data-lang>${LANGS.map(([c, n]) => `<option value="${c}" ${c === lang ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
}
export function bindLangSelect(root) {
  root.querySelectorAll('[data-lang]').forEach((s) => { s.classList.add('no-i18n'); s.onchange = () => setLang(s.value); });
}
