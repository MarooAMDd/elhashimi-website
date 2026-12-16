/*
 * Branded loading screen.
 *
 * Hides the overlay only after the storefront product grids show every
 * visible product from the store state (two consecutive checks, so a grid
 * that is mid re-render is never uncovered). Falls back to a timeout so a
 * network problem can never leave the visitor stuck behind the logo.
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
    var ready = scope === 'any' ? rendered > 0 : (expected > 0 && rendered >= expected);
    readyStreak = ready ? readyStreak + 1 : 0;
    if (readyStreak >= 2) { finish(); return; }
    if (elapsed > 20000) { finish(); return; }
    // Nothing in the catalog: don't hold the page hostage once the store
    // has had time to answer.
    if (elapsed > 8000 && expected === 0) { finish(); }
  }

  window.setInterval(check, 200);
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', check); }
  else { check(); }
})();
