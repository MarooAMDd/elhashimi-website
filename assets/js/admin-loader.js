/* Admin panel loader. */
(function () {
  'use strict';
  if (window.__adminLoaderInstalled) return;
  window.__adminLoaderInstalled = true;

  var SRC = 'assets/js/admin.js?v=20261225a';
  var CSS_SRC = 'assets/css/admin.css?v=20261226a';
  var DESC_SRC = 'assets/js/product-description.js?v=20261216b';
  var loaded = false;
  var loading = null;

  function loadCSS() {
    return new Promise(function (resolve) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = CSS_SRC;
      link.onload = resolve;
      link.onerror = resolve; // don't block admin.js if CSS fails
      document.head.appendChild(link);
    });
  }

  function load() {
    if (loaded) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      function appendAdmin() {
        var s = document.createElement('script');
        s.src = SRC;
        s.defer = true;
        s.onload = function () { loaded = true; resolve(); };
        s.onerror = function () { loading = null; reject(new Error('admin load failed')); };
        document.body.appendChild(s);
      }
      // The description renderer is needed by the product form preview and
      // the product detail overrides; load it once alongside the panel.
      if (window.ProductDescription) { appendAdmin(); return; }
      var d = document.createElement('script');
      d.src = DESC_SRC;
      d.onload = appendAdmin;
      d.onerror = appendAdmin;
      document.body.appendChild(d);
    });
    return loading;
  }

  function loadAll() {
    return loadCSS().then(load);
  }

  window.loadAdminPanel = loadAll;

  function openAdmin() {
    loadAll().then(function () {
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
      if (window.showToast) { window.showToast('\u062a\u0639\u0630\u0631 \u0641\u062a\u062d \u0644\u0648\u062d\u0629 \u0627\u0644\u0625\u062f\u0627\u0631\u0629. \u062d\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062e\u0631\u0649.'); }
      else { console.error('admin panel failed to open'); }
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
    var forceOpen = false;
    try {
      var p = new URLSearchParams(location.search);
      forceOpen = (p.get('admin') === '1' || p.get('admin') === 'true' || location.hash === '#admin');
    } catch (e) {}
    if (forceOpen) {
      // Keep a live login session: after closing with X, returning via
      // ?admin=1 reopens the panel without a password. Only the panel's
      // خروج button signs out (and clears the session).
      openAdmin();
      return;
    }

    // The panel script is intentionally loaded only when the admin asks for it
    // (footer link / ?admin=1). Loading 160 KB on every visitor page was pure
    // waste because normal visitors never open the panel.
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  document.addEventListener('DOMContentLoaded', bindLinks);
})();