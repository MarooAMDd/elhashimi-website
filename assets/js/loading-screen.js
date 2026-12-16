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
    // Confirmed = the first Firebase snapshot has been applied. The grace
    // period only releases the logo early when Firebase is too slow to
    // confirm in time and the catalog we already have is fully painted.
    var confirmed = window.STORE_BOOTED === true || elapsed >= 15000;
    var ready = complete && confirmed;
    readyStreak = ready ? readyStreak + 1 : 0;
    if (readyStreak >= 2) { finish(); return; }
    if (elapsed > 25000) { finish(); return; }
  }

  window.setInterval(check, 200);
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', check); }
  else { check(); }
})();
