// App entry point: cart, favorites, toasts, reveal animations, and instant admin refresh.
(function (global) {
    var KEY = 'hashemi_customer_name';
    var WELCOME_KEY = 'hashemi_welcome_seen_v2';
    function clean(value) { return String(value || '').trim().slice(0, 120); }
    function get() {
        var value = '';
        try { value = global.localStorage.getItem(KEY) || ''; } catch (error) { value = ''; }
        if (!value) {
            var match = document.cookie.match(/(?:^|;\s*)hashemi_customer_name=([^;]+)/);
            if (match) { try { value = decodeURIComponent(match[1]); } catch (error) { value = match[1]; } }
        }
        if (!value && global.StoreState) { value = global.StoreState.get('app_customer_name', ''); }
        return clean(value);
    }
    function set(value) {
        value = clean(value);
        if (!value) { return ''; }
        try { global.localStorage.setItem(KEY, value); } catch (error) { }
        document.cookie = 'hashemi_customer_name=' + encodeURIComponent(value) + '; Max-Age=31536000; Path=/; SameSite=Lax' + (/^https:/i.test(global.location.protocol) ? '; Secure' : '');
        if (global.StoreState) { global.StoreState.set('app_customer_name', value); }
        return value;
    }
    function hasSeenWelcome() {
        try { return global.localStorage.getItem(WELCOME_KEY) === '1'; } catch (error) { return document.cookie.indexOf(WELCOME_KEY + '=1') !== -1; }
    }
    function markWelcomeSeen() {
        try { global.localStorage.setItem(WELCOME_KEY, '1'); } catch (error) { }
        document.cookie = WELCOME_KEY + '=1; Max-Age=31536000; Path=/; SameSite=Lax' + (/^https:/i.test(global.location.protocol) ? '; Secure' : '');
    }
    global.CustomerProfile = { get: get, set: set, key: KEY, hasSeenWelcome: hasSeenWelcome, markWelcomeSeen: markWelcomeSeen };
})(window);

