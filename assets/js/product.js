// Product detail: gallery, package selector, quantity, add-to-cart.
// Server-marked variants paint immediately; a data-store list replaces them if available.
document.addEventListener('DOMContentLoaded', function () {
    var root = document.getElementById('productDetail');
    if (!root) { return; }

    // Paint from the cached snapshot immediately so the product never waits
    // for the network. Without a cache we still wait for the first snapshot so
    // the page never paints placeholder data.
    function boot() {

    // A product created in the admin panel has no HTML page of its own. Its
    // card links to a real product page with ?product=<key>; repaint that
    // shell with the saved product before anything else reads its data.
    var requestedKey = '';
    try {
        var params = new URLSearchParams(window.location.search);
        requestedKey = params.get('product') || params.get('app_product') || '';
    } catch (error) { requestedKey = ''; }
    if (!requestedKey) { requestedKey = root.getAttribute('data-product-key') || ''; }
    if (requestedKey && window.adminProductState && window.adminApplyCustomDetail) {
        var requested = window.adminProductState(requestedKey);
        if (requested && requested.product && requested.product._created) {
            window.adminApplyCustomDetail(root, requested.product);
        }
    }

    var productName = root.getAttribute('data-product-name') || 'منتج';
    var productKey = root.getAttribute('data-product-key') || '';
    var customCreated = root.getAttribute('data-product-custom-created') === '1';

    // Read saved admin values synchronously, before anything is painted from
    // the original HTML. This is the same data applySite() uses later.
    var adminState = window.adminProductState ? window.adminProductState(productKey) : null;
    var adminVariants = adminState ? adminState.variants : [];
    var adminOverrides = adminState ? adminState.overrides : {};
    var BLANK_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

    function customImage(value) {
      return window.adminIsUploadedRef
        ? window.adminIsUploadedRef(value)
        : /^(?:idb:|data:)/.test(String(value || ''));
    }

    // Variant rows point at -normal.jpg while the gallery uses responsive
    // AVIF files. They are the same photo, so keep the sharper AVIF srcset.
    function samePhoto(a, b) {
        function key(s) {
            return String(s || '').replace(/^(?:\.\.\/|\.\/)+/, '')
                .replace(/-(?:normal|\d+)\.(?:avif|webp|jpe?g|png)$/i, '')
                .replace(/\.(?:avif|webp|jpe?g|png)$/i, '');
        }
        return key(a) === key(b);
    }

    function money(n) {
      return String(window.formatMoney ? window.formatMoney(n) : n).replace(/\.00\b/, '');
    }

    var SIZES = ['1 كجم', '500 جم', '250 جم'];
    var PACKS = ['زجاج', 'بلاستيك'];
    function sizeRank(size) { var i = SIZES.indexOf(size || ''); return i === -1 ? 99 : i; }
    function packRank(pack) { var i = PACKS.indexOf(pack || ''); return i === -1 ? 99 : i; }

    /* ---------- Gallery ---------- */
    var mainImg = document.getElementById('pdMainImage');
    var mainBtn = document.getElementById('pdMainBtn');

    function wireThumbs() {
        var strip = root.querySelector('.pd-thumbs');
        if (!strip || !mainImg) { return; }
        // Delegated so thumbs added later by the admin panel work too.
        strip.addEventListener('click', function (event) {
            var t = event.target.closest('.pd-thumb');
            if (!t) { return; }
            var src = t.getAttribute('data-src');
            if (!src || !mainImg) { return; }
            if (window.adminImageResolver) {
                var custom = customImage(src);
                if (custom) {
                    mainImg.removeAttribute('srcset');
                    mainImg.src = BLANK_IMAGE; // never show the old photo while decoding
                }
                window.adminImageResolver(src, function (url) {
                    if (!url) { return; }
                    if (!custom && samePhoto(url, mainImg.getAttribute('src'))) { return; }
                    if (!custom) { mainImg.removeAttribute('srcset'); }
                    mainImg.src = url;
                });
            } else {
                mainImg.src = src;
            }
            Array.prototype.forEach.call(strip.querySelectorAll('.pd-thumb'), function (x) {
                x.classList.remove('is-active');
            });
            t.classList.add('is-active');
        });
    }
    wireThumbs();

    // Saved sub-images must be on the thumbs before the first paint, so the
    // original extra photos never flash when opening an edited product.
    (function applyAdminGallery() {
        var list = (adminState && adminState.gallery) ? adminState.gallery : [];
        var hasOverride = !!(adminState && adminState.galleryOverride);
        var strip = root.querySelector('.pd-thumbs');
        if (!strip || (!list.length && !hasOverride)) { return; }
        var thumbs = Array.prototype.slice.call(strip.querySelectorAll('.pd-thumb'));
        thumbs.forEach(function (btn, i) { btn.hidden = i > list.length; });
        if (!list.length) { return; } // saved with zero sub-images
        list.forEach(function (ref, i) {
            var pos = i + 1; // thumb 0 is the main photo; edit sub-images only
            var btn = thumbs[pos];
            if (!btn) {
                btn = thumbs[0] ? thumbs[0].cloneNode(true) : document.createElement('button');
                btn.type = 'button';
                btn.className = 'pd-thumb';
                btn.classList.remove('is-active');
                strip.appendChild(btn);
                thumbs[pos] = btn;
            }
            btn.setAttribute('data-src', ref);
            btn.classList.remove('is-active');
            var img = btn.querySelector('img');
            if (!img) { img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; btn.appendChild(img); }
            img.removeAttribute('srcset');
            img.removeAttribute('data-sizes-auto');
            if (window.adminImageResolver) {
                window.adminImageResolver(ref, function (url) { if (url) { img.src = url; } });
            } else { img.src = ref; }
        });
        thumbs.forEach(function (btn, i) { if (i > list.length) { btn.hidden = true; } });
    })();

    if (mainBtn && mainImg) {
        mainBtn.addEventListener('click', function () {
            if (typeof window.openLightbox === 'function') { window.openLightbox(mainImg.src); }
        });
    }

    /* ---------- Quantity ---------- */
    var qty = 1;
    var qtyVal = document.getElementById('qtyValue');
    var summaryLine = document.getElementById('orderSummaryLine');
    var selected = null;

    function updateSummary() {
        if (!summaryLine) { return; }
        if (!selected) {
            summaryLine.textContent = 'اختر العبوة والكمية لعرض ملخص الطلب.';
            return;
        }
        // shortest: qty × size/packaging = total (no price duplication)
        var sizePack = (selected.size || '') + (selected.packaging ? ' ' + selected.packaging : '');
        summaryLine.textContent = qty + ' × ' + sizePack + ' = ' + money(selected.price * qty);
    }

    function setQty(n) {
        var next = Math.round(Number(n));
        if (!next || next < 1) { next = 1; }
        if (next > 99) { next = 99; }
        qty = next;
        if (qtyVal) { qtyVal.textContent = String(qty); }
        updateSummary();
    }
    var inc = document.getElementById('qtyPlus');
    var dec = document.getElementById('qtyMinus');
    if (inc) { inc.addEventListener('click', function () { setQty(qty + 1); }); }
    if (dec) { dec.addEventListener('click', function () { setQty(qty - 1); }); }

    /* ---------- Packages (variants) ---------- */
    var variantList = document.getElementById('variantList');
    var priceEl = document.getElementById('pdPrice');
    var hintEl = document.getElementById('variantHint');
    var orderCard = document.getElementById('orderCard');

    var variants = [];

    // One listener for all package buttons survives re-paints.
    if (variantList) {
        variantList.addEventListener('click', function (event) {
            var btn = event.target.closest('.variant-opt');
            if (btn && !btn.disabled) { selectVariant(btn); }
        });
    }

    function selectVariant(btn) {
        variants.forEach(function (v) { v.classList.remove('is-active'); });
        btn.classList.add('is-active');
        selected = {
            uid: btn.getAttribute('data-uid') || productKey,
            key: productKey,
            name: btn.getAttribute('data-name') || productName,
            price: Number(btn.getAttribute('data-price')) || 0,
            oldPrice: Number(btn.getAttribute('data-old-price')) || 0,
            image: btn.getAttribute('data-image') || '',
            size: btn.getAttribute('data-size') || '',
            packaging: btn.getAttribute('data-packaging') || ''
        };
        if (priceEl) { priceEl.textContent = money(selected.price); }
        if (selected.image && mainImg) {
          var imageValue = selected.image;
          if (window.adminImageResolver) {
            // Keep responsive candidates when the package image matches the
            // one already on screen; otherwise swap srcset for the new image.
            var custom = customImage(imageValue);
            if (custom) {
              mainImg.removeAttribute('srcset');
              mainImg.src = BLANK_IMAGE;
            }
            window.adminImageResolver(imageValue, function (url) {
              if (!url) { return; }
              if (!custom && samePhoto(url, mainImg.getAttribute('src'))) { return; }
              if (!custom) { mainImg.removeAttribute('srcset'); }
              mainImg.src = url;
            });
          } else {
            mainImg.src = imageValue;
          }
        }
        updateSummary();
    }

    function wireVariantButtons(list) {
        variants = list;
        var enabled = list.filter(function (b) { return !b.disabled; });

        if (!list.length) {
            var basePrice = Number(root.getAttribute('data-product-price')) || 0;
            if (basePrice > 0) {
                selected = {
                    uid: root.getAttribute('data-product-uid') || productKey,
                    key: productKey,
                    name: productName,
                    price: basePrice,
                    oldPrice: 0,
                    image: root.getAttribute('data-product-image') || (mainImg ? mainImg.src : ''),
                    size: '',
                    packaging: ''
                };
                updateSummary();
            } else {
                if (hintEl) { hintEl.classList.remove('is-hidden'); }
                if (orderCard) { orderCard.classList.add('is-hidden'); }
            }
            return;
        }
        if (!enabled.length) {
            if (hintEl) { hintEl.classList.remove('is-hidden'); }
            if (orderCard) { orderCard.classList.add('is-hidden'); }
            return;
        }
        if (hintEl) { hintEl.classList.add('is-hidden'); }
        if (orderCard) { orderCard.classList.remove('is-hidden'); }
        var keepBtn = null;
        if (selected) {
            enabled.forEach(function (b) {
                if (!keepBtn && b.getAttribute('data-size') === selected.size && b.getAttribute('data-packaging') === selected.packaging) {
                    keepBtn = b;
                }
            });
        }
        selectVariant(keepBtn || enabled[0]);
    }

    function dedupeSortButtons(list) {
        var best = {};
        var order = [];
        list.forEach(function (btn) {
            var combo = (btn.getAttribute('data-size') || '') + '|' + (btn.getAttribute('data-packaging') || '');
            if (order.indexOf(combo) === -1) { order.push(combo); }
            var cur = best[combo];
            if (!cur) { best[combo] = btn; return; }
            var bAvail = !btn.disabled;
            var cAvail = !cur.disabled;
            if (bAvail && !cAvail) { best[combo] = btn; }
        });
        var out = order.map(function (k) { return best[k]; });
        out.sort(function (a, b) {
            var sr = sizeRank(a.getAttribute('data-size')) - sizeRank(b.getAttribute('data-size'));
            if (sr !== 0) { return sr; }
            return packRank(a.getAttribute('data-packaging')) - packRank(b.getAttribute('data-packaging'));
        });
        return out;
    }

    function buildButton(d, uid) {
        var avail = d.available !== false;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'variant-opt' + (avail ? '' : ' is-out');

        var size = d.size || '';
        var pack = d.packaging || '';
        var label = productName + (size ? ' — ' + size : '') + (pack ? ' ' + pack : '');
        var price = Number(d.price) || 0;
        var oldPrice = Number(d.oldPrice) || 0;

        btn.setAttribute('data-uid', uid || '');
        btn.setAttribute('data-price', String(price));
        btn.setAttribute('data-old-price', String(oldPrice));
        btn.setAttribute('data-name', d.name || label);
        btn.setAttribute('data-image', d.image || '');
        btn.setAttribute('data-size', size);
        btn.setAttribute('data-packaging', pack);
        if (!avail) { btn.disabled = true; }

        var sizeEl = document.createElement('span');
        sizeEl.className = 'variant-size';
        sizeEl.textContent = size;

        var packEl = document.createElement('span');
        packEl.className = 'variant-pack';
        packEl.textContent = pack;

        var priceWrap = document.createElement('span');
        priceWrap.className = 'variant-price';
        if (oldPrice > price && price > 0) {
            var oldEl = document.createElement('s');
            oldEl.className = 'price-old';
            oldEl.textContent = money(oldPrice);
            priceWrap.appendChild(oldEl);
            priceWrap.appendChild(document.createTextNode(' '));
        }
        var nowEl = document.createElement('span');
        nowEl.setAttribute('data-mc-price', String(price));
        nowEl.textContent = money(price);
        priceWrap.appendChild(nowEl);

        btn.appendChild(sizeEl);
        btn.appendChild(packEl);
        btn.appendChild(priceWrap);

        if (!avail) {
            var outEl = document.createElement('span');
            outEl.className = 'variant-out';
            outEl.textContent = 'نفدت';
            btn.appendChild(outEl);
        }
        return btn;
    }

    function paint(list) {
        if (variantList) {
            variantList.innerHTML = '';
            list.forEach(function (b) { variantList.appendChild(b); });
        }
        wireVariantButtons(list);
    }

    var packagesPainted = false;

    function renderFromServer() {
        var serverBtns = Array.prototype.slice.call(root.querySelectorAll('.variant-opt'));
        if (!serverBtns.length) { paint([]); return; }
        paint(dedupeSortButtons(serverBtns));
        packagesPainted = true;
    }

    // STORE_DATA already carries the full package list. Painting from it (with
    // saved edits merged in) avoids ever showing the original template prices.
    function renderFromAdmin() {
        if (!adminVariants.length) { return false; }
        paint(dedupeSortButtons(adminVariants.map(function (v) {
            return buildButton(v, v.uid);
        })));
        packagesPainted = true;
        return true;
    }

    function fetchVariantPage(p, acc) {
        return window.DataSystem.list('product_variants', { limit: 50, page: p }).then(function (r) {
            if (!r || !r.success) { return acc; }
            (r.keys || []).forEach(function (row) {
                var d = {};
                try { d = JSON.parse(row.data_json) || {}; } catch (e) { d = {}; }
                acc.push({ uid: row.unique_id_txt || '', data: d });
            });
            if (r.pagination && r.pagination.pagesLeft > 0) { return fetchVariantPage(p + 1, acc); }
            return acc;
        }).catch(function () { return acc; });
    }

    function fetchAllVariants() {
        if (!window.DataSystem) { return Promise.resolve(null); }
        return fetchVariantPage(1, []);
    }

    function renderFromData(items) {
        if (!items || !items.length) { return; }
        var list = dedupeSortButtons(items.map(function (it) { return buildButton(it.data, it.uid); }));
        paint(list);
        packagesPainted = true;
    }

    function loadPackages() {
        if (!window.DataSystem || typeof window.DataSystem.list !== 'function') {
            return Promise.resolve(false);
        }
        return fetchAllVariants().then(function (all) {
            if (!all || !productKey) { return false; }
            var mine = all.filter(function (v) { return v.data.product === productKey; });
            if (!mine.length) { return false; }
            if (adminVariants.length) {
                // A future backend must never overwrite saved admin prices.
                var byUid = {};
                adminVariants.forEach(function (v) { byUid[v.uid] = v; });
                mine = mine.map(function (it) {
                    return { uid: it.uid, data: Object.assign({}, it.data, byUid[it.uid] || {}) };
                });
            }
            renderFromData(mine);
            return true;
        });
    }

    // Apply saved values to the page before the first package paint.
    if (adminOverrides.name) {
        productName = adminOverrides.name;
        root.setAttribute('data-product-name', productName);
    }
    // Without the admin panel script (it is lazy-loaded now), the product page
    // still has to paint the real name/category/description from Firebase.
    var titleEl = root.querySelector('.pd-title');
    if (titleEl && (adminOverrides.name || productName)) { titleEl.textContent = adminOverrides.name || productName; }
    var catEl = root.querySelector('.product-cat');
    if (catEl && adminOverrides.category) { catEl.textContent = adminOverrides.category; }
    var shortEl = root.querySelector('.pd-short');
    if (shortEl && (adminOverrides.short || adminOverrides.description)) {
        shortEl.textContent = adminOverrides.short || adminOverrides.description;
    }
    var descEl = root.querySelector('.pd-panel[data-panel="desc"] .prose');
    if (descEl && (adminOverrides.description || adminOverrides.short)) {
        descEl.textContent = adminOverrides.description || adminOverrides.short;
    }
    var breadcrumbEl = document.getElementById('pdBreadcrumbName') || root.querySelector('.breadcrumb span:last-child');
    if (breadcrumbEl && (adminOverrides.name || productName)) { breadcrumbEl.textContent = adminOverrides.name || productName; }
    var commentsTitle = document.querySelector('#productComments .section-head .section-title');
    if (commentsTitle && (adminOverrides.name || productName)) { commentsTitle.textContent = 'تعليقات على ' + (adminOverrides.name || productName); }
    if (adminOverrides.price != null && adminOverrides.price !== '') {
        root.setAttribute('data-product-price', String(adminOverrides.price));
        if (priceEl) { priceEl.textContent = money(adminOverrides.price); }
    }
    if (adminOverrides.image && mainImg) {
        var uploadedImage = customImage(adminOverrides.image);
        if (uploadedImage) {
            mainImg.removeAttribute('srcset');
            mainImg.src = BLANK_IMAGE;
        }
        if (window.adminImageResolver) {
            window.adminImageResolver(adminOverrides.image, function (url) {
                if (!url) { return; }
                if (!uploadedImage && samePhoto(url, mainImg.getAttribute('src'))) { return; }
                if (!uploadedImage) { mainImg.removeAttribute('srcset'); }
                mainImg.src = url;
            });
        } else {
            mainImg.src = adminOverrides.image;
        }
        var mainThumb = root.querySelector('.pd-thumb');
        if (mainThumb) {
            mainThumb.setAttribute('data-src', adminOverrides.image);
            var thumbImg = mainThumb.querySelector('img');
            if (!thumbImg) { thumbImg = document.createElement('img'); thumbImg.alt = ''; mainThumb.appendChild(thumbImg); }
            thumbImg.removeAttribute('srcset');
            thumbImg.removeAttribute('data-sizes-auto');
            if (window.adminImageResolver) {
                window.adminImageResolver(adminOverrides.image, function (url) { if (url) { thumbImg.src = url; } });
            } else { thumbImg.src = adminOverrides.image; }
        }
    }

    // A newly added product with no package rows must not inherit the shell
    // page's original packages; it sells at its own base price instead.
    if (customCreated && !adminVariants.length && variantList) { variantList.innerHTML = ''; }
    if (!renderFromAdmin()) { renderFromServer(); }
    // The real product (title, category, packages, price) is painted now,
    // so the skeleton guard can be released in the same frame.
    document.documentElement.classList.remove('pd-pending');
    loadPackages();

    /* ---------- Hooks used by the admin panel ---------- */
    // Rebuild the package buttons from admin-managed data and reselect one so
    // the displayed price and the cart payload both use the edited prices.
    window.adminRefreshVariants = function (list) {
        if (!variantList || !Array.isArray(list)) { return; }
        // Sort exactly like the first paint so package order (and the shown
        // price) never changes when the fresh Firebase snapshot arrives.
        paint(dedupeSortButtons(list.map(function (d) { return buildButton(d, d.uid); })));
        packagesPainted = true;
    };

    // Products without packages use the base price directly.
    window.adminSetBasePrice = function (price) {
        var n = Number(price) || 0;
        if (selected) { selected.price = n; }
        if (priceEl) { priceEl.textContent = money(n); }
        updateSummary();
    };

    /* ---------- Add to cart ---------- */
    var addBtn = document.getElementById('addToCartBtn');
    if (addBtn) {
        addBtn.addEventListener('click', function () {
            if (!selected) {
                if (window.showToast) { window.showToast('اختر العبوة أولاً', 'error'); }
                return;
            }
            window.addToCart(selected, qty);
            if (window.showToast) { window.showToast('أُضيف إلى السلة'); }
        });
    }

    /* ---------- Cart drawer shortcut ---------- */
    // The drawer button must add the chosen package first. Otherwise it opens
    // an empty basket and the visitor never reaches the customer-details form.
    var cartToggle = root.querySelector('[data-cart-toggle]');
    if (cartToggle) {
      cartToggle.addEventListener('click', function () {
        if (!selected || !window.addToCart || !window.readCart) { return; }
        var list = window.readCart();
        var exists = false;
        for (var i = 0; i < list.length; i += 1) {
          if (list[i].uid === selected.uid) { exists = true; break; }
        }
        if (!exists) {
          window.addToCart(selected, qty);
          if (window.showToast) { window.showToast('أُضيف إلى السلة'); }
        }
      });
    }

    /* ---------- Direct checkout shortcut ---------- */
    var waBtn = document.getElementById('pdWhatsApp');
    if (waBtn) {
        waBtn.addEventListener('click', function () {
            if (selected) {
                window.addToCart(selected, qty);
                if (window.showToast) { window.showToast('تمت الإضافة إلى السلة'); }
            }
            var base = /(?:^|\/|)shop\//.test(window.location.pathname) ? '../' : '';
            var target = base + 'checkout.html';
            if (window.StoreBackend && window.StoreBackend.handoffUrl) {
              target = window.StoreBackend.handoffUrl(target);
            }
            // Cart is saved locally first (localStorage). Navigate immediately.
            try {
              if (window.StoreBackend && window.StoreBackend.enabled() && window.StoreBackend.flush) {
                window.StoreBackend.flush().catch(function(){});
              }
            } catch (e) {}
            window.location.href = target;
        });
    }

    /* ---------- Info tabs ---------- */
    var tabBtns = Array.prototype.slice.call(root.querySelectorAll('.pd-tab'));
    tabBtns.forEach(function (b) {
        b.addEventListener('click', function () {
            var key = b.getAttribute('data-tab');
            tabBtns.forEach(function (x) { x.classList.toggle('is-active', x === b); });
            root.querySelectorAll('.pd-panel').forEach(function (p) {
                p.classList.toggle('is-active', p.getAttribute('data-panel') === key);
            });
        });
    });

    var customSpecs = document.getElementById('pdCustomSpecs');
    if (customSpecs && window.DataSystem) {
        var customValues = {};
        try { customValues = JSON.parse(root.getAttribute('data-product-custom') || '{}') || {}; } catch (error) { customValues = {}; }
        window.DataSystem.list('product_field_definitions', { page: 1, limit: 50 }).then(function (result) {
            // Parse once, sort by the cached key — no JSON.parse in the comparator.
            var definitions = ((result && result.keys) || []).map(function (row) {
                var data = {};
                try { data = JSON.parse(row.data_json) || {}; } catch (error) { data = {}; }
                return { row: row, data: data, sort: Number(data.sortOrder) || 0 };
            });
            definitions.sort(function (a, b) { return a.sort - b.sort; });
            var parent = customSpecs.parentElement;
            definitions.forEach(function (entry) {
                var definition = entry.data;
                if (definition.active === false || !definition.fieldKey || customValues[definition.fieldKey] === undefined || customValues[definition.fieldKey] === '') { return; }
                var item = document.createElement('div');
                item.className = 'spec-field';
                var label = document.createElement('label');
                label.textContent = definition.label || definition.fieldKey;
                var value = customValues[definition.fieldKey];
                var displayValue = definition.fieldType === 'boolean' ? (value ? 'نعم' : 'لا') : String(value) + (definition.fieldType === 'percentage' ? '%' : '');
                var output = document.createElement('output');
                output.textContent = displayValue;
                item.appendChild(label); item.appendChild(output);
                if (parent) { parent.insertBefore(item, customSpecs); }
            });
        }).catch(function () {});
    }

    if (window.CurrencySystem && typeof window.CurrencySystem.onChange === 'function') {
        window.CurrencySystem.onChange(function () {
            if (selected && priceEl) { priceEl.textContent = money(selected.price); }
            updateSummary();
        });
    }

    // Cross-tab communication: listen for admin updates via storage event
    window.addEventListener('storage', function (event) {
      if (event.key === 'elhashimi_admin_updated') {
        // Re-apply product data from admin
        var pk = productKey || root.getAttribute('data-product-key') || requestedKey || '';
        var st = window.adminProductState ? window.adminProductState(pk) : null;
        if (!st) return;
        var o = st.overrides || {};
        var p = st.product || {};
        if (window.adminApplyCustomDetail && (o.specs || o.specVisible || o.organic !== undefined)) {
          window.adminApplyCustomDetail(root, Object.assign({}, p, { specs: o.specs, specVisible: o.specVisible, organic: o.organic }));
        }
        // Also update name, category, image, price if changed
        if (o.name) {
          root.setAttribute('data-product-name', o.name);
          var bc = document.querySelector('#pdBreadcrumbCurrent'); if (bc) { bc.textContent = o.name; }
          var h1 = root.querySelector('.product-title'); if (h1) { h1.textContent = o.name; }
          var nameEl = root.querySelector('[data-product-name-text]'); if (nameEl) { nameEl.textContent = o.name; }
        }
        if (o.category) { var cat = root.querySelector('.product-cat'); if (cat) { cat.textContent = o.category; } }
        if (o.image && mainImg) {
          if (window.adminImageResolver) {
            window.adminImageResolver(o.image, function (url) { if (url) { mainImg.removeAttribute('srcset'); mainImg.src = url; } });
          } else { mainImg.removeAttribute('srcset'); mainImg.src = o.image; }
        }
        if (st.variants && st.variants.length && typeof window.adminRefreshVariants === 'function') {
          window.adminRefreshVariants(st.variants);
        } else if (o.price != null && o.price !== '' && typeof window.adminSetBasePrice === 'function') {
          window.adminSetBasePrice(o.price);
        } else if (p.price != null && typeof window.adminSetBasePrice === 'function') {
          window.adminSetBasePrice(p.price);
        }
        // Apply specs from overrides for non-created products too
        if (window.adminApplyCustomDetail && (o.specs || o.specVisible || o.organic !== undefined)) {
          window.adminApplyCustomDetail(root, Object.assign({}, p, { specs: o.specs, specVisible: o.specVisible, organic: o.organic }));
        }
      }
    });

    // If admin.js loads after boot (lazy-loaded on public pages), re-apply
    // saved product data so details/prices are never stuck empty.
    document.addEventListener('admin:applied', function () {
        var pk = productKey || root.getAttribute('data-product-key') || requestedKey || ''; var st = window.adminProductState ? window.adminProductState(pk) : null;
        if (!st) { return; }
        var o = st.overrides || {};
        var p = st.product || {};
        if (p && p._created && window.adminApplyCustomDetail) { window.adminApplyCustomDetail(root, p); }
        if (o.name) {
            root.setAttribute('data-product-name', o.name);
            var bc = document.querySelector('#pdBreadcrumbCurrent'); if (bc) { bc.textContent = o.name; }
            var h1 = root.querySelector('.product-title'); if (h1) { h1.textContent = o.name; }
            var nameEl = root.querySelector('[data-product-name-text]'); if (nameEl) { nameEl.textContent = o.name; }
        }
        if (o.category) { var cat = root.querySelector('.product-cat'); if (cat) { cat.textContent = o.category; } }
        if (o.image && mainImg) {
            if (window.adminImageResolver) {
                window.adminImageResolver(o.image, function (url) { if (url) { mainImg.removeAttribute('srcset'); mainImg.src = url; } });
            } else { mainImg.removeAttribute('srcset'); mainImg.src = o.image; }
            var thumbImg = root.querySelector('.pd-thumb img');
            if (thumbImg && window.adminImageResolver) { window.adminImageResolver(o.image, function (url) { if (url) { thumbImg.src = url; } }); }
            else if (thumbImg) { thumbImg.src = o.image; }
        }
        if (st.variants && st.variants.length && typeof window.adminRefreshVariants === 'function') {
            window.adminRefreshVariants(st.variants);
        } else if (o.price != null && o.price !== '' && typeof window.adminSetBasePrice === 'function') {
            window.adminSetBasePrice(o.price);
        } else if (p.price != null && typeof window.adminSetBasePrice === 'function') {
            window.adminSetBasePrice(p.price);
        }
        // Apply specs from overrides for non-created products too
        if (window.adminApplyCustomDetail && (o.specs || o.specVisible || o.organic !== undefined)) {
            window.adminApplyCustomDetail(root, Object.assign({}, p, { specs: o.specs, specVisible: o.specVisible, organic: o.organic }));
        }
    });

    // SEO and other consumers can refine the page once the real product data
    // is on screen instead of guessing from the generic HTML shell.
    try { document.dispatchEvent(new CustomEvent('product:ready', { detail: { key: productKey } })); } catch (error) { /* older browsers */ }
    }

    if (window.STORE_HAS_CACHE) { boot(); }
    else { (window.STORE_READY || Promise.resolve()).then(boot); }
});