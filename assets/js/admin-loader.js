/* Admin panel loader. */
(function () {
  'use strict';
  if (window.__adminLoaderInstalled) return;
  window.__adminLoaderInstalled = true;

  var SRC = 'assets/js/admin.js?v=20261216f';
  var DESC_SRC = 'assets/js/product-description.js?v=20261216b';
  var loaded = false;
  var loading = null;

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
      alert('تعذّر فتح لوحة الإدارة. حاول مرة أخرى.');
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
      var isReload = false;
      try {
        var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
        isReload = !!(nav && nav.type === 'reload') || (performance.navigation && performance.navigation.type === 1);
      } catch (e) {}
      if (!isReload) { try { sessionStorage.removeItem('app_admin_auth'); sessionStorage.removeItem('app_admin_panel_open'); } catch(e) {} }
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