/* ---------- Visitor profile / receipts identity ---------- */
(function (global) {
    var VID_KEY = 'hashemi_visitor_id';
    var VDATA_KEY = 'hashemi_visitor_profile';
    var ADMIN_VISITORS_KEY = 'app_admin_visitors';

    function clean(value, max) { return String(value || '').trim().slice(0, max || 120); }
    function nowIso() { return new Date().toISOString(); }
    function randomId() { return 'EH-C-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase(); }
    function readLocal(key) { try { return global.localStorage.getItem(key) || ''; } catch (error) { return ''; } }
    function writeLocal(key, value) { try { global.localStorage.setItem(key, value); } catch (error) {} }
    function simpleHash(text) {
        var str = String(text || ''); var hash = 2166136261;
        for (var i = 0; i < str.length; i++) { hash ^= str.charCodeAt(i); hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24); }
        return (hash >>> 0).toString(16);
    }
    function browserName() {
        var ua = navigator.userAgent || '';
        if (/Edg\//.test(ua)) return 'Edge';
        if (/OPR\//.test(ua)) return 'Opera';
        if (/Chrome\//.test(ua)) return 'Chrome';
        if (/Firefox\//.test(ua)) return 'Firefox';
        if (/Safari\//.test(ua)) return 'Safari';
        return 'Browser';
    }
    function fingerprintSource() {
        var nav = global.navigator || {}; var screenObj = global.screen || {};
        return [nav.userAgent||'', nav.language||'', (nav.languages||[]).join(','), nav.platform||'', String(nav.hardwareConcurrency||''), String(nav.deviceMemory||''), String(screenObj.width||''), String(screenObj.height||''), String(screenObj.colorDepth||''), String(new Date().getTimezoneOffset()), String(global.devicePixelRatio||1)].join('|');
    }
    function loadProfile() { var raw = readLocal(VDATA_KEY); if (!raw) return null; try { return JSON.parse(raw); } catch (error) { return null; } }
    function saveProfile(profile) { writeLocal(VDATA_KEY, JSON.stringify(profile)); return profile; }
    function visitorsList() { var list = (global.StoreState && global.StoreState.get(ADMIN_VISITORS_KEY, [])) || []; return Array.isArray(list) ? list : []; }
    function saveVisitorsList(list) { if (global.StoreState) { global.StoreState.set(ADMIN_VISITORS_KEY, list.slice(-500)); } }
    function upsertVisitor(record) {
        if (!record || !record.id) return;
        var list = visitorsList(); var idx = -1;
        for (var i = 0; i < list.length; i++) { if (list[i] && list[i].id === record.id) { idx = i; break; } }
        var next = Object.assign({}, idx >= 0 ? list[idx] : {}, record, { updatedAt: nowIso() });
        if (idx >= 0) list[idx] = next; else list.push(next);
        saveVisitorsList(list);
        return next;
    }
    function ensureId() { var id = clean(readLocal(VID_KEY), 80); if (id) return id; id = randomId(); writeLocal(VID_KEY, id); return id; }
    function createOrLoad() {
        var id = ensureId(); var profile = loadProfile() || {}; var fp = simpleHash(fingerprintSource());
        var base = {
            id: id, visitorId: id,
            name: clean(profile.name || (global.CustomerProfile && global.CustomerProfile.get()) || '', 120),
            phone: clean(profile.phone || '', 30),
            fingerprint: fp,
            browser: browserName(),
            userAgent: clean(navigator.userAgent || '', 220),
            platform: clean(navigator.platform || '', 60),
            language: clean(navigator.language || '', 20),
            screen: clean((global.screen && global.screen.width) + 'x' + (global.screen && global.screen.height), 30),
            timezone: clean(String(new Date().getTimezoneOffset()), 20),
            ip: clean(profile.ip || '', 80),
            firstSeen: clean(profile.firstSeen || nowIso(), 40),
            lastSeen: nowIso(),
            registered: !!(profile.name || (global.CustomerProfile && global.CustomerProfile.get())),
            source: clean(location.pathname || '/', 120)
        };
        saveProfile(base); upsertVisitor(base); return base;
    }
    var current = createOrLoad();
    function fetchIp() {
        if (current && current.ip) return Promise.resolve(current.ip);
        var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = global.setTimeout(function () { if (controller) controller.abort(); }, 3500);
        return fetch('https://api.ipify.org?format=json', { signal: controller ? controller.signal : undefined, cache: 'no-store' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
                var ip = clean(data && data.ip, 80);
                if (ip) { current.ip = ip; saveProfile(current); upsertVisitor(current); }
                return ip;
            }).catch(function () { return ''; }).finally(function () { global.clearTimeout(timer); });
    }
    function registerName(name, phone) {
        current = current || createOrLoad();
        var nextName = clean(name || '', 120); var nextPhone = clean(phone || '', 30);
        if (nextName) current.name = nextName;
        if (nextPhone) current.phone = nextPhone;
        current.registered = !!(current.name || current.phone);
        current.lastSeen = nowIso();
        if (!current.firstSeen) current.firstSeen = nowIso();
        saveProfile(current); upsertVisitor(current); return current;
    }
    function touch() {
        current = current || createOrLoad();
        current.lastSeen = nowIso();
        saveProfile(current);
        upsertVisitor({ id: current.id, lastSeen: current.lastSeen, name: current.name, phone: current.phone, ip: current.ip, browser: current.browser, fingerprint: current.fingerprint, registered: current.registered });
    }
    global.VisitorProfile = {
        getId: function () { return (current && current.id) || ensureId(); },
        get: function () { return Object.assign({}, current || createOrLoad()); },
        refresh: createOrLoad,
        register: registerName,
        touch: touch,
        fetchIp: fetchIp
    };
    fetchIp();
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') touch(); });
})(window);
document.addEventListener('DOMContentLoaded', function () {
    var FAV_KEY = 'app_favorites';
    var NAME_KEY = 'app_customer_name';

    /* ---------- Cart core ---------- */
    var CART_KEY = 'app_cart';
    window.CART_KEY = CART_KEY;

    function readCartLocal() {
        try {
            var a = JSON.parse(localStorage.getItem('app_cart_local') || '[]');
            if (Array.isArray(a) && a.length) return a;
        } catch (e) {}
        try {
            var b = JSON.parse(sessionStorage.getItem('app_cart_checkout_mirror') || '[]');
            if (Array.isArray(b) && b.length) return b;
        } catch (e) {}
        return [];
    }
    function writeCartLocal(list) {
        var safe = Array.isArray(list) ? list : [];
        try { localStorage.setItem('app_cart_local', JSON.stringify(safe)); } catch (e) {}
        try { sessionStorage.setItem('app_cart_checkout_mirror', JSON.stringify(safe)); } catch (e) {}
    }
    window.readCart = function () {
        var cart = (window.StoreState && window.StoreState.get(CART_KEY, [])) || [];
        if (!Array.isArray(cart) || cart.length === 0) {
            cart = readCartLocal();
        }
        return Array.isArray(cart) ? cart : [];
    };
    window.writeCart = function (list) {
        var safe = Array.isArray(list) ? list : [];
        writeCartLocal(safe); // instant local source of truth
        if (window.StoreState) { window.StoreState.set(CART_KEY, safe); }
        window.updateCartBadge();
    };
    window.cartCount = function () {
        return window.readCart().reduce(function (s, i) { return s + (Number(i.qty) || 0); }, 0);
    };
    window.updateCartBadge = function () {
        var n = window.cartCount();
        document.querySelectorAll('#cartCount').forEach(function (el) {
            el.textContent = String(n);
            el.classList.toggle('is-empty', n === 0);
        });
    };
    window.addToCart = function (item, qty) {
        var add = Math.max(1, Math.round(Number(qty) || 1));
        var list = window.readCart();
        // Packages often have no photo of their own (image:''). Never store a
        // blank image in the basket: resolve the product photo instead.
        var resolvedImage = window.resolveItemImage ? window.resolveItemImage(item) : String(item.image || '');
        var found = null;
        for (var i = 0; i < list.length; i++) { if (list[i].uid === item.uid) { found = list[i]; break; } }
        if (found) {
            found.qty = Math.min(99, (Number(found.qty) || 0) + add);
            if (!found.image && resolvedImage) { found.image = resolvedImage; }
            if (!found.key && (item.key || item.productKey)) { found.key = item.key || item.productKey; }
            // Keep the line in sync with the latest package data (price changes,
            // renamed product) instead of freezing the values from first add.
            if (Number(item.price) > 0) { found.price = Number(item.price); }
            if (item.name) { found.name = item.name; }
            if (item.size) { found.size = item.size; }
            if (item.packaging) { found.packaging = item.packaging; }
        } else {
            list.push({
                uid: item.uid,
                key: item.key || item.productKey || '',
                name: item.name || '',
                image: String(resolvedImage || '').replace(/^(?:\.\.\/)+/, ''),
                size: item.size || '',
                packaging: item.packaging || '',
                price: Number(item.price) || 0,
                oldPrice: Number(item.oldPrice) || 0,
                qty: add
            });
        }
        window.writeCart(list);
        try {
            if (typeof window.fbq === 'function') {
                window.fbq('track', 'AddToCart', {
                    content_ids: [String(item.key || item.productKey || item.uid || '')],
                    content_name: String(item.name || ''),
                    content_type: 'product',
                    value: Number(item.price) || 0,
                    currency: 'EGP',
                    num_items: add
                });
            }
        } catch (e) {}
    };
    window.formatMoney = function (n) {
        if (window.CurrencySystem && typeof window.CurrencySystem.format === 'function') {
            return window.CurrencySystem.format(Number(n) || 0);
        }
        return String(Number(n) || 0);
    };
    // Old product records store product.html?product=<key>. Internal links now
    // use the server-rendered /product/<key> page so crawlers and social
    // previews always get the product metadata in the first HTML response.
    // Drop executable URL schemes (javascript:, data:, ...) from stored
    // product/category links; only normal web links and relative paths pass.
    window.safeHref = function (value, fallback) {
        var url = String(value == null ? '' : value).trim();
        if (!url) { return fallback || ''; }
        var compact = url.replace(/[\s\u0000-\u001f]+/g, '');
        if (/^(?:javascript|data|vbscript|file):/i.test(compact)) { return fallback || ''; }
        return url;
    };
    // Product photos stored as base64 data URLs are shown through the image
    // endpoint instead: the browser then loads/caches them as normal HTTP
    // resources (lazy, parallel, CDN-cached) instead of decoding megabytes of
    // inline base64 on every page. Falls back to the data URL if it 404s.
    window.imageVer = function (raw) {
        var s = String(raw || '');
        var h = 5381;
        for (var i = 0; i < s.length; i += 997) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
        for (var j = Math.max(0, s.length - 64); j < s.length; j++) { h = ((h << 5) + h + s.charCodeAt(j)) | 0; }
        h = ((h << 5) + h + s.length) | 0;
        return (h >>> 0).toString(36);
    };
    window.productImageSrc = function (key, raw) {
        var value = String(raw == null ? '' : raw);
        if (!key || !/^data:image\//i.test(value)) { return value; }
        return '/api/product-image?key=' + encodeURIComponent(key) + '&v=' + window.imageVer(value) + '&s=2';
    };
    window.productHref = function (item, key) {
        var fallback = '/product/' + encodeURIComponent(key);
        var url = String((item && item.url) || '');
        if (url && !/^product\.html(?:[?#]|$)/i.test(url)) { return window.safeHref(url, fallback); }
        return fallback;
    };
    window.randomHex = function (len) {
        var s = '';
        var chars = 'abcdef0123456789';
        var n = len || 10;
        for (var i = 0; i < n; i++) { s += chars.charAt(Math.floor(Math.random() * chars.length)); }
        return s;
    };
    window.hashPassword = function (pw) {
        if (window.crypto && window.crypto.subtle && window.TextEncoder) {
            return window.crypto.subtle.digest('SHA-256', new window.TextEncoder().encode(pw)).then(function (buf) {
                var arr = Array.prototype.slice.call(new Uint8Array(buf));
                return arr.map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
            });
        }
        return Promise.resolve('plain:' + pw);
    };

    /* ---------- Reveal on scroll ---------- */
    var revealIO = null;
    if ('IntersectionObserver' in window) {
        revealIO = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting) {
                    revealNow(entry.target);
                    revealIO.unobserve(entry.target);
                }
            });
        }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    }
    function revealNow(el, instant) {
        if (!el) { return; }
        el.classList.remove('reveal-pending');
        el.classList.add('is-visible');
        if (instant) { el.classList.add('reveal-instant'); }
    }

    function observeReveal(el) {
        if (!el || el.getAttribute('data-reveal-watched') === '1') { return; }
        el.setAttribute('data-reveal-watched', '1');
        if (el.classList.contains('is-visible')) { el.classList.remove('reveal-pending'); return; }
        if (!revealIO) { revealNow(el); return; }
        var rect = el.getBoundingClientRect();
        var viewport = window.innerHeight || document.documentElement.clientHeight || 0;
        // Elements already on screen at load appear instantly, so refreshing never flashes.
        if (rect.top < viewport - 40 && rect.bottom > 0) {
            revealNow(el, true);
            return;
        }
        el.classList.add('reveal-pending');
        revealIO.observe(el);
    }
    document.querySelectorAll('.reveal').forEach(observeReveal);

    // Admin renders can inject new cards after load; watch them so nothing stays hidden.
    if ('MutationObserver' in window) {
        new MutationObserver(function (records) {
            records.forEach(function (record) {
                record.addedNodes.forEach(function (node) {
                    if (node.nodeType !== 1) { return; }
                    if (node.classList && node.classList.contains('reveal')) { observeReveal(node); }
                    if (node.querySelectorAll) { node.querySelectorAll('.reveal').forEach(observeReveal); }
                });
            });
        }).observe(document.body, { childList: true, subtree: true });
    }
    window.setTimeout(function () {
        document.querySelectorAll('.reveal:not(.is-visible)').forEach(function (el) { revealNow(el); });
    }, 1500);

    /* ---------- Public product data (source of truth = Firebase via StoreState) ---------- */
    // The top offers strip (ad tiles) is mutually exclusive with the tab
    // groups (best / featured / new / sale): a product cannot be on the
    // strip while also belonging to a tab group, and vice versa.
    function normalizeProductFlags(p) {
      if (!p) { return p; }
      if (storeFlagOn(p.promo)) {
        p.best = false;
        p.featured = false;
        p.new = false;
        p.sale = false;
      } else if (storeFlagOn(p.best) || storeFlagOn(p.featured) || storeFlagOn(p.new) || storeFlagOn(p.sale)) {
        p.promo = false;
      }
      return p;
    }

    window.adminAllProducts = window.adminAllProducts || function () {
        var overrides = (window.StoreState && window.StoreState.get('app_admin_products', {})) || {};
        if (!overrides || typeof overrides !== 'object') { overrides = {}; }
        var base = (window.STORE_DATA && Array.isArray(window.STORE_DATA.products)) ? window.STORE_DATA.products : [];
        var list = base.map(function (p) { return normalizeProductFlags(Object.assign({}, p, overrides[p.key] || {}, { key: p.key, _created: false })); });
        Object.keys(overrides).forEach(function (key) {
            var item = overrides[key];
            if (!item || !item._created) { return; }
            list.push(normalizeProductFlags(Object.assign({}, item, { key: key, url: window.productHref(item, key), _created: true })));
        });
        return list;
    };

    /* ---------- Homepage category cards (store data, not static fallback) ---------- */
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    /* Cheap fingerprint for store data: lets realtime re-renders skip entirely
       when nothing relevant changed (prevents flicker on unrelated snapshots,
       e.g. a new visitor being recorded in another tab). */
    function sigHash(str) {
      var h = 5381; var s = String(str || '');
      for (var i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
      return (h >>> 0).toString(16);
    }
    var lastCatSig = null;
    var lastProductsSig = null;
    var lastHomeGallerySig = null;
    function categorySrcset(src) {
      var m = /^(.*)-(\d+)\.(avif|webp|jpg|jpeg|png)$/.exec(String(src || ''));
      if (!m || m[2] !== '800') { return ''; }
      return [100, 400, 800, 1200, 1600, 2000].map(function (w) { return String(m[1]) + '-' + w + '.' + m[3] + ' ' + w + 'w'; }).join(', ');
    }
    /* Category grid sizing: the section stays compact as categories are
       added — columns are capped per breakpoint and cards shrink to fit
       (1 category = one capped tile, 4+ = four across on desktop). */
    function applyCatGridCols(grid, count) {
      if (!grid || !count) { return; }
      var vw = document.documentElement.clientWidth || window.innerWidth || 1200;
      var cols = vw <= 719 ? Math.min(count, 2) : vw <= 1023 ? Math.min(count, 3) : Math.min(count, 4);
      grid.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
      if (vw > 719) {
        grid.style.maxWidth = (cols * 320 + (cols - 1) * 20) + 'px';
        grid.style.marginInline = 'auto';
      } else {
        grid.style.maxWidth = '';
        grid.style.marginInline = '';
      }
    }
    window.renderCategoryGrid = function () {
      var grid = document.querySelector('#categories .category-grid');
      if (!grid) { return; }
      var cats = (window.StoreState && window.StoreState.get('app_admin_categories', [])) || [];
      if (!Array.isArray(cats)) { cats = []; }
      var catSig = cats.map(function (c) {
        return [c.name || '', c.desc || '', c.icon || '', c.url || '', sigHash(c.image || '')].join('|');
      }).join(';;');
      if (catSig === lastCatSig && grid.children.length) { grid.classList.remove('is-loading'); return; }
      lastCatSig = catSig;
      grid.innerHTML = cats.map(function (c) {
        var raw = String(c.image || '');
        var isData = /^data:/i.test(raw);
        var isHttp = /^https?:/i.test(raw);
        var isIdb = /^idb:/i.test(raw);
        var isUpload = /^(?:(?:\.\.\/)*backend\/uploads\/)/i.test(raw);
        var src = (isData || isHttp || (!isIdb && !isUpload && raw)) ? raw : '';
        var ss = (!isData && !isHttp && !isIdb && !isUpload && src) ? categorySrcset(src) : '';
        var link = window.safeHref(c.url, '') || ('shop.html?app_cat=' + encodeURIComponent(c.name));
        return '<a href="' + esc(link) + '" class="category-card">' +
          '<img alt="' + esc(c.name) + '" src="' + esc(src) + '"' +
          (ss ? ' srcset="' + esc(ss) + '" sizes="(min-width: 900px) 25vw, (min-width: 640px) 50vw, 92vw"' : '') +
          ' loading="lazy" data-cat-img="' + esc(raw) + '">' +
          '<span class="category-scrim"></span><span class="category-body">' +
          '<i class="fa-solid fa-' + esc(c.icon || 'jar') + '"></i><strong>' + esc(c.name) + '</strong><small>' + esc(c.desc || '') + '</small></span></a>';
      }).join('');
      Array.prototype.forEach.call(grid.querySelectorAll('img[data-cat-img]'), function (img) {
        var raw = img.getAttribute('data-cat-img') || '';
        if (/^idb:/i.test(raw) && window.adminImageResolver) {
          window.adminImageResolver(raw, function (url) { if (url) { img.src = url; } });
        } else if (/^(?:(?:\.\.\/)*backend\/uploads\/)/i.test(raw) && window.adminImageResolver) {
          window.adminImageResolver(raw, function (url) { if (url) { img.src = url; } });
        }
      });
      grid.classList.remove('is-loading');
      applyCatGridCols(grid, cats.length);
    };
    var catGridResizeTimer = null;
    window.addEventListener('resize', function () {
      if (catGridResizeTimer) { clearTimeout(catGridResizeTimer); }
      catGridResizeTimer = setTimeout(function () {
        var g = document.querySelector('#categories .category-grid');
        if (g) {
          var n = g.querySelectorAll('.category-card').length;
          if (n) { applyCatGridCols(g, n); }
        }
      }, 150);
    });
    window.renderCategoryGrid();
    if (window.STORE_READY && typeof window.STORE_READY.then === 'function') { window.STORE_READY.then(function () { try { window.renderCategoryGrid(); } catch (e) {} }).catch(function () {}); }
    // Realtime: when admin data is saved in Firebase, repaint the homepage
    // categories automatically for every open visitor without manual action.
    if (window.StoreBackend && typeof window.StoreBackend.realtimeSubscribe === 'function') {
      window.StoreBackend.realtimeSubscribe(function () { try { window.renderCategoryGrid(); } catch (e) {} });
    }

    /* ---------- Homepage gallery ("من عالم العسل") — admin-editable ---------- */
    // Saved by the admin panel under app_admin_galleries['__home_gallery__'] as
    // [{src, alt}]. Without an override the static HTML photos stay untouched.
    function renderHomeGallery() {
      var grid = document.querySelector('.gallery-grid');
      if (!grid) { return; }
      var galleries = (window.StoreState && window.StoreState.get('app_admin_galleries', {})) || {};
      var list = galleries['__home_gallery__'];
      if (!Array.isArray(list)) { return; }
      var items = list.map(function (it) {
        return typeof it === 'string' ? { src: it, alt: '' } : it;
      }).filter(function (it) { return it && String(it.src || '').trim(); });
      var homeSig = items.map(function (it) { return String(it.src) + '|' + String(it.alt || ''); }).join(';;');
      if (homeSig === lastHomeGallerySig && grid.getAttribute('data-home-rendered') === '1') { return; }
      lastHomeGallerySig = homeSig;
      grid.setAttribute('data-home-rendered', '1');
      grid.innerHTML = '';
      items.forEach(function (it) {
        var src = String(it.src).trim();
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gallery-item reveal';
        btn.setAttribute('aria-label', 'عرض الصورة بحجم أكبر');
        var img = document.createElement('img');
        img.alt = it.alt || 'لقطات من عالم العسل الجبلي';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.width = 800;
        img.height = 600;
        var full = src;
        var m = /^(.*)-(\d+)\.(avif|webp|jpg|jpeg|png)$/i.exec(src);
        if (m && !/^(idb:|data:|https?:)/i.test(src)) {
          img.src = m[1] + '-800.' + m[3];
          img.setAttribute('srcset', [100, 400, 800, 1200, 1600, 2000].map(function (w) { return m[1] + '-' + w + '.' + m[3] + ' ' + w + 'w'; }).join(', '));
          img.setAttribute('sizes', '(min-width: 640px) 33vw, 92vw');
          full = m[1] + '-2000.' + m[3];
        } else if (/^idb:/i.test(src) && window.adminImageResolver) {
          img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
          window.adminImageResolver(src, function (url) { if (url) { img.src = url; } });
        } else {
          img.src = src;
        }
        btn.setAttribute('data-src', full);
        btn.appendChild(img);
        grid.appendChild(btn);
      });
    }
    window.renderHomeGallery = renderHomeGallery;

    /* ---------- Ticker ("مزايا المتجر"): continuous GPU marquee ---------- */
    // Same approach as the offer strip: the motion is a GPU CSS animation
    // (never pauses on hover/focus, never restarts) and loops on the exact
    // pixel distance to the duplicated set, so the loop point is invisible.
    // Re-measuring (web fonts, resize, section reorder) resumes from the
    // current pixel offset so the strip never jumps back to the start.
    function tickerMeasureWrap(track) {
      var kids = track.children;
      if (kids.length < 2) { return 0; }
      var half = Math.floor(kids.length / 2);
      var wrap = kids[half].getBoundingClientRect().left - kids[0].getBoundingClientRect().left;
      if (!(Math.abs(wrap) > 1)) { wrap = track.scrollWidth / 2; }
      return Math.abs(wrap);
    }
    function tickerSnapshot(track) {
      if (!track) { return null; }
      var oldWrap = parseFloat(track.getAttribute('data-ticker-wrap') || '0');
      try {
        if (oldWrap > 1) {
          var mx = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
          if (isFinite(mx)) { return { offset: ((-mx % oldWrap) + oldWrap) % oldWrap }; }
        } else if (typeof track.getAnimations === 'function') {
          // First run: continue from where the fallback CSS animation got to.
          var anims = track.getAnimations();
          for (var i = 0; i < anims.length; i++) {
            var timing = anims[i].effect && anims[i].effect.getComputedTiming ? anims[i].effect.getComputedTiming() : null;
            var dur = timing ? Number(timing.duration) : 0;
            if (dur > 0 && anims[i].currentTime != null) {
              var p = (Number(anims[i].currentTime) / dur) % 1;
              if (isFinite(p) && p >= 0) { return { ratio: p }; }
            }
          }
        }
      } catch (e) {}
      return { ratio: 0 };
    }
    function startTickerMarquee(resume) {
      var track = document.querySelector('.ticker-track');
      if (!track) { return; }
      var wrap = tickerMeasureWrap(track);
      if (!(wrap > 1)) { return; }
      var duration = 30; // seconds per full loop
      var ratio = 0;
      if (resume && resume.offset != null) { ratio = Math.min(1, Math.max(0, Number(resume.offset) / wrap)); }
      else if (resume && resume.ratio != null) { ratio = Math.min(1, Math.max(0, Number(resume.ratio))); }
      track.style.animation = 'none';
      track.setAttribute('data-ticker-wrap', String(wrap));
      track.style.setProperty('--ticker-shift', (-wrap).toFixed(2) + 'px');
      track.style.setProperty('--ticker-duration', duration + 's');
      void track.offsetWidth; // flush layout before handing motion to the GPU
      track.style.animation = ''; // stylesheet keyframes (ticker-marquee)
      // Set the negative delay AFTER clearing the shorthand (it would wipe it).
      track.style.animationDelay = ratio > 0 ? (-ratio * duration).toFixed(3) + 's' : '0s';
    }
    function resumeTickerMarquee() {
      startTickerMarquee(tickerSnapshot(document.querySelector('.ticker-track')));
    }
    function initTickerMarquee() {
      if (!document.querySelector('.ticker-track')) { return; }
      resumeTickerMarquee();
      // Web fonts / icons change item widths: re-measure once they settle and
      // keep the same pixel offset (no jump back to the start).
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(resumeTickerMarquee, resumeTickerMarquee);
      }
      window.addEventListener('load', resumeTickerMarquee);
      var resizeTimer = null;
      window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(resumeTickerMarquee, 180);
      });
    }
    window.tickerSnapshot = tickerSnapshot;
    window.startTickerMarquee = startTickerMarquee;
    window.resumeTickerMarquee = resumeTickerMarquee;
    initTickerMarquee();



    /* ---------- Homepage promo rail: products chosen for the top offers strip ---------- */
    // Only products flagged "شريط العروض (فوق)" in the admin panel appear here,
    // separately from the "sale" flag that feeds the offers tab below.
    // Each tile keeps the uploaded photo's real aspect ratio (wide images stay
    // wide); clicking a tile opens that product's page where the customer can order.
    var lastPromoRailSig = null;
    var promoRailPaintId = 0;
    var promoRailRetries = 0;
    var promoRailRetryTimer = 0;

    // Product photos are served through Vercel's image optimizer for speed.
    function promoOptimized(raw) {
      if (!/^\/api\/product-image\?/i.test(raw)) { return { src: raw, srcset: '' }; }
      var base = '/_vercel/image?url=' + encodeURIComponent(raw) + '&q=60&w=';
      return {
        src: base + '640',
        srcset: [256, 400, 640, 960, 1280].map(function (w) { return base + w + ' ' + w + 'w'; }).join(', ')
      };
    }

    function promoMeasureUrl(raw) {
      if (/^\/api\/product-image\?/i.test(raw)) {
        return '/_vercel/image?url=' + encodeURIComponent(raw) + '&q=60&w=400';
      }
      return raw;
    }

    // Load a small copy of each selected photo to read its natural dimensions
    // before laying the track out, so the marquee wrap is measured accurately.
    function promoBust(url) {
      // Inline data:/blob: sources are already local; only HTTP URLs need a
      // query-string cache buster.
      if (!/^https?:\/\/|^\//i.test(url)) { return url; }
      return url + (url.indexOf('?') === -1 ? '?' : '&') + 'r=' + Date.now();
    }

    function loadPromoDims(items) {
      return Promise.all(items.map(function (it) {
        return new Promise(function (resolve) {
          var done = false;
          var tries = 0;
          function finish(w, h) {
            if (done) { return; }
            done = true;
            resolve({ w: w > 0 ? w : 1, h: h > 0 ? h : 1 });
          }
          function attempt() {
            if (done) { return; }
            // First try the optimized URL; if that fails (the optimizer can
            // reject a brand-new version until the image endpoint serves it),
            // fall back to the image endpoint directly with a cache buster.
            var url = tries === 0 ? promoMeasureUrl(it.img) : promoBust(it.img);
            var img = new Image();
            img.onload = function () { finish(img.naturalWidth, img.naturalHeight); };
            img.onerror = function () {
              tries += 1;
              if (tries > 2) { finish(1, 1); return; }
              setTimeout(attempt, 450 * tries);
            };
            img.src = url;
            if (img.complete && img.naturalWidth) { finish(img.naturalWidth, img.naturalHeight); }
          }
          attempt();
          setTimeout(function () { finish(1, 1); }, 9000);
        });
      }));
    }

    function renderPromoRail() {
      var rail = document.getElementById('promoRail');
      var track = document.getElementById('promoTrack');
      if (!rail || !track) { return; }
      var all = (typeof window.adminAllProducts === 'function' ? window.adminAllProducts() : []) || [];
      var items = [];
      var seen = {};
      all.forEach(function (p) {
        if (!p || p.hidden === true || p.hidden === 'true') { return; }
        if (!storeFlagOn(p.promo)) { return; }
        var key = String(p.key || '');
        if (!key || seen[key]) { return; }
        seen[key] = true;
        var imgRaw = String(p.image || p.imageUrl || '');
        if (!imgRaw) { return; }
        var imgSrc = window.productImageSrc ? window.productImageSrc(key, imgRaw) : imgRaw;
        if (!/^(?:https?:|data:image\/|\/)/i.test(imgSrc)) { return; }
        items.push({ key: key, name: String(p.name || key), img: imgSrc, href: window.productHref(p, key) });
      });
      if (!items.length) {
        promoRailPaintId++;
        track.style.animation = 'none';
        rail.hidden = true;
        track.innerHTML = '';
        lastPromoRailSig = null;
        return;
      }
      var sig = items.map(function (it) { return [it.key, it.name, sigHash(it.img), it.href].join('|'); }).join(';;');
      if (sig === lastPromoRailSig && !rail.hidden && track.children.length) { return; }
      if (sig !== lastPromoRailSig && lastPromoRailSig !== null) { promoRailRetries = 0; }
      lastPromoRailSig = sig;
      var paintId = ++promoRailPaintId;
      loadPromoDims(items).then(function (dims) {
        if (paintId !== promoRailPaintId) { return; }
        paintPromoRail(rail, track, items, dims);
      });
    }

    function paintPromoRail(rail, track, items, dims) {
      function slideHtml(it, d, clone) {
        var opt = promoOptimized(it.img);
        var ratio = d.w / d.h;
        // Approximate rendered width so the browser picks the right srcset candidate.
        var sizes = '(max-width: 719px) ' + Math.round(260 * ratio) + 'px, ' + Math.round(380 * ratio) + 'px';
        return '<a class="promo-slide" href="' + esc(it.href) + '"' +
          (clone ? ' aria-hidden="true" tabindex="-1"' : '') +
          ' style="--promo-ratio:' + ratio.toFixed(4) + '"' +
          ' aria-label="' + esc((clone ? '' : 'عرض ') + it.name) + '">' +
          '<img src="' + esc(opt.src) + '" data-raw="' + esc(it.img) + '"' +
            (opt.srcset ? ' srcset="' + esc(opt.srcset) + '" sizes="' + sizes + '"' : '') +
            ' alt="' + (clone ? '' : esc(it.name)) + '" width="' + d.w + '" height="' + d.h + '" decoding="async"' +
            (clone ? ' loading="lazy"' : ' loading="eager" fetchpriority="low"') + '>' +
        '</a>';
      }
      // Resume from the same spot instead of jumping back on a catalog rebuild.
      var resumeRatio = 0;
      var oldWrap = parseFloat(track.getAttribute('data-promo-wrap') || '0');
      if (oldWrap > 1 && track.children.length && !rail.hidden) {
        try {
          var mx = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
          if (isFinite(mx) && mx < 0) { resumeRatio = Math.min(1, Math.max(0, -mx / oldWrap)); }
        } catch (e) { resumeRatio = 0; }
      }
      function bindPromoImageFallback() {
        Array.prototype.forEach.call(track.querySelectorAll('.promo-slide img'), function (img) {
          if (!img.getAttribute('data-raw')) { return; }
          var attempts = 0;
          img.addEventListener('error', function () {
            var raw = img.getAttribute('data-raw');
            if (!raw) { return; }
            attempts += 1;
            if (attempts <= 3) {
              // The optimized URL can fail right after an image is replaced
              // (upstream /api/product-image returns 404 until the new bytes
              // are visible). Load the image endpoint directly, cache-busted.
              setTimeout(function () {
                img.removeAttribute('srcset');
                img.setAttribute('src', promoBust(raw));
              }, 500 * attempts);
              return;
            }
            // Still failing: repaint the whole rail a bit later so a version
            // that was still saving when first requested is picked up.
            if (promoRailRetryTimer) { return; }
            if (promoRailRetries >= 4) { return; }
            promoRailRetries += 1;
            promoRailRetryTimer = setTimeout(function () {
              promoRailRetryTimer = 0;
              lastPromoRailSig = null;
              try { renderPromoRail(); } catch (e) { /* decorative */ }
            }, 1800);
          });
        });
      }
      var unitHtml = items.map(function (it, i) { return slideHtml(it, dims[i], false); }).join('');
      track.style.animation = 'none';
      track.innerHTML = unitHtml;
      bindPromoImageFallback();
      rail.hidden = false;
      rail.classList.remove('promo-rail--static');
      var railW = rail.clientWidth || (window.innerWidth || 900);
      var unitWidth = track.scrollWidth;
      // Each chosen product appears exactly once per cycle (no side-by-side
      // repeats). Only add one duplicate half for a seamless loop when the
      // selection is wide enough to cover the rail; otherwise show the
      // selection once, centered, so a single product never appears twice.
      if (unitWidth < railW + 40) {
        rail.classList.add('promo-rail--static');
        track.setAttribute('data-promo-wrap', '0');
        track.style.removeProperty('--promo-shift');
        track.style.removeProperty('--promo-duration');
        track.style.animation = 'none';
        track.style.animationDelay = '0s';
        return;
      }
      var cloneHtml = items.map(function (it, i) { return slideHtml(it, dims[i], true); }).join('');
      track.innerHTML = unitHtml + cloneHtml;
      bindPromoImageFallback();
      var halfCount = items.length;
      var wrap = 0;
      if (track.children.length >= halfCount * 2) {
        wrap = track.children[halfCount].getBoundingClientRect().left - track.children[0].getBoundingClientRect().left;
      }
      if (!(wrap > 1)) { wrap = unitWidth; }
      var duration = Math.max(30, Math.min(140, wrap / 31)); // steady ~31 px/s
      track.setAttribute('data-promo-wrap', String(wrap));
      track.style.setProperty('--promo-shift', (-wrap).toFixed(2) + 'px');
      track.style.setProperty('--promo-duration', duration + 's');
      void track.offsetWidth; // commit layout before handing motion to the GPU
      track.style.animation = '';
      track.style.animationDelay = resumeRatio > 0 ? (-resumeRatio * duration).toFixed(3) + 's' : '0s';
    }

    window.renderPromoRail = renderPromoRail;

    /* ---------- Homepage product cards (store data, not static fallback) ---------- */
    function storeFlagOn(value) { return value === true || value === 1 || value === '1'; }
    window.renderStoreProducts = function () {
      try { renderHomeGallery(); } catch (e) { /* gallery is decorative */ }
      try { renderPromoRail(); } catch (e) { /* promo rail is decorative */ }
      var overrides = (window.StoreState && window.StoreState.get('app_admin_products', {})) || {};
      if (!overrides || typeof overrides !== 'object') { overrides = {}; }
      // Signature guard: realtime snapshots fire for ANY Firebase change
      // (even an unrelated visitor record) — repaint only on real data change.
      var prodSig = '';
      try {
        var variantOverrides = (window.StoreState && window.StoreState.get('app_admin_variants', {})) || {};
        prodSig = Object.keys(overrides).sort().map(function (k) {
          var o = overrides[k] || {};
          return [k, o.name || '', o.price != null ? o.price : '', o.category || '', o.hidden ? 1 : 0,
            o.best ? 1 : 0, o.featured ? 1 : 0, o.new ? 1 : 0, o.sale ? 1 : 0, o.promo ? 1 : 0, o.rating || '',
            sigHash(o.image || ''), String(o.short || '').length, String(o.description || '').length].join('|');
        }).join(';;') + '##' + Object.keys(variantOverrides).sort().map(function (k) {
          var v = variantOverrides[k] || {};
          return k + ':' + Object.keys(v).sort().map(function (uid) {
            var r = v[uid] || {};
            return uid + '=' + (r.price != null ? r.price : '') + '/' + sigHash(r.image || '') + '/' + (r.available === false ? '0' : '1');
          }).join(',');
        }).join(';;');
      } catch (e) { prodSig = 'err' + Date.now(); }
      if (prodSig === lastProductsSig) { return; }
      lastProductsSig = prodSig;
      // Never wipe a painted catalog because an empty/partial snapshot
      // arrived before the products document finished loading. Covers every
      // grid (home, shop, favorites, admin-created cards).
      if (!Object.keys(overrides).length &&
          document.querySelector('.product-card[data-custom-product="1"], #products .product-card:not([data-key="__template__"]), #productGrid .product-card[data-key], #favGrid .product-card[data-key]')) {
        return;
      }
      var changed = false;

      // Sync admin-created products into shop/favorites grids (public pages).
      Array.prototype.slice.call(document.querySelectorAll('#productGrid, #favGrid')).forEach(function (grid) {
        var template = grid.querySelector('.product-card[data-key]');
        if (!template) { return; }
        var keys = [];
        Object.keys(overrides).forEach(function (key) {
          var o = overrides[key];
          if (o && typeof o === 'object' && ((o._created === true) || o.name || o.price != null || o.category)) { keys.push(key); }
        });
        Array.prototype.forEach.call(grid.querySelectorAll('.product-card[data-custom-product="1"]'), function (card) {
          if (keys.indexOf(card.getAttribute('data-key')) === -1 && card.parentNode) { card.parentNode.removeChild(card); }
        });
        Object.keys(overrides).forEach(function (key) {
          var o = overrides[key];
          if (!o || typeof o !== 'object') { return; }
          // Render any saved product record (created or edited) so nothing is hidden.
          var isProduct = (o._created === true) || o.name || o.price != null || o.category;
          if (!isProduct) { return; }
          // Offers-strip products are shown only in the top strip.
          if (storeFlagOn(o.promo)) {
            Array.prototype.forEach.call(grid.querySelectorAll('.product-card[data-key]'), function (existing) {
              if (existing.getAttribute('data-key') === key && existing.parentNode) { existing.parentNode.removeChild(existing); }
            });
            return;
          }
          var card = null;
          Array.prototype.forEach.call(grid.querySelectorAll('.product-card[data-key]'), function (existing) {
            if (existing.getAttribute('data-key') === key) { card = existing; }
          });
          var isNewCard = !card;
          if (!card) { card = template.cloneNode(true); }
          /* Clones inherit the template's scroll-reveal state; reset it. */
          card.classList.remove('motion-item', 'is-inview');
          if (card.dataset) { delete card.dataset.motionWatched; }
          if (isNewCard) {
            card.removeAttribute('hidden');
            card.setAttribute('aria-hidden', 'false');
            card.setAttribute('data-custom-product', '1');
          }
          card.setAttribute('data-key', key);
          card.setAttribute('data-category', o.category || '');
          card.setAttribute('data-price', o.price != null ? o.price : 0);
          card.setAttribute('data-name', o.name || key);
          card.setAttribute('data-onsale', storeFlagOn(o.sale) ? '1' : '0');
          card.setAttribute('data-new', storeFlagOn(o.new) ? '1' : '0');
          card.setAttribute('data-best', storeFlagOn(o.best) ? '1' : '0');
          card.setAttribute('data-featured', storeFlagOn(o.featured) ? '1' : '0');
          card.setAttribute('data-rating', o.rating || '0');
          var purl = window.productHref(o, key);
          Array.prototype.forEach.call(card.querySelectorAll('a[href]'), function (a) { a.href = purl; a.setAttribute('aria-label', o.name || key); });
          Array.prototype.forEach.call(card.querySelectorAll('.fav-toggle'), function (b) { b.setAttribute('data-key', key); b.setAttribute('aria-label', 'أضف ' + (o.name || key) + ' إلى المفضلة'); });
          var nameEl = card.querySelector('.product-name a') || card.querySelector('.product-name');
          if (nameEl) { nameEl.textContent = o.name || key; }
          var catEl = card.querySelector('.product-cat');
          if (catEl) { catEl.textContent = o.category || ''; }
          var shortEl = card.querySelector('.product-short');
          if (shortEl) { shortEl.textContent = o.short || o.name || key; }
          var priceEl = card.querySelector('.price-now');
          if (priceEl) { var n = o.price != null ? o.price : 0; priceEl.setAttribute('data-mc-price', n); priceEl.textContent = (window.CurrencySystem && window.CurrencySystem.format) ? String(window.CurrencySystem.format(n)).replace(/\.00\b/, '') : String((Number(n)||0).toFixed(2)+' ج.م'); }
          var img = card.querySelector('.product-media img');
          if (img) {
            var rawImg = String(o.image || '');
            var shownImg = window.productImageSrc ? window.productImageSrc(key, rawImg) : rawImg;
            img.removeAttribute('srcset');
            img.alt = o.name || key;
            if (/^idb:/i.test(rawImg) && window.adminImageResolver) { img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='; window.adminImageResolver(rawImg, function(url){ if(url) img.src = url; }); }
            else if (img.getAttribute('src') !== shownImg) {
              if (shownImg !== rawImg) { img.onerror = function(){ this.onerror = null; this.setAttribute('src', rawImg); }; }
              img.setAttribute('src', shownImg || 'data:image/gif;base64,R0lGODlhAQABAAAAACw=');
            }
          }
          var box = card.querySelector('.product-badges');
          if (box) {
            box.innerHTML = '';
            if (storeFlagOn(o.sale)) { var bs = document.createElement('span'); bs.className = 'badge badge-sale'; bs.textContent = 'عروض'; bs.title = 'عروض'; bs.setAttribute('aria-label', 'عروض'); box.appendChild(bs); }
            if (storeFlagOn(o.best)) { var bb = document.createElement('span'); bb.className = 'badge badge-gold'; bb.textContent = 'الأكثر مبيعًا'; bb.title = 'الأكثر مبيعًا'; bb.setAttribute('aria-label', 'الأكثر مبيعًا'); box.appendChild(bb); }
            if (storeFlagOn(o.featured)) { var bf = document.createElement('span'); bf.className = 'badge badge-premium'; bf.textContent = 'منتج ذهبي'; bf.title = 'منتج ذهبي'; bf.setAttribute('aria-label', 'منتج ذهبي'); box.appendChild(bf); }
            if (storeFlagOn(o.new)) { var bn = document.createElement('span'); bn.className = 'badge badge-olive'; bn.textContent = 'جديد'; bn.title = 'جديد'; bn.setAttribute('aria-label', 'جديد'); box.appendChild(bn); }
          }
          card.classList.add('is-visible');
          if (isNewCard) { grid.appendChild(card); }
        });
      });

      var tabs = document.querySelector('.tabs');
      if (!tabs) { return; }
      var panels = Array.prototype.slice.call(document.querySelectorAll('.tab-panel[data-panel]'));
      if (!panels.length) { return; }
      var fallback = null;
      var templates = {};
      panels.forEach(function (panel) {
        Array.prototype.forEach.call(panel.querySelectorAll('.product-card[data-key]'), function (card) {
          var key = card.getAttribute('data-key');
          if (!key) { return; }
          if (!fallback) { fallback = card; }
          if (key === '__template__') { return; }
          if (!templates[key]) { templates[key] = card; }
        });
      });
      if (!fallback) { return; }
      panels.forEach(function (panel) {
        var panelName = panel.getAttribute('data-panel');
        var flagName = panelName === 'gold' ? 'featured' : panelName;
        var grid = panel.querySelector('.product-grid') || panel;
        Array.prototype.forEach.call(grid.querySelectorAll('.product-card[data-key]'), function (card) {
          if (card.getAttribute('data-key') === '__template__') { return; }
          if (card.parentNode) { card.parentNode.removeChild(card); }
        });
        Object.keys(overrides).forEach(function (key) {
          var o = overrides[key];
          if (!o || typeof o !== 'object') { return; }
          var isProduct = (o._created === true) || o.name || o.price != null || o.category;
          if (!isProduct) { return; }
          if (o.hidden) { return; }
          // Products marked for the top offers strip live only in the strip,
          // never in the homepage product tabs.
          if (storeFlagOn(o.promo)) { return; }
          var flags = {
            best: o.best == null ? false : storeFlagOn(o.best),
            featured: o.featured == null ? false : storeFlagOn(o.featured),
            new: o.new == null ? false : storeFlagOn(o.new),
            sale: o.sale == null ? false : storeFlagOn(o.sale)
          };
          var anyFlag = flags.best || flags.featured || flags.new || flags.sale;
          if (!anyFlag) { flags.best = true; }
          if (!flags[flagName]) { return; }
          var product = Object.assign({}, o, { key: key, url: window.productHref(o, key) });
          var card = fallback.cloneNode(true);
          /* Clones inherit the template's scroll-reveal state; reset it. */
          card.classList.remove('motion-item', 'is-inview');
          if (card.dataset) { delete card.dataset.motionWatched; }
          card.removeAttribute('hidden');
          card.setAttribute('aria-hidden', 'false');
          card.setAttribute('data-key', key);
          card.setAttribute('data-category', o.category || '');
          card.setAttribute('data-price', o.price != null ? o.price : 0);
          card.setAttribute('data-name', o.name || key);
          card.setAttribute('data-onsale', flags.sale ? '1' : '0');
          card.setAttribute('data-new', flags.new ? '1' : '0');
          card.setAttribute('data-best', flags.best ? '1' : '0');
          card.setAttribute('data-featured', flags.featured ? '1' : '0');
          card.setAttribute('data-rating', o.rating || '0');
          Array.prototype.forEach.call(card.querySelectorAll('a[href]'), function (a) {
            a.href = product.url || window.productHref(o, key);
            a.setAttribute('aria-label', o.name || key);
          });
          Array.prototype.forEach.call(card.querySelectorAll('.fav-toggle'), function (b) {
            b.setAttribute('data-key', key);
            b.setAttribute('aria-label', 'أضف ' + (o.name || key) + ' إلى المفضلة');
          });
          var box = card.querySelector('.product-badges');
          if (box) {
            box.innerHTML = '';
            if (flags.sale) {
              var sale = box.querySelector('.badge-sale');
              if (sale) { box.appendChild(sale.cloneNode(true)); }
            }
            [['best', 'badge badge-gold', 'الأكثر مبيعًا'],
             ['featured', 'badge badge-premium', 'منتج ذهبي'],
             ['new', 'badge badge-olive', 'وصل حديثًا']].forEach(function (f) {
              if (!flags[f[0]]) { return; }
              var span = document.createElement('span');
              span.className = f[1];
              span.textContent = f[0] === 'new' ? 'جديد' : f[2];
              span.title = f[2];
              span.setAttribute('aria-label', f[2]);
              box.appendChild(span);
            });
          }
          var nameEl = card.querySelector('.product-name a') || card.querySelector('.product-name');
          if (nameEl) { nameEl.textContent = o.name || key; }
          var catEl = card.querySelector('.product-cat');
          if (catEl) { catEl.textContent = o.category || ''; }
          var shortEl = card.querySelector('.product-short');
          if (shortEl) { shortEl.textContent = o.short || o.name || key; }
          var priceEl = card.querySelector('.price-now');
          if (priceEl) {
            var n = o.price != null ? o.price : 0;
            priceEl.setAttribute('data-mc-price', n);
            priceEl.textContent = (window.CurrencySystem && window.CurrencySystem.format)
              ? String(window.CurrencySystem.format(n)).replace(/\.00\b/, '')
              : String((Number(n) || 0).toFixed(2) + ' ج.م');
          }
          var img = card.querySelector('.product-media img');
          if (img) {
            var rawImg = String(o.image || '');
            var shownImg = window.productImageSrc ? window.productImageSrc(key, rawImg) : rawImg;
            img.removeAttribute('srcset');
            img.alt = o.name || key;
            if (/^idb:/i.test(rawImg) && window.adminImageResolver) { img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='; window.adminImageResolver(rawImg, function(url){ if(url) img.src = url; }); }
            else if (img.getAttribute('src') !== shownImg) {
              if (shownImg !== rawImg) { img.onerror = function(){ this.onerror = null; this.setAttribute('src', rawImg); }; }
              img.setAttribute('src', shownImg || 'data:image/gif;base64,R0lGODlhAQABAAAAACw=');
            }
          }
          card.classList.add('is-visible');
          grid.appendChild(card);
        });
      });
      try { document.dispatchEvent(new Event('store:products-rendered')); } catch (e) {}
    };
    window.renderStoreProducts();
    if (window.STORE_READY && typeof window.STORE_READY.then === 'function') { window.STORE_READY.then(function () { try { window.renderCategoryGrid(); window.renderStoreProducts(); } catch (e) {} }).catch(function () {}); }
    // Realtime: when admin data is saved in Firebase, repaint the homepage
    // products automatically for every open visitor without manual action.
    if (window.StoreBackend && typeof window.StoreBackend.realtimeSubscribe === 'function') {
      window.StoreBackend.realtimeSubscribe(function () { try { window.renderCategoryGrid(); window.renderStoreProducts(); } catch (e) {} });
    }
    window.setTimeout(function(){ try{ window.renderCategoryGrid(); window.renderStoreProducts(); }catch(e){} }, 800);
    window.setTimeout(function(){ try{ window.renderCategoryGrid(); window.renderStoreProducts(); }catch(e){} }, 2000);
    window.setTimeout(function(){ try{ window.renderCategoryGrid(); window.renderStoreProducts(); }catch(e){} }, 4500);
    // Reliable fallback: render as soon as data exists, without any click.
    (function(){
      var tries = 0;
      var timer = setInterval(function(){
        tries++;
        try {
          var catData = (window.StoreState && window.StoreState.get('app_admin_categories', [])) || [];
          var prodData = (window.StoreState && window.StoreState.get('app_admin_products', {})) || {};
          var catGrid = document.querySelector('#categories .category-grid');
          var hasCatCards = !!(catGrid && catGrid.querySelector('.category-card'));
          var hasProdCards = document.querySelectorAll('#products .product-card:not([data-key=\"__template__\"])').length > 0;
          var needCats = Array.isArray(catData) && catData.length > 0 && catGrid && !hasCatCards;
          var needProds = prodData && typeof prodData === 'object' && Object.keys(prodData).length > 0 && document.querySelector('.tab-panel[data-panel]') && !hasProdCards;
          if (needCats) { window.renderCategoryGrid(); }
          if (needProds) { window.renderStoreProducts(); }
          if ((!needCats && !needProds) && (hasCatCards || hasProdCards || tries > 10)) {
            // keep checking a bit in case data arrives late
          }
        } catch(e) {}
        if (tries > 40) { clearInterval(timer); }
      }, 1000);
    })();

    /* ---------- Toast ---------- */
    var toastHost = document.getElementById('toastHost');
    window.showToast = function (msg, type) {
        if (!toastHost) { return; }
        var t = document.createElement('div');
        t.className = 'toast' + (type === 'error' ? ' toast-error' : '');
        var icon = document.createElement('i');
        icon.className = 'fa-solid ' + (type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-check');
        var span = document.createElement('span');
        span.textContent = msg;
        t.appendChild(icon);
        t.appendChild(span);
        toastHost.appendChild(t);
        window.requestAnimationFrame(function () { t.classList.add('is-shown'); });
        window.setTimeout(function () {
            t.classList.remove('is-shown');
            window.setTimeout(function () { t.remove(); }, 320);
        }, 3200);
    };

    /* ---------- Header scroll ---------- */
    var header = document.getElementById('site-header');
    if (header) {
        var onScroll = function () { header.classList.toggle('is-scrolled', window.scrollY > 12); };
        onScroll();
        window.addEventListener('scroll', onScroll, { passive: true });
    }

    /* ---------- Header search toggle ---------- */
    var searchToggle = document.getElementById('searchToggle');
    var headerSearch = document.getElementById('headerSearch');
    if (searchToggle && headerSearch) {
        searchToggle.addEventListener('click', function () {
            headerSearch.hidden = !headerSearch.hidden;
            searchToggle.setAttribute('aria-expanded', headerSearch.hidden ? 'false' : 'true');
            if (!headerSearch.hidden) {
                var inp = headerSearch.querySelector('input');
                if (inp) { inp.focus(); }
            }
        });
    }

    /* ---------- Mobile drawer ---------- */
    var menuToggle = document.getElementById('menuToggle');
    var drawer = document.getElementById('mobileDrawer');
    var drawerOverlay = document.getElementById('drawerOverlay');
    function openDrawer() {
        if (!drawer) { return; }
        drawer.classList.add('is-open');
        if (drawerOverlay) { drawerOverlay.classList.add('is-open'); }
        if (menuToggle) { menuToggle.setAttribute('aria-expanded', 'true'); }
        document.body.style.overflow = 'hidden';
    }
    function closeDrawer() {
        if (!drawer) { return; }
        drawer.classList.remove('is-open');
        if (drawerOverlay) { drawerOverlay.classList.remove('is-open'); }
        if (menuToggle) { menuToggle.setAttribute('aria-expanded', 'false'); }
        document.body.style.overflow = '';
    }
    window.closeDrawer = closeDrawer;
    if (menuToggle) { menuToggle.addEventListener('click', openDrawer); }
    if (drawerOverlay) { drawerOverlay.addEventListener('click', closeDrawer); }
    var drawerClose = document.getElementById('drawerClose');
    if (drawerClose) { drawerClose.addEventListener('click', closeDrawer); }
    if (drawer) {
        drawer.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', closeDrawer); });
    }

    /* ---------- Lightbox ---------- */
    var lightbox = document.getElementById('lightbox');
    var lightboxImg = document.getElementById('lightboxImg');
    window.openLightbox = function (src) {
        if (!lightbox || !lightboxImg) { return; }
        lightbox.classList.add('is-loading');
        lightboxImg.onload = function () { lightbox.classList.remove('is-loading'); };
        lightboxImg.onerror = function () { lightbox.classList.remove('is-loading'); };
        lightboxImg.src = src;
        lightbox.classList.add('is-open');
        document.body.style.overflow = 'hidden';
    };
    window.closeLightbox = function () {
        if (!lightbox) { return; }
        lightbox.classList.remove('is-open');
        lightbox.classList.remove('is-loading');
        document.body.style.overflow = '';
    };
    if (lightbox) {
        lightbox.addEventListener('click', function (e) {
            if (e.target === lightbox || e.target.closest('.lightbox-close')) { window.closeLightbox(); }
        });
    }
    document.addEventListener('click', function (e) {
        var item = e.target.closest('.gallery-item');
        if (item) { window.openLightbox(item.getAttribute('data-src')); return; }
        var btn = e.target.closest('.fav-toggle');
        if (btn) {
            e.preventDefault();
            var added = window.toggleFavorite(btn.getAttribute('data-key'));
            window.showToast(added ? 'أُضيف إلى المفضلة' : 'أُزيل من المفضلة');
        }
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { closeDrawer(); window.closeLightbox(); }
    });

    /* ---------- Favorites ---------- */
    function readFavs() {
        return (window.StoreState && window.StoreState.get(FAV_KEY, [])) || [];
    }
    function writeFavs(list) { if (window.StoreState) { window.StoreState.set(FAV_KEY, list); } }
    window.toggleFavorite = function (key) {
        var list = readFavs();
        var i = list.indexOf(key);
        var added = i === -1;
        if (added) { list.push(key); } else { list.splice(i, 1); }
        writeFavs(list);
        syncFavUI();
        return added;
    };
    function syncFavUI() {
        var list = readFavs();
        document.querySelectorAll('.fav-toggle').forEach(function (btn) {
            var on = list.indexOf(btn.getAttribute('data-key')) !== -1;
            btn.classList.toggle('is-fav', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            var icon = btn.querySelector('i');
            if (icon) { icon.className = on ? 'fa-solid fa-heart' : 'fa-regular fa-heart'; }
        });
        var favCount = document.getElementById('favCount');
        if (favCount) {
            favCount.textContent = String(list.length);
            favCount.classList.toggle('is-empty', list.length === 0);
        }
        applyFavGrid();
    }
    function applyFavGrid() {
        var grid = document.getElementById('favGrid');
        if (!grid) { return; }
        var list = readFavs();
        var shown = 0;
        grid.querySelectorAll('.product-card').forEach(function (card) {
            var on = list.indexOf(card.getAttribute('data-key')) !== -1;
            if (card.getAttribute('data-admin-hidden') === '1') { on = false; }
            card.hidden = !on;
            if (on) { shown++; }
        });
        var emptyEl = document.getElementById('favEmpty');
        if (emptyEl) { emptyEl.hidden = shown !== 0; }
    }
    syncFavUI();
    window.updateCartBadge();

    /* ---------- Tabs ---------- */
    document.querySelectorAll('.tabs').forEach(function (tabs) {
        var btns = tabs.querySelectorAll('.tab');
        btns.forEach(function (b) {
            b.addEventListener('click', function () {
                var key = b.getAttribute('data-tab');
                btns.forEach(function (x) {
                    var on = x === b;
                    x.classList.toggle('is-active', on);
                    x.setAttribute('aria-selected', on ? 'true' : 'false');
                });
                var scope = tabs.closest('.section') || document;
                scope.querySelectorAll('.tab-panel').forEach(function (p) {
                    var active = p.getAttribute('data-panel') === key;
                    p.classList.toggle('is-active', active);
                    if (active) {
                        p.querySelectorAll('.reveal').forEach(function (el) { revealNow(el); });
                    }
                });
            });
        });
    });

    /* ---------- Welcome modal ---------- */
    var welcome = document.getElementById('welcomeModal');
    function applyCustomerName(name) {
        var wrap = document.getElementById('customerGreetWrap');
        var el = document.getElementById('customerGreeting');
        if (wrap && el) { el.textContent = name; wrap.hidden = false; }
    }
    if (welcome) {
        var stored = window.CustomerProfile ? window.CustomerProfile.get() : (window.StoreState && window.StoreState.get(NAME_KEY, ''));
        if (stored) {
            applyCustomerName(stored);
        }
        // Ask once per device (versioned) so visitors can be registered.
        if (!window.CustomerProfile || !window.CustomerProfile.hasSeenWelcome()) {
            window.setTimeout(function () {
                if (window.CustomerProfile) { window.CustomerProfile.markWelcomeSeen(); }
                welcome.classList.add('is-open');
            }, 900);
        }
        var welcomeForm = document.getElementById('welcomeForm');
        if (welcomeForm) {
            welcomeForm.addEventListener('submit', function (e) {
                e.preventDefault();
                var input = document.getElementById('welcomeName');
                var v = input ? input.value.trim() : '';
                if (!v) { if (input) { input.focus(); } return; }
                if (window.CustomerProfile) { window.CustomerProfile.set(v); }
                    if (window.VisitorProfile && window.VisitorProfile.register) { window.VisitorProfile.register(v, ''); }
                applyCustomerName(v);
                welcome.classList.remove('is-open');
                window.showToast('أهلاً بك يا ' + v + ' في عالم الهاشمي');
            });
        }
        var skip = document.getElementById('welcomeSkip');
        if (skip) { skip.addEventListener('click', function () { welcome.classList.remove('is-open'); }); }
        document.addEventListener('admin:applied', function () {
            var remoteName = window.StoreState && window.StoreState.get(NAME_KEY, '');
            if (remoteName && window.CustomerProfile && !window.CustomerProfile.get()) {
                window.CustomerProfile.set(remoteName);
                applyCustomerName(remoteName);
                welcome.classList.remove('is-open');
            }
        });
    }

    /* ---------- Contact form ---------- */
    var contactForm = document.getElementById('contactForm');
    if (contactForm) {
        var savedCustomerName = window.CustomerProfile ? window.CustomerProfile.get() : '';
        var contactName = document.getElementById('c-name');
        if (contactName && !contactName.value && savedCustomerName) { contactName.value = savedCustomerName; }
        contactForm.addEventListener('submit', function (e) {
            e.preventDefault();
            var alertBox = document.getElementById('contactAlert');
            var btn = document.getElementById('contactSubmit');
            function fieldVal(id) { var n = document.getElementById(id); return n ? n.value.trim() : ''; }
            var name = fieldVal('c-name');
            var phone = fieldVal('c-phone');
            var email = fieldVal('c-email');
            var typeEl = document.getElementById('c-type');
            var msgType = typeEl ? typeEl.value : 'استفسار';
            var orderRef = fieldVal('c-order');
            var message = fieldVal('c-message');
            if (window.CustomerProfile && name) { window.CustomerProfile.set(name); }
            function showAlert(text, isError) {
                if (!alertBox) { return; }
                alertBox.textContent = text;
                alertBox.hidden = false;
                alertBox.classList.toggle('is-error', !!isError);
                alertBox.classList.toggle('is-success', !isError);
            }
            if (!name || !phone || !message) { showAlert('يرجى إكمال الاسم ورقم الواتساب والرسالة.', true); return; }
            if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showAlert('يرجى إدخال بريد إلكتروني صحيح.', true); return; }
            if (!window.DataSystem) { showAlert('تعذّر الإرسال، حدّث الصفحة وحاول مرة أخرى.', true); return; }
            if (btn) { btn.disabled = true; }

            var record = {
                name: name,
                phone: phone,
                messageType: msgType,
                orderRef: orderRef,
                body: message,
                status: 'NEW',
                staffName: '',
                statusAt: ''
            };
            var key = 'msg-' + window.randomHex(12);

            window.DataSystem.set('messages', key, record).then(function (r) {
                if (!r || !r.success) { throw new Error('save'); }
                if (window.MessagesSystem) {
                    var fields = [
                        { label: 'الاسم', value: name, type: 'text' },
                        { label: 'رقم الواتساب', value: phone, type: 'tel' },
                        { label: 'نوع الرسالة', value: msgType, type: 'select' },
                        { label: 'الرسالة', value: message, type: 'textarea' }
                    ];
                    if (orderRef) { fields.push({ label: 'رقم الطلب', value: orderRef, type: 'text' }); }
                    if (email) { fields.push({ label: 'البريد الإلكتروني', value: email, type: 'email' }); }
                    return window.MessagesSystem.submit(fields, contactForm).catch(function () { return null; });
                }
                return null;
            }).then(function () {
                if (btn) { btn.disabled = false; }
                contactForm.reset();
                showAlert('تم إرسال رسالتك بنجاح، سنتواصل معك قريباً.', false);
            }).catch(function () {
                if (btn) { btn.disabled = false; }
                showAlert('تعذّر إرسال الرسالة، حاول مرة أخرى.', true);
            });
        });
    }

    /* ---------- Managed site preferences ---------- */
    if (window.DataSystem) {
        window.DataSystem.get('operations_settings', 'main').then(function (result) {
            if (!result || !result.exists || !result.data_json) { return; }
            var data = {};
            try { data = JSON.parse(result.data_json) || {}; } catch (error) { data = {}; }
            if (data.logoUrl) {
                document.querySelectorAll('.brand-logo-img').forEach(function (image) { image.src = data.logoUrl; });
            }
            if (data.brandIcon) {
                document.querySelectorAll('.brand-mark i, .welcome-mark i').forEach(function (icon) { icon.className = 'fa-solid ' + data.brandIcon; });
            }
            if (data.whatsapp) {
                document.querySelectorAll('a[href*="wa.me/201131327167"]').forEach(function (link) {
                    var suffix = link.href.indexOf('?') !== -1 ? link.href.slice(link.href.indexOf('?')) : '';
                    link.href = 'https://wa.me/' + String(data.whatsapp).replace(/\D/g, '') + suffix;
                });
            }
            if (data.contactPhone) {
                var digits = String(data.contactPhone).replace(/\D/g, '');
                document.querySelectorAll('a[href="tel:+201131327167"]').forEach(function (link) { link.href = 'tel:+' + (digits.indexOf('0') === 0 ? '20' + digits.slice(1) : digits); });
            }
            var order = [];
            var hidden = [];
            try { order = JSON.parse(data.sectionOrderJson || '[]'); } catch (error) { order = []; }
            try { hidden = JSON.parse(data.hiddenSectionsJson || '[]'); } catch (error) { hidden = []; }
            var main = document.querySelector('main#top');
            if (main && order.length) {
                var nodes = {
                    hero: main.querySelector('.hero'),
                    ticker: main.querySelector('.ticker'),
                    categories: main.querySelector('#categories'),
                    products: main.querySelector('#products'),
                    reviews: main.querySelector('#reviews'),
                    why: main.querySelector('#why'),
                    story: main.querySelector('#story'),
                    gallery: main.querySelector('#gallery'),
                    contact: main.querySelector('#contact')
                };
                var tickerResume = null;
                if (typeof window.tickerSnapshot === 'function') {
                    var tickerTrack = main.querySelector('.ticker-track');
                    tickerResume = tickerTrack ? window.tickerSnapshot(tickerTrack) : null;
                }
                order.forEach(function (key) { if (nodes[key]) { main.appendChild(nodes[key]); } });
                Object.keys(nodes).forEach(function (key) { if (nodes[key]) { nodes[key].hidden = hidden.indexOf(key) !== -1; } });
                if (tickerResume && typeof window.startTickerMarquee === 'function') { window.startTickerMarquee(tickerResume); }
            }
        }).catch(function () {});
    }

    /* ---------- Reviews: عرض المزيد ---------- */
    document.querySelectorAll('.review-text').forEach(function (t) {
        var text = t.textContent || '';
        if (text.length <= 180) { return; }
        t.classList.add('is-clamped');
        var btn = t.parentElement ? t.parentElement.querySelector('.review-more') : null;
        if (!btn) { return; }
        btn.hidden = false;
        btn.addEventListener('click', function () {
            var collapsed = t.classList.toggle('is-clamped');
            btn.textContent = collapsed ? 'عرض المزيد' : 'عرض أقل';
        });
    });

    /* ---------- Currency ---------- */
    if (window.CurrencySystem && typeof window.CurrencySystem.refreshPrices === 'function') {
        window.CurrencySystem.refreshPrices();
    }

    /* ---------- Instant refresh when the admin saves ---------- */
    // The admin panel applies its changes synchronously and emits this event.
    // No polling: prices, names, categories and filters update in the same tick.
    document.addEventListener('admin:applied', function () {
        if (window.CurrencySystem && typeof window.CurrencySystem.refreshPrices === 'function') {
            window.CurrencySystem.refreshPrices();
        }
        if (typeof window.renderCategoryGrid === 'function') { window.renderCategoryGrid(); }
        if (typeof window.renderStoreProducts === 'function') { window.renderStoreProducts(); }
        // The admin panel can restore a hidden product; re-check the favourite
        // list so restored cards do not appear here unless they are actually
        // in the customer's favourites.
        if (document.getElementById('favGrid')) { syncFavUI(); }
    });

    /* ---------- Hidden edge handles for WhatsApp + admin ---------- */
    (function () {
        function addPeek(id, side, target, label, icon) {
            var btn = document.getElementById(id);
            if (btn) { return btn; }
            btn = document.createElement('button');
            btn.type = 'button';
            btn.id = id;
            btn.className = 'edge-peek edge-peek--' + side;
            btn.title = label;
            btn.setAttribute('aria-label', label);
            btn.setAttribute('aria-expanded', 'false');
            btn.setAttribute('aria-controls', target.slice(1));
            btn.innerHTML = '<i class="' + icon + '" aria-hidden="true"></i>';
            document.body.appendChild(btn);
            return btn;
        }

        var waPeek = addPeek('waPeek', 'left', '.wa-float', 'إظهار زر واتساب', 'fa-brands fa-whatsapp');
        function bind(peek, selector) {
            if (!peek) { return; }
            var target = document.querySelector(selector);
            if (target && !target.id) { target.id = selector.slice(1); }
            peek.addEventListener('click', function () {
                target = document.querySelector(selector) || target;
                if (!target) { return; }
                var revealed = target.classList.toggle('is-revealed');
                peek.setAttribute('aria-expanded', revealed ? 'true' : 'false');
                if (revealed && target.focus) { target.focus({ preventScroll: true }); }
            });
        }

        bind(waPeek, '.wa-float');

        function closeAll() {
            document.querySelectorAll('.wa-float.is-revealed, .ad-fab.is-revealed').forEach(function (el) {
                el.classList.remove('is-revealed');
            });
            if (waPeek) { waPeek.setAttribute('aria-expanded', 'false'); }
        }

        document.addEventListener('click', function (event) {
            if (event.target.closest('#waPeek, .wa-float')) { return; }
            closeAll();
        });
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') { closeAll(); }
        });
    })();
});

/* Public shim for product detail pages (no admin.js needed). */
(function(){
  function digits(value) { return String(value == null ? '' : value).replace(/\D/g, ''); }
  // The admin panel is lazy-loaded now, so the public pages must apply the
  // few store settings themselves: logo, WhatsApp/phone links and footer note.
  function applyStorefrontSettings() {
    var settings = (window.StoreState && window.StoreState.get('app_admin_settings', {})) || {};
    if (!settings || typeof settings !== 'object') { return; }
    if (settings.title) {
      var path = (location.pathname || '').toLowerCase();
      if (path === '/' || path.endsWith('/index.html') || path === '') { document.title = settings.title; }
    }
    if (settings.logo) {
      Array.prototype.forEach.call(document.querySelectorAll('.brand-logo-img'), function (img) {
        if (window.adminImageResolver) {
          window.adminImageResolver(settings.logo, function (url) {
            if (!url) { return; }
            img.removeAttribute('srcset'); img.src = url;
          });
        } else {
          img.removeAttribute('srcset'); img.src = settings.logo;
        }
      });
    }
    var whatsapp = digits(settings.whatsapp);
    if (whatsapp) {
      Array.prototype.forEach.call(document.querySelectorAll('a[href*="wa.me/"]'), function (link) {
        link.href = 'https://wa.me/' + whatsapp;
      });
    }
    var phone = digits(settings.phone);
    if (phone) {
      Array.prototype.forEach.call(document.querySelectorAll('a[href^="tel:"]'), function (link) {
        link.href = 'tel:' + phone;
      });
    }
    if (settings.footerNote) {
      var notes = document.querySelectorAll('.footer-bottom span');
      if (notes.length > 1) { notes[1].textContent = settings.footerNote; }
    }
  }
  window.applyStorefrontSettings = applyStorefrontSettings;
  function scheduleSettings() { window.setTimeout(applyStorefrontSettings, 0); }
  document.addEventListener('DOMContentLoaded', scheduleSettings);
  document.addEventListener('admin:applied', scheduleSettings);
  window.addEventListener('storage', function (event) {
    if (!event.key || event.key === 'app_admin_settings' || event.key === null) { scheduleSettings(); }
  });
  if (window.STORE_READY && typeof window.STORE_READY.then === 'function') {
    window.STORE_READY.then(scheduleSettings, scheduleSettings);
  }
  window.setTimeout(applyStorefrontSettings, 1200);

  if (!window.adminIsUploadedRef) window.adminIsUploadedRef = function(v){ return /^(?:(?:\.\.\/)*backend\/uploads\/|idb:|data:)/i.test(String(v||'')); };
  if (!window.adminImageResolver) window.adminImageResolver = function(v, cb){
    var s = String(v || '');
    if (!s) { cb(''); return; }
    if (s.indexOf('data:') === 0) { cb(s); return; }
    // idb: uploads only ever existed in the admin panel's own browser; like
    // admin.js resolveImage(), report them as unresolved instead of handing
    // the page an invalid idb: URL it would paint as a broken image.
    if (s.indexOf('idb:') === 0) { cb(''); return; }
    cb(s);
  };
  if (!window.adminProductState) window.adminProductState = function(key){
    if(!key) return null;
    var overrides = (window.StoreState && window.StoreState.get('app_admin_products',{})) || {};
    var o = overrides[key] || {};
    var product = Object.assign({}, o, {key:key});
    var vOverrides = (window.StoreState && window.StoreState.get('app_admin_variants',{})) || {};
    var variants = [];
    var ov = vOverrides[key] || {};
    Object.keys(ov).forEach(function(uid){ var row = ov[uid]; if(row) variants.push(Object.assign({uid:uid}, row)); });
    // Same rule as admin.js variantsForSite(): a product-level photo wins over
    // the (often empty) package photos, otherwise cart items are saved with
    // an empty image and every basket view shows a blank thumbnail.
    if (o.image) {
      variants.forEach(function (v) { v.image = o.image; });
    }
    var galleries = (window.StoreState && window.StoreState.get('app_admin_galleries',{})) || {};
    return { product: product, variants: variants, overrides: o, gallery: Array.isArray(galleries[key]) ? galleries[key].slice() : [], galleryOverride: Object.prototype.hasOwnProperty.call(galleries, key) };
  };
  // Best available photo for a cart/order item. Items saved before this fix
  // (and items whose package has no photo of its own) carry image:'' — fall
  // back to the product photo by key, by variant uid, then by product name.
  window.resolveItemImage = function (item) {
    function usable(v) {
      var s = String(v == null ? '' : v);
      if (!s || s === 'data:image/gif;base64,R0lGODlhAQABAAAAACw=') { return ''; }
      if (/^idb:/i.test(s)) { return ''; }
      return s;
    }
    if (!item) { return ''; }
    if (typeof item === 'string') { return usable(item); }
    var direct = usable(item.image);
    if (direct) { return direct; }
    var products = (window.StoreState && window.StoreState.get('app_admin_products', {})) || {};
    var variantsMap = (window.StoreState && window.StoreState.get('app_admin_variants', {})) || {};
    function productImageFor(key) {
      var p = products[key];
      if (!p) { return ''; }
      var raw = usable(p.image);
      if (!raw) { return ''; }
      // Same HTTP-cached URL the product cards use (never megabytes of
      // base64 inside the basket / receipts storage).
      return window.productImageSrc ? window.productImageSrc(key, raw) : raw;
    }
    var key = String(item.key || item.productKey || '');
    if (key) {
      var byKey = productImageFor(key);
      if (byKey) { return byKey; }
    }
    var uid = String(item.uid || '');
    if (uid) {
      var foundKey = '';
      Object.keys(variantsMap).forEach(function (k) {
        if (!foundKey && variantsMap[k] && variantsMap[k][uid]) { foundKey = k; }
      });
      if (foundKey) {
        var variantImage = usable(variantsMap[foundKey][uid].image);
        if (variantImage) { return variantImage; }
        var byUid = productImageFor(foundKey);
        if (byUid) { return byUid; }
      }
    }
    var name = String(item.name || '');
    if (name) {
      var bestKey = '';
      var bestLen = 0;
      Object.keys(products).forEach(function (k) {
        var p = products[k];
        if (!p || !p.name || !usable(p.image)) { return; }
        if (name.indexOf(String(p.name)) === 0 && String(p.name).length > bestLen) {
          bestKey = k; bestLen = String(p.name).length;
        }
      });
      if (bestKey) { return productImageFor(bestKey); }
    }
    return '';
  };
  if (!window.adminApplyCustomDetail) window.adminApplyCustomDetail = function(root, product){
    if(!root || !product) return;
    var p = product;
    root.setAttribute('data-product-key', p.key || root.getAttribute('data-product-key') || '');
    root.setAttribute('data-product-name', p.name || '');
    root.setAttribute('data-product-price', p.price != null ? p.price : 0);
    var nameEl = root.querySelector('.product-title'); if(nameEl) nameEl.textContent = p.name || nameEl.textContent;
    var catEl = root.querySelector('.product-cat'); if(catEl && p.category) catEl.textContent = p.category;
    var shortEl = root.querySelector('.product-short'); if(shortEl && (p.short || p.name)) shortEl.textContent = p.short || p.name;
    var bc = document.querySelector('#pdBreadcrumbCurrent'); if(bc && p.name) bc.textContent = p.name;
    var priceEl = root.querySelector('.price-now'); if(priceEl && p.price != null){ priceEl.setAttribute('data-mc-price', p.price); priceEl.textContent = String(p.price); }
    var img = document.getElementById('pdMainImage'); if(img && p.image){ img.removeAttribute('srcset'); img.src = p.image; img.alt = p.name || ''; }
    var thumb = root.querySelector('.pd-thumb img'); if(thumb && p.image){ thumb.removeAttribute('srcset'); thumb.src = p.image; thumb.alt = p.name || ''; }
  };
})();
