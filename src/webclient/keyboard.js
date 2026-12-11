// On-screen keyboard for the remote session: a full keyboard (main block, navigation keys, numpad)
// plus a strip of common shortcuts. Modifiers latch: one tap = for the next key, second tap = locked,
// third tap = off. Ordinary characters are typed as text, so the remote keyboard layout doesn't matter;
// with Ctrl / Alt / Win they are sent as key presses (Ctrl+C etc.).
import { ControlKey } from './session.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// key definitions
const C = (en, cz, w = 1) => ({ t: 'char', en, cz, w }); // en / cz: "lower" + "upper" character
const K = (name, label, w = 1, cls = '') => ({ t: 'key', name, label, w, cls });
const M = (mod, label, w = 1) => ({ t: 'mod', mod, label, w });
const GAP = (w) => ({ t: 'gap', w });

// main block: every row is 15 units wide
const MAIN = [
  [K('Escape', 'Esc'), GAP(1), K('F1', 'F1'), K('F2', 'F2'), K('F3', 'F3'), K('F4', 'F4'), GAP(0.5), K('F5', 'F5'), K('F6', 'F6'), K('F7', 'F7'), K('F8', 'F8'), GAP(0.5), K('F9', 'F9'), K('F10', 'F10'), K('F11', 'F11'), K('F12', 'F12')],
  [C('`~', ';°'), C('1!', '+1'), C('2@', 'ě2'), C('3#', 'š3'), C('4$', 'č4'), C('5%', 'ř5'), C('6^', 'ž6'), C('7&', 'ý7'), C('8*', 'á8'), C('9(', 'í9'), C('0)', 'é0'), C('-_', '=%'), C('=+', '´ˇ'), K('Backspace', '⌫', 2, 'wide')],
  [K('Tab', 'Tab ⇥', 1.5, 'wide'), C('qQ', 'qQ'), C('wW', 'wW'), C('eE', 'eE'), C('rR', 'rR'), C('tT', 'tT'), C('yY', 'zZ'), C('uU', 'uU'), C('iI', 'iI'), C('oO', 'oO'), C('pP', 'pP'), C('[{', 'ú/'), C(']}', ')('), C('\\|', "¨'", 1.5)],
  [{ t: 'caps', label: 'Caps', w: 1.75 }, C('aA', 'aA'), C('sS', 'sS'), C('dD', 'dD'), C('fF', 'fF'), C('gG', 'gG'), C('hH', 'hH'), C('jJ', 'jJ'), C('kK', 'kK'), C('lL', 'lL'), C(';:', 'ů"'), C('\'"', '§!'), K('Return', 'Enter ⏎', 2.25, 'wide')],
  [M('shift', '⇧ Shift', 2.25), C('zZ', 'yY'), C('xX', 'xX'), C('cC', 'cC'), C('vV', 'vV'), C('bB', 'bB'), C('nN', 'nN'), C('mM', 'mM'), C(',<', ',?'), C('.>', '.:'), C('/?', '-_'), M('shift', '⇧ Shift', 2.75)],
  [M('ctrl', 'Ctrl', 1.5), M('meta', 'Win', 1.25), M('alt', 'Alt', 1.25), { t: 'space', label: '', w: 7 }, M('alt', 'Alt', 1.25), K('Apps', '☰', 1.25), M('ctrl', 'Ctrl', 1.5)],
];
// navigation block: [key, column, row]
const NAV = [
  [K('Snapshot', 'PrtSc'), 1, 1], [K('Scroll', 'ScrLk'), 2, 1], [K('Pause', 'Pause'), 3, 1],
  [K('Insert', 'Ins'), 1, 2], [K('Home', 'Home'), 2, 2], [K('PageUp', 'PgUp'), 3, 2],
  [K('Delete', 'Del'), 1, 3], [K('End', 'End'), 2, 3], [K('PageDown', 'PgDn'), 3, 3],
  [K('UpArrow', '↑'), 2, 5],
  [K('LeftArrow', '←'), 1, 6], [K('DownArrow', '↓'), 2, 6], [K('RightArrow', '→'), 3, 6],
];
// numpad: [key, column, row, column span, row span]
const NUM = [
  [K('NumLock', 'Num'), 1, 2], [K('Divide', '/'), 2, 2], [K('Multiply', '*'), 3, 2], [K('Subtract', '−'), 4, 2],
  [K('Numpad7', '7'), 1, 3], [K('Numpad8', '8'), 2, 3], [K('Numpad9', '9'), 3, 3], [K('Add', '+'), 4, 3, 1, 2],
  [K('Numpad4', '4'), 1, 4], [K('Numpad5', '5'), 2, 4], [K('Numpad6', '6'), 3, 4],
  [K('Numpad1', '1'), 1, 5], [K('Numpad2', '2'), 2, 5], [K('Numpad3', '3'), 3, 5], [K('NumpadEnter', '⏎'), 4, 5, 1, 2],
  [K('Numpad0', '0'), 1, 6, 2, 1], [K('Decimal', ','), 3, 6],
];

