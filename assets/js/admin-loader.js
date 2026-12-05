/* Admin panel loader (simple). Public content renders independently in app.js. */
(function () {
  'use strict';
  if (window.__adminLoaderInstalled) return;
  window.__adminLoaderInstalled = true;

  var SRC = 'assets/js/admin.js?v=20261205c';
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
      // admin.js creates the real panel/fab; click the real one if present.
      var fabs = document.querySelectorAll('.ad-fab');
      for (var i = 0; i < fabs.length; i++) {
        if (fabs[i] && fabs[i].__adminReal) { fabs[i].click(); return; }
      }
      // If admin.js replaced the placeholder, find any remaining fab it owns.
      var real = document.querySelector('.ad-fab');
      if (real && real !== window.__adminFabPlaceholder) { real.click(); return; }
      // Fallback: trigger the panel directly if exposed.
      if (typeof window.openAdminPanel === 'function') { window.openAdminPanel(); }
    }).catch(function () {
      alert('تعذر تحميل لوحة الإدارة. حاول مرة أخرى.');
    });
  }

  function makeFab() {
    if (document.querySelector('.ad-fab')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ad-fab';
    btn.id = 'ad-fab';
    btn.title = 'لوحة إدارة المتجر';
    btn.setAttribute('aria-label', 'فتح لوحة إدارة المتجر');
    btn.innerHTML = '<i class="fa-solid fa-shield-halved" aria-hidden="true"></i>';
    btn.addEventListener('click', openAdmin);
    window.__adminFabPlaceholder = btn;
    document.body.appendChild(btn);
  }

  function shouldAutoOpen() {
    try {
      var p = new URLSearchParams(location.search);
      if (p.get('admin') === '1' || p.get('admin') === 'true') return true;
      if (location.hash === '#admin') return true;
      if (sessionStorage.getItem('app_admin_auth') === '1') return true;
    } catch (e) {}
    return false;
  }

  function boot() {
    if (shouldAutoOpen()) { load(); return; }
    makeFab();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
