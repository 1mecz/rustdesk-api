// Runs in <head> before anything is drawn, so a dark page doesn't flash white first (see theme.js).
(function () {
  var s = null;
  try { s = localStorage.getItem('rd.theme'); } catch (e) { /* private mode */ }
  var dark = s === 'dark' || (s !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
