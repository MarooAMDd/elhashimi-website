/*
 * No blocking: show content immediately.
 * (Kept as a tiny no-op so existing script tags don't 404.)
 */
(function () {
  document.documentElement.classList.remove('admin-pending');
  window.__revealAdminPending = function () { document.documentElement.classList.remove('admin-pending'); };
})();
