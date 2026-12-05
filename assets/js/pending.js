/*
 * No blocking: show content immediately.
 * Also force-refresh old cached pages once when build changes.
 */
(function () {
  document.documentElement.classList.remove('admin-pending');
  window.__revealAdminPending = function () { document.documentElement.classList.remove('admin-pending'); };
  try {
    var BUILD = '20261206a';
    var KEY = 'site_build_id';
    var prev = localStorage.getItem(KEY);
    if (prev !== BUILD) {
      localStorage.setItem(KEY, BUILD);
      if (prev && !sessionStorage.getItem('site_build_reloaded')) {
        sessionStorage.setItem('site_build_reloaded', '1');
        var url = new URL(location.href);
        url.searchParams.set('_v', BUILD);
        location.replace(url.toString());
        return;
      }
    } else {
      sessionStorage.removeItem('site_build_reloaded');
      if (location.search.indexOf('_v=') !== -1) {
        var clean = new URL(location.href);
        clean.searchParams.delete('_v');
        history.replaceState(null, '', clean.toString());
      }
    }
  } catch (e) {}
})();
