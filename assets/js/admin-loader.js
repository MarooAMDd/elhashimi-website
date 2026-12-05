/* Admin panel loader. */
(function () {
  'use strict';
  if (window.__adminLoaderInstalled) return;
  window.__adminLoaderInstalled = true;

  var SRC = 'assets/js/admin.js?v=20261205f';
  var loaded = false;
  var loading = null;

  function load() {
    if (loaded) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = SRC;
      s.defer = true;
      s.onload = function () { loaded = true; resolve(); };
      s.onerror = function () { loading = null; reject(new Error('admin load failed')); };
      document.body.appendChild(s);
    });
    return loading;
  }

  window.loadAdminPanel = load;

  function openAdmin() {
    load().then(function () {
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        if (typeof window.__openAdminPanel === 'function') { window.__openAdminPanel(); clearInterval(t); return; }
        var panel = document.querySelector('.ad-panel');
        var fab = document.querySelector('.ad-fab');
        if (panel || fab) { if (fab) { fab.click(); } clearInterval(t); return; }
        if (tries > 40) { clearInterval(t); }
      }, 100);
    }).catch(function () {
      alert(' ⁄–—  Õ„Ì· ·ÊÕ… «·≈œ«—…. Õ«Ê· „—… √Œ—Ï.');
    });
  }

  window.openAdminPanel = openAdmin;

  function bindLinks() {
    document.querySelectorAll('[data-admin-open]').forEach(function (el) {
      if (el.__adminBound) return;
      el.__adminBound = true;
      el.addEventListener('click', function (e) { e.preventDefault(); openAdmin(); });
    });
  }

  function boot() {
    bindLinks();
    // Load admin.js on pages that need full admin rendering.
    // Skip checkout/cart/order flow pages to keep purchase fast.
    var path = (location.pathname || '').toLowerCase();
    var skip = /(^|\/)(checkout|cart|my-orders)\.html$/.test(path);
    if (!skip) { load(); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  document.addEventListener('DOMContentLoaded', bindLinks);
})();