const MOD_KEY = { shift: ControlKey.Shift, ctrl: ControlKey.Control, alt: ControlKey.Alt, meta: ControlKey.Meta };
// a "letter key": Shift gives the capital of the same letter (on the Czech number row ě/2 it doesn't)
const isLetterKey = (lo, up) => lo.toLowerCase() !== lo.toUpperCase() && up === lo.toUpperCase();
const kbdHtml = (keys) => keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('<i>+</i>');

const PREFS_KEY = 'rd.wc.keyboard';
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } };

export function createKeyboard({ s, mount, icon, onResize, focus, ime }) {
  const prefs = { layout: /^cs\b/i.test(navigator.language || '') ? 'cz' : 'en', view: 'full', ...loadPrefs() };
  const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode */ } };
  const mods = { shift: 0, ctrl: 0, alt: 0, meta: 0 }; // 0 off, 1 next key only, 2 locked
  let caps = false;

  const modList = (m) => Object.keys(MOD_KEY).filter((k) => m[k]).map((k) => MOD_KEY[k]);
  const chord = (ch, list) => {
    const ev = { chr: ch.charCodeAt(0), modifiers: list };
    s.key({ ...ev, down: true });
    s.key({ ...ev, down: false });
  };
  const ctrlV = () => {
    const go = () => chord('v', [ControlKey.Control]);
    if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then((t) => { if (t) s.sendClipboard(t); }).catch(() => {}).finally(() => setTimeout(go, 60));
    else go();
  };

  const SHORTCUTS = [
    ['Systém', [
      [['Win'], 'Start', () => s.pressKey(ControlKey.Meta)],
      [['Ctrl', 'Alt', 'Del'], 'Zabezpečení', () => s.ctrlAltDel()],
      [['Ctrl', 'Shift', 'Esc'], 'Správce úloh', () => s.pressKey(ControlKey.Escape, [ControlKey.Control, ControlKey.Shift])],
      [['Win', 'L'], 'Zamknout', () => s.lockScreen()],
      [['Win', 'D'], 'Plocha', () => chord('d', [ControlKey.Meta])],
      [['Win', 'E'], 'Průzkumník', () => chord('e', [ControlKey.Meta])],
      [['Win', 'R'], 'Spustit', () => chord('r', [ControlKey.Meta])],
      [['Alt', 'Tab'], 'Přepnout okno', () => s.pressKey(ControlKey.Tab, [ControlKey.Alt])],
      [['Alt', 'F4'], 'Zavřít okno', () => s.pressKey(ControlKey.F4, [ControlKey.Alt])],
      [['PrtSc'], 'Snímek obrazovky', () => s.pressKey(ControlKey.Snapshot)],
    ]],
    ['Úpravy', [
      [['Ctrl', 'A'], 'Vybrat vše', () => chord('a', [ControlKey.Control])],
      [['Ctrl', 'C'], 'Kopírovat', () => chord('c', [ControlKey.Control])],
      [['Ctrl', 'X'], 'Vyjmout', () => chord('x', [ControlKey.Control])],
      [['Ctrl', 'V'], 'Vložit', ctrlV],
      [['Ctrl', 'Z'], 'Zpět', () => chord('z', [ControlKey.Control])],
      [['Ctrl', 'Y'], 'Znovu', () => chord('y', [ControlKey.Control])],
      [['Ctrl', 'S'], 'Uložit', () => chord('s', [ControlKey.Control])],
      [['Ctrl', 'F'], 'Najít', () => chord('f', [ControlKey.Control])],
    ]],
    ['Okna a prohlížeč', [
      [['F5'], 'Obnovit', () => s.pressKey(ControlKey.F5)],
      [['F11'], 'Celá obrazovka', () => s.pressKey(ControlKey.F11)],
      [['Ctrl', 'T'], 'Nová karta', () => chord('t', [ControlKey.Control])],
      [['Ctrl', 'W'], 'Zavřít kartu', () => chord('w', [ControlKey.Control])],
      [['Ctrl', 'Tab'], 'Další karta', () => s.pressKey(ControlKey.Tab, [ControlKey.Control])],
      ...(window.matchMedia && matchMedia('(pointer: coarse)').matches ? [[['⌨'], 'Systémová klávesnice', () => ime && ime.focus(), true]] : []),
    ]],
  ];

  // every key gets an index into this list
  const all = [];
  const add = (def) => { all.push(def); return all.length - 1; };
  const keyBtn = (def, style = '') => {
    if (def.t === 'gap') return `<span class="wc-k-gap" style="grid-column:span ${def.w * 4}"></span>`;
    const i = add(def);
    const kind = def.t === 'mod' ? ` data-mod="${def.mod}"` : def.t === 'caps' ? ' data-caps' : '';
    return `<button type="button" class="wc-k ${def.t === 'key' ? 'fn' : ''} ${def.cls || ''} ${def.t === 'space' ? 'space' : ''}" data-ki="${i}"${kind} style="${style}">${def.t === 'char' ? '' : esc(def.label)}</button>`;
  };
  let shortcutIdx = [];
  const render = () => {
    all.length = 0;
    shortcutIdx = [];
    const main = MAIN.map((row, r) => row.map((d) => keyBtn(d, `grid-row:${r + 1};grid-column:span ${d.w * 4}`)).join('')).join('');
    const nav = NAV.map(([d, c, r]) => keyBtn(d, `grid-column:${c};grid-row:${r}`)).join('');
    const num = NUM.map(([d, c, r, cs = 1, rs = 1]) => keyBtn(d, `grid-column:${c} / span ${cs};grid-row:${r} / span ${rs}`)).join('');
    const strip = SHORTCUTS.map(([group, list]) => `<div class="wc-sc-group"><span class="wc-sc-title">${esc(group)}</span>${list.map(([keys, label, fn]) => {
      shortcutIdx.push(fn);
      return `<button type="button" class="wc-sc" data-sc="${shortcutIdx.length - 1}" title="${esc(keys.join('+'))}"><span class="wc-sc-keys no-i18n">${kbdHtml(keys)}</span><span class="wc-sc-label">${esc(label)}</span></button>`;
    }).join('')}</div>`).join('');
    mount.innerHTML = `<div class="wc-kbd-head">
        <strong>${icon('keyboard')} Klávesnice</strong>
        <div class="wc-seg" role="tablist"><button type="button" data-view="full" class="${prefs.view === 'full' ? 'on' : ''}">Celá klávesnice</button><button type="button" data-view="shortcuts" class="${prefs.view === 'shortcuts' ? 'on' : ''}">Jen zkratky</button></div>
        <label class="wc-kbd-layout" ${prefs.view === 'full' ? '' : 'hidden'}><span>Rozložení</span><select data-layout><option value="cz" ${prefs.layout === 'cz' ? 'selected' : ''}>České (QWERTZ)</option><option value="en" ${prefs.layout === 'en' ? 'selected' : ''}>Anglické (US)</option></select></label>
        <button type="button" class="wc-kbd-close" data-kclose title="Zavřít klávesnici">${icon('x')}</button>
      </div>
      <div class="wc-sc-strip">${strip}</div>
      <div class="wc-kbd-body no-i18n" ${prefs.view === 'full' ? '' : 'hidden'}>
        <div class="wc-kb-main">${main}</div><div class="wc-kb-nav">${nav}</div><div class="wc-kb-num">${num}</div>
      </div>`;
    bind();
    paint();
  };

  // labels that depend on Shift / Caps / layout, and the state of the modifier keys
  const paint = () => {
    mount.querySelectorAll('[data-ki]').forEach((b) => {
      const d = all[Number(b.dataset.ki)];
      if (d.t !== 'char') return;
      const [lo, up] = [...d[prefs.layout]];
      if (isLetterKey(lo, up)) b.innerHTML = `<span class="k1">${esc(!!mods.shift !== caps ? up : lo)}</span>`;
      else b.innerHTML = `<span class="k2">${esc(up)}</span><span class="k1">${esc(lo)}</span>`;
    });
    mount.querySelectorAll('[data-mod]').forEach((b) => {
      const v = mods[b.dataset.mod];
      b.classList.toggle('on', v > 0);
      b.classList.toggle('lock', v === 2);
      b.setAttribute('aria-pressed', String(v > 0));
    });
    const c = mount.querySelector('[data-caps]');
    if (c) { c.classList.toggle('on', caps); c.classList.toggle('lock', caps); }
  };

  const fire = (d, m) => {
    const list = modList(m);
    const combo = m.ctrl || m.alt || m.meta;
    if (d.t === 'key') return s.pressKey(ControlKey[d.name], list);
    if (d.t === 'space') return combo ? chord(' ', list) : s.typeText(' ');
    if (d.t === 'char') {
      const [lo, up] = [...d[prefs.layout]];
      if (combo) {
        if (m.ctrl && !m.alt && !m.meta && !m.shift && lo === 'v') return ctrlV();
        return chord(/^[a-z]$/.test(lo) ? lo : d.en[0], list); // Ctrl+1 on the Czech row sends Ctrl+1, not Ctrl++
      }
      return s.typeText(!!m.shift !== (isLetterKey(lo, up) && caps) ? up : lo);
    }
  };
  const releaseOnce = () => {
    let changed = false;
    for (const k of Object.keys(mods)) if (mods[k] === 1) { mods[k] = 0; changed = true; }
    if (changed) paint();
  };

  let repeat = null;
  const stopRepeat = () => { if (repeat) { clearTimeout(repeat.t); clearInterval(repeat.i); repeat = null; } };
  const bind = () => {
    mount.querySelectorAll('[data-ki]').forEach((b) => {
      const d = all[Number(b.dataset.ki)];
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); // keep the focus (and the physical keyboard) on the remote screen
        if (d.t === 'mod') { mods[d.mod] = (mods[d.mod] + 1) % 3; paint(); return; }
        if (d.t === 'caps') { caps = !caps; paint(); return; }
        const snap = { ...mods };
        fire(d, snap);
        releaseOnce();
        stopRepeat();
        b.setPointerCapture?.(e.pointerId);
        repeat = { t: setTimeout(() => { repeat.i = setInterval(() => fire(d, snap), 65); }, 450) };
      });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, stopRepeat);
    });
    mount.querySelectorAll('[data-sc]').forEach((b) => {
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.onclick = () => { shortcutIdx[Number(b.dataset.sc)](); if (!b.textContent.includes('⌨')) focus(); };
    });
    mount.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { prefs.view = b.dataset.view; savePrefs(); render(); onResize(); focus(); });
    mount.querySelector('[data-layout]').onchange = (e) => { prefs.layout = e.target.value; savePrefs(); paint(); focus(); };
    mount.querySelector('[data-kclose]').onclick = () => { close(); focus(); };
  };

  let built = false;
  const open = () => { if (!built) { render(); built = true; } mount.hidden = false; onResize(); };
  const close = () => { stopRepeat(); mount.hidden = true; onResize(); onToggle(false); };
  let onToggle = () => {};
  return {
    toggle() { if (mount.hidden) { open(); onToggle(true); } else close(); },
    close,
    onToggle(fn) { onToggle = fn; },
  };
}
