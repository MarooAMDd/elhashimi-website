/*
 * Hides prices/images/badges (see .admin-pending in assets/css/admin.css)
 * until admin.js confirms real data has been painted (admin.js removes this
 * class itself once applySite() has run with the first Firebase snapshot).
 * The setTimeout below is only a safety net so the page is never stuck
 * hidden if Firebase is unreachable.
 */
document.documentElement.classList.add('admin-pending');
(function () {
  function reveal() { document.documentElement.classList.remove('admin-pending'); }
  window.__revealAdminPending = reveal;
  window.setTimeout(reveal, 2500);
  document.addEventListener('admin:applied', function () { window.setTimeout(reveal, 30); });
  document.addEventListener('DOMContentLoaded', function () {
    var tries = 0;
    (function wait() {
      if (window.STORE_READY && typeof window.STORE_READY.then === 'function') {
        window.STORE_READY.then(function () { window.setTimeout(reveal, 30); }, function () { reveal(); });
        return;
      }
      if (++tries < 160) { return window.setTimeout(wait, 25); }
      reveal();
    })();
  });
})();
