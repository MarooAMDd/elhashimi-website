/* Admin panel loader. */
(function () {
  'use strict';
  if (window.__adminLoaderInstalled) return;
  window.__adminLoaderInstalled = true;

  var SRC = 'assets/js/admin.js?v=20261206i';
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
      alert('���� ����� ���� �������. ���� ��� ����.');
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

    var path = (location.pathname || '').toLowerCase();
    var skip = /(^|\/)(checkout|cart|my-orders)\.html$/.test(path);
    if (skip) return;
    // Load admin.js in background (idle) so browsing stays fast.
    var run = function(){ load().catch(function(){}); };
    if ('requestIdleCallback' in window) { window.requestIdleCallback(run, { timeout: 1500 }); }
    else { setTimeout(run, 800); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  document.addEventListener('DOMContentLoaded', bindLinks);
})();