/* Loads the admin panel only when needed to keep storefront pages fast. */
(function () {
  'use strict';
  if (window.__adminLoaderInstalled) return;
  window.__adminLoaderInstalled = true;

  var SRC = 'assets/js/admin.js?v=20261205a';
  var loading = false;
  var loaded = false;

  function load() {
    if (loaded || loading) return Promise.resolve();
    loading = true;
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = SRC;
      s.defer = true;
      s.onload = function () { loaded = true; loading = false; resolve(); };
      s.onerror = function () { loading = false; reject(new Error('admin load failed')); };
      document.body.appendChild(s);
    });
  }

  window.loadAdminPanel = load;

  function shouldAutoLoad() {
    try {
      var p = new URLSearchParams(location.search);
      if (p.get('admin') === '1' || p.get('admin') === 'true') return true;
      if (location.hash === '#admin') return true;
      if (sessionStorage.getItem('app_admin_auth') === '1') return true;
      // Product detail pages need admin data (overrides/custom products).
      if (document.getElementById('productDetail')) return true;
      if (p.get('product') || p.get('app_product')) return true;
    } catch (e) {}
    return false;
  }

  function makeFab() {
    if (document.querySelector('.ad-fab')) return null;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ad-fab';
    btn.title = 'لوحة إدارة المتجر';
    btn.setAttribute('aria-label', 'فتح لوحة إدارة المتجر');
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5 4.5 5.3v5.9c0 4.8 3.1 8.9 7.5 10.3 4.4-1.4 7.5-5.5 7.5-10.3V5.3L12 2.5Z"></path><path d="m9 12 2 2 4-5"></path></svg>';
    btn.addEventListener('click', function () {
      load().then(function () {
        // admin.js builds its own FAB/panel; remove placeholder and trigger real one
        var real = document.querySelectorAll('.ad-fab');
        var placeholder = btn;
        // If admin.js created a new fab, click it
        for (var i = 0; i < real.length; i++) {
          if (real[i] !== placeholder) {
            if (placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
            real[i].click();
            return;
          }
        }
        // fallback: if admin.js replaced behavior
        if (placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
      }).catch(function () {
        alert('تعذر تحميل لوحة الإدارة. حاول مرة أخرى.');
      });
    }, { once: true });
    document.body.appendChild(btn);
    return btn;
  }

  function boot() {
    if (shouldAutoLoad()) { load(); return; }
    if (document.body) makeFab();
    else document.addEventListener('DOMContentLoaded', makeFab);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
