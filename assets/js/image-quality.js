/*
 * Image quality guard for the storefront.
 *
 * Every photo is shipped as AVIF variants: 100 / 400 / 800 / 1200 / 1600 / 2000w.
 * The browser chooses one using the `sizes` attribute. A placeholder such as
 * sizes="1px" makes it download the 100w file and upscale it, which is what
 * looks stretched and blurry on product cards. The HTML pages now carry real
 * responsive `sizes`; this script is a safety net for images injected later.
 */
(function (global) {
  'use strict';

  var MAX_DPR = 3; // keep retina quality without pulling unnecessary giant files
  var MIN_PX = 160;

  function desiredSize(img) {
    var box = img.getBoundingClientRect();
    var cssWidth = box.width || img.clientWidth || 0;
    if (!cssWidth) return null;
    var dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
    return Math.max(MIN_PX, Math.round(cssWidth * dpr)) + 'px';
  }

  function needsFix(img) {
    if (!img || img.nodeName !== 'IMG' || !img.hasAttribute('srcset')) return false;
    var value = (img.getAttribute('sizes') || '').trim();
    return !value || value === '1px' || value === 'auto';
  }

  function apply(img) {
    if (!needsFix(img)) return;
    var size = desiredSize(img);
    if (!size) return; // not laid out yet – the resize pass will catch it
    img.setAttribute('sizes', size);
    img.setAttribute('data-quality-fixed', '1');
  }

  function scan(root) {
    var list = (root || document).querySelectorAll('img[srcset]');
    for (var i = 0; i < list.length; i++) apply(list[i]);
  }

  function refresh() {
    var list = document.querySelectorAll('img[data-quality-fixed="1"]');
    for (var i = 0; i < list.length; i++) {
      var size = desiredSize(list[i]);
      if (size && list[i].getAttribute('sizes') !== size) {
        list[i].setAttribute('sizes', size);
      }
    }
  }

  function init() {
    scan(document);
    global.requestAnimationFrame(function () { scan(document); });

    var timer;
    global.addEventListener('resize', function () {
      global.clearTimeout(timer);
      timer = global.setTimeout(refresh, 150);
    }, { passive: true });

    if (global.MutationObserver) {
      var observer = new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          var nodes = records[i].addedNodes;
          for (var j = 0; j < nodes.length; j++) {
            var node = nodes[j];
            if (node.nodeType !== 1 || !node.querySelectorAll) { continue; }
            if (node.nodeName === 'IMG') { apply(node); }
            // Inspect only the inserted subtree, never the whole document.
            var added = node.querySelectorAll('img[srcset]');
            for (var k = 0; k < added.length; k++) { apply(added[k]); }
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
