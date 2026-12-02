/*
 * Hides prices/images/badges (see .admin-pending in assets/css/admin.css)
 * until admin.js confirms real data has been painted (admin.js removes this
 * class itself once applySite() has run with the first Firebase snapshot).
 * The setTimeout below is only a safety net so the page is never stuck
 * hidden if Firebase is unreachable.
 */
document.documentElement.classList.add('admin-pending');
window.setTimeout(function () {
  document.documentElement.classList.remove('admin-pending');
}, 5000);
