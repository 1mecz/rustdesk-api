// Light / dark look. Until someone picks one, it follows the system setting.
// theme-boot.js sets it before the page is drawn (no white flash); this module adds the switch button.
const KEY = 'rd.theme';
const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const currentTheme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
export function applyTheme() {
  const s = saved();
  document.documentElement.dataset.theme = s === 'dark' || s === 'light' ? s : (mq && mq.matches ? 'dark' : 'light');
  refresh();
}

const SUN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
const label = () => (currentTheme() === 'dark' ? 'Světlý režim' : 'Tmavý režim');

export function themeButton(cls = '') {
  return `<button type="button" class="theme-btn ${cls}" data-theme-toggle title="${label()}" aria-label="${label()}">${currentTheme() === 'dark' ? SUN : MOON}</button>`;
}
function refresh() {
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
    b.innerHTML = currentTheme() === 'dark' ? SUN : MOON;
    b.title = label();
    b.setAttribute('aria-label', label());
  });
}
export function bindThemeButton(root) {
  root.querySelectorAll('[data-theme-toggle]').forEach((b) => b.onclick = () => {
    try { localStorage.setItem(KEY, currentTheme() === 'dark' ? 'light' : 'dark'); } catch { /* private mode */ }
    applyTheme();
  });
}
if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (!saved()) applyTheme(); });
window.addEventListener('storage', (e) => { if (e.key === KEY) applyTheme(); }); // other open tabs follow
