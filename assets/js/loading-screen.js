/*
 * Branded loading screen.
 *
 * The logo stays up while the Firebase product data has not been confirmed
 * yet — for first-time visitors (edge snapshot) and returning ones (local
 * cache) alike. It hides only after the first real Firebase snapshot has
 * been applied (STORE_BOOTED) AND the grids show every visible product
 * (two consecutive checks, so a grid mid re-render is never uncovered).
 *
 * Safety valves so nobody is trapped behind the logo when Firebase is
 * unreachable or extremely slow (its first snapshot can take minutes on
 * poor networks): fully rendered products are revealed after a grace
 * period, and everything is revealed at a hard cap. The live Firebase
 * listeners keep refreshing the data silently afterwards either way.
 *
 * Returning visitors paint from the local cache while the socket connects;
 * for them an edge-snapshot signature match counts as confirmation so the
 * logo lifts in ~1-2s instead of waiting for the socket or the grace cap.
 */
(function () {
  'use strict';
  var screen = document.getElementById('loadScreen');
  if (!screen) { return; }

  var started = Date.now();
  var readyStreak = 0;
  var done = false;

  function visibleProducts() {
    var products = (window.StoreState && window.StoreState.get('app_admin_products', {})) || {};
    var count = 0;
    Object.keys(products).forEach(function (key) {
      var product = products[key];
      if (product && typeof product === 'object' && !product.hidden &&
          // Promo items render only in the top offers strip, never in the
          // homepage product tabs — counting them here would make "complete"
          // unreachable and hold the logo until the 10s hard cap.
          !(product.promo === true || product.promo === 1 || product.promo === '1') &&
          (product._created === true || product.name || product.price != null || product.category)) {
        count += 1;
      }
    });
    return count;
  }

  function renderedProducts() {
    var keys = {};
    Array.prototype.forEach.call(
      document.querySelectorAll('.product-grid .product-card[data-key], #productGrid .product-card[data-key], #favGrid .product-card[data-key]'),
      function (card) {
        var key = card.getAttribute('data-key');
        if (key && key !== '__template__') { keys[key] = 1; }
      }
    );
    return Object.keys(keys).length;
  }

  function finish() {
    if (done) { return; }
    done = true;
    screen.classList.add('is-done');
    window.setTimeout(function () {
      if (screen.parentNode) { screen.parentNode.removeChild(screen); }
    }, 550);
  }

  var snapshotStarted = false;
  function snapshotSignature(products, categories, variants, settings) {
    var p = Object.keys(products || {}).sort().map(function (k) {
      var x = products[k] || {};
      // Image is deliberately not part of the signature: the light snapshot
      // serves photos as URLs while the local cache holds the full data URL,
      // and both must compare equal (an image-only change still reaches the
      // visitor through the live listener).
      return k + '|' + (x.name || '') + '|' + (x.price != null ? x.price : '') + '|' + (x.hidden ? 1 : 0) + '|' + String(x.description || '').length;
    }).join(';');
    var c = (Array.isArray(categories) ? categories : []).map(function (x) { return x && x.name; }).join(',');
    var v = Object.keys(variants || {}).sort().map(function (k) { return k + ':' + Object.keys(variants[k] || {}).length; }).join(';');
    var s = (settings && settings.title || '') + '|' + (settings && settings.whatsapp || '');
    return p + '##' + c + '##' + v + '##' + s;
  }
  function trySnapshotConfirm() {
    if (snapshotStarted || typeof fetch !== 'function') { return; }
    snapshotStarted = true;
    fetch('api/store-snapshot?images=url', { cache: 'no-store' })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (payload) {
        if (!payload || !payload.docs || !payload.docs.app_admin_products) { return; }
        var parse = function (v) { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return null; } };
        var sp = parse(payload.docs.app_admin_products.value) || {};
        var sc = parse(payload.docs.app_admin_categories && payload.docs.app_admin_categories.value) || [];
        var sv = parse(payload.docs.app_admin_variants && payload.docs.app_admin_variants.value) || {};
        var ss = parse(payload.docs.app_admin_settings && payload.docs.app_admin_settings.value) || {};
        var curP = (window.StoreState && window.StoreState.get('app_admin_products', {})) || {};
        var curC = (window.StoreState && window.StoreState.get('app_admin_categories', [])) || [];
        var curV = (window.StoreState && window.StoreState.get('app_admin_variants', {})) || {};
        var curS = (window.StoreState && window.StoreState.get('app_admin_settings', {})) || {};
        if (snapshotSignature(sp, sc, sv, ss) === snapshotSignature(curP, curC, curV, curS)) {
          window.STORE_SNAPSHOT_CONFIRMED = true;
        }
      })
      .catch(function () { /* socket/grace fallbacks still apply */ });
  }

  function check() {
    if (done) { return; }
    // Admin login gate or panel opened: never keep covering them.
    if (document.querySelector('.ad-backdrop:not([hidden]), .ad-panel:not([hidden])')) { finish(); return; }
    var elapsed = Date.now() - started;
    var expected = visibleProducts();
    var rendered = renderedProducts();
    // scope="all": every visible product must be on screen (homepage).
    // scope="any": the grid only has to be painted (shop, where filters can
    // legitimately show a subset).
    var scope = screen.getAttribute('data-scope') || 'all';
    var complete = scope === 'any' ? rendered > 0 : (expected === 0 || rendered >= expected);
    if (complete && elapsed > 2000 && !window.STORE_BOOTED && !window.STORE_SNAPSHOT_CONFIRMED) { trySnapshotConfirm(); }
    // Confirmed = the first Firebase snapshot has been applied. The grace
    // period only releases the logo early when Firebase is too slow to
    // confirm in time and the catalog we already have is fully painted.
    var confirmed = window.STORE_BOOTED === true || window.STORE_SNAPSHOT_CONFIRMED === true || elapsed >= 6000;
    var ready = complete && confirmed;
    readyStreak = ready ? readyStreak + 1 : 0;
    if (readyStreak >= 2) { finish(); return; }
    if (elapsed > 10000) { finish(); return; }
  }

  window.setInterval(check, 200);
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', check); }
  else { check(); }
})();
