/*
 * Store admin panel.
 * Bottom-right launcher -> password gate -> tabbed dashboard.
 *
 * Everything the admin edits is saved to Realtime Database through
 * StoreState and re-applied to the storefront on every page load: prices,
 * packages, categories, images, orders, comments and site settings.
 */
(function (global, doc) {
  'use strict';

  var AUTH_KEY = 'app_admin_auth';
  var SETTINGS_KEY = 'app_admin_settings';
  var PRODUCTS_KEY = 'app_admin_products';
  var CATS_KEY = 'app_admin_categories';
  var VARIANTS_KEY = 'app_admin_variants';
  var GALLERY_KEY = 'app_admin_galleries';
  var ORDERS_KEY = 'app_admin_orders';
  var COMMENTS_KEY = 'app_admin_comments';
  var MESSAGES_KEY = 'app_admin_messages';
  var SPEC_DEFS_KEY = 'app_admin_product_fields';

  // The storefront sections are simply product flags. The same names are
  // used in shop.html (data-best / data-featured / data-new / data-onsale) and
  // in the homepage tab panels (data-panel="best|gold|new|sale").
  var FLAGS = [
    { key: 'best', attr: 'data-best', label: 'الأكثر مبيعًا', badge: 'badge badge-gold', panel: 'best' },
    { key: 'featured', attr: 'data-featured', label: 'منتج ذهبي', badge: 'badge badge-premium', panel: 'gold' },
    { key: 'new', attr: 'data-new', label: 'وصل حديثًا', badge: 'badge badge-olive', panel: 'new' },
    { key: 'sale', attr: 'data-onsale', label: 'عروض', badge: 'badge badge-sale', panel: 'sale' },
    // Top offers strip (promo rail above categories) — completely separate from
    // the "sale" flag that feeds the offers tab and the shop offers filter.
    { key: 'promo', attr: 'data-promo', label: 'شريط العروض (فوق)', badge: '', panel: '' }
  ];

  var DATA = global.STORE_DATA || { products: [], categories: [], variants: {}, images: [] };

  var DEFAULT_SPEC_DEFINITIONS = [
    { fieldKey: 'source', label: 'المصدر', fieldType: 'text', active: true, sortOrder: 10 },
    { fieldKey: 'origin', label: 'البلد', fieldType: 'text', active: true, sortOrder: 20 },
    { fieldKey: 'color', label: 'اللون', fieldType: 'text', active: true, sortOrder: 30 },
    { fieldKey: 'texture', label: 'القوام', fieldType: 'text', active: true, sortOrder: 40 },
    { fieldKey: 'taste', label: 'المذاق', fieldType: 'text', active: true, sortOrder: 50 },
    { fieldKey: 'shelf', label: 'مدة الصلاحية', fieldType: 'text', active: true, sortOrder: 60 },
    { fieldKey: 'storage', label: 'طريقة الحفظ', fieldType: 'text', active: true, sortOrder: 70 },
    { fieldKey: 'organic', label: 'عضوي', fieldType: 'text', active: true, sortOrder: 80 }
  ];

  var TABS = [
    { id: 'overview', label: 'نظرة عامة', icon: 'gauge-high' },
    { id: 'categories', label: 'الأقسام', icon: 'layer-group' },
    { id: 'products', label: 'المنتجات', icon: 'jar' },
    { id: 'promo', label: 'العروض', icon: 'tag' },
    { id: 'packages', label: 'العبوات', icon: 'box-open' },
    { id: 'images', label: 'الصور', icon: 'images' },
    { id: 'orders', label: 'الطلبات', icon: 'receipt' },
    { id: 'receipts', label: 'الفواتير', icon: 'file-invoice' },
    { id: 'comments', label: 'التعليقات', icon: 'comments' },
    { id: 'messages', label: 'الرسائل', icon: 'envelope' },
    { id: 'settings', label: 'الإعدادات', icon: 'sliders' },
    { id: 'backup', label: 'النسخ', icon: 'file-export' },
  ];

  var DEFAULT_SETTINGS = {
    title: 'الهاشمي للعسل الجبلي | عسل جبلي خام طبيعي في مصر والدفع عند الاستلام',
    whatsapp: '201131327167',
    phone: '+201131327167',
    footerNote: 'الدفع عند الاستلام متاح لجميع محافظات مصر.',
    logo: 'assets/images/logo/logo-800.avif',
    mylerzWebhookUrl: 'https://shipblu-platform.shipblu-worker.workers.dev/api/webhooks/store',
    mylerzWebhookKey: 'store_03534d7844becd4ed6e9511ba24407f7721f8b5ec0c8f966',
    mylerzAdminToken: ''
  };

  // منصة إدارة الشحن (Mylerz) — كل الشحن الفعلي بيتم من هنا (مش من لوحة المتجر)
  var SHIPPING_PANEL_URL = 'https://shipblu-platform.shipblu-worker.workers.dev';
  // مفتاح الـ webhook بين المتجر والمنصة (نفس STORE_API_KEY في المنصة)
  var DEFAULT_STORE_KEY = 'store_03534d7844becd4ed6e9511ba24407f7721f8b5ec0c8f966';

  var activeTab = 'overview';
  var packageProduct = (DATA.products[0] || {}).key || '';
  var imageCategory = '';
  var imageProduct = '';
  var activeImageInput = null;
  var editingProductKey = '';
  var CUSTOM_SHELL = 'product.html';
  var analyticsPeriod = 'month';
  var activeChatKey = '';
  var chatUnsubscribe = null;
  var refs = {};

  // New products are stored as full records in the same products map as the
  // edits to the built-in catalogue. This gives the rest of the site one list
  // to read, so a product added here behaves exactly like an original one.
  function customProductUrl(key) {
    return CUSTOM_SHELL + '?product=' + encodeURIComponent(key || '');
  }

  function getAllProducts() {
    var overrides = read(PRODUCTS_KEY, {});
    if (!overrides || typeof overrides !== 'object') { overrides = {}; }
    var list = (DATA.products || []).map(function (p) {
      return Object.assign({}, p, overrides[p.key] || {}, { key: p.key, _created: false });
    });
    Object.keys(overrides).forEach(function (key) {
      var item = overrides[key];
      if (!item || !item._created) { return; }
      list.push(Object.assign({}, item, {
        key: key,
        url: item.url || customProductUrl(key),
        _created: true
      }));
    });
    return list;
  }

  global.adminAllProducts = getAllProducts;

  /* ---------- helpers ---------- */
  function state() { return global.StoreState || null; }

  function read(key, fallback) {
    if (global.StoreState) { return global.StoreState.get(key, fallback); }
    return fallback;
  }

  function write(key, value) {
    if (global.StoreState) { global.StoreState.set(key, value); }
  }

  function getSpecDefinitions() {
    var saved = read(SPEC_DEFS_KEY, null);
    if (!Array.isArray(saved) || !saved.length) { return DEFAULT_SPEC_DEFINITIONS.map(function (item) { return Object.assign({}, item); }); }
    return saved.map(function (item, index) {
      return {
        fieldKey: String(item.fieldKey || ('field-' + index)),
        label: String(item.label || item.fieldKey || 'حقل'),
        fieldType: ['text', 'number', 'boolean', 'percentage'].indexOf(item.fieldType) !== -1 ? item.fieldType : 'text',
        active: item.active !== false,
        sortOrder: Number(item.sortOrder) || ((index + 1) * 10)
      };
    });
  }

  global.adminGetSpecDefinitions = getSpecDefinitions;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Only real web links survive; javascript:/data:/vbscript: URLs are dropped
  // (they would execute in the admin panel when clicked).
  function safeUrl(value) {
    var url = String(value == null ? '' : value).trim();
    if (!url) { return ''; }
    var compact = url.replace(/[\s\u0000-\u001f]+/g, '');
    if (/^(?:javascript|data|vbscript|file):/i.test(compact)) { return ''; }
    return url;
  }

  function money(value) {
    var n = Number(value) || 0;
    var text = (global.CurrencySystem && global.CurrencySystem.format)
      ? global.CurrencySystem.format(n) : (n.toFixed(2) + ' ج.م');
    return String(text).replace(/\.00\b/, '');
  }

  function isInShop() {
    return /\/shop\/[^/]+\.html(?:[?#]|$)/i.test(global.location.pathname + global.location.search);
  }

  function sitePath(path) {
    var value = String(path || '');
    // Leave already-relative paths (../ or ./) and absolute/data URLs alone.
    if (!value || /^(?:https?:|data:|#|\/|\.\.?\/)/i.test(value)) return value;
    return (isInShop() ? '../' : '') + value;
  }

  function localPath(path) {
    var value = String(path || '');
    if (!value || /^(?:https?:|data:|#|\/|\.\.?\/)/i.test(value)) return value;
    return (isInShop() ? '../' : '') + value;
  }

  function digits(value) { return String(value || '').replace(/\D/g, ''); }

  function statusCode(value) {
    var map = {
      'جديد': 'NEW', 'تمت الموافقة': 'OPENED', 'تم التواصل': 'CONTACTED', 'تم الحجز': 'RESERVED',
      'قيد التجهيز': 'PACKING', 'تم الشحن': 'OUT_FOR_DELIVERY',
      'مكتمل': 'DELIVERED', 'ملغي': 'CANCELLED', 'مرفوض': 'REJECTED'
    };
    var code = String(value || '');
    if (code === 'APPROVED') { return 'OPENED'; }
    if (code === 'READY') { return 'PACKING'; }
    return ['NEW', 'OPENED', 'CONTACTED', 'RESERVED', 'PACKING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PAID', 'REJECTED', 'CANCELLED'].indexOf(code) !== -1
      ? code : (map[code] || 'NEW');
  }

  function notify(message) {
    if (global.showToast) global.showToast(message); else global.alert(message);
  }

  /* ---------- Shipping platform (ShipBlu gateway) ---------- */
  // Orders are shipped from here instead of being "approved": the click
  // creates a real AWB through the linked shipping platform, and the
  // shipment can be cancelled at ShipBlu or deleted from the panel again.
  function mylerzSettings() { return read(SETTINGS_KEY, {}) || {}; }

  function mylerzBaseUrl() {
    var url = String(mylerzSettings().mylerzWebhookUrl || '').trim() || 'https://shipblu-platform.shipblu-worker.workers.dev/api/webhooks/store';
    try { return new global.URL(url).origin; } catch (error) { return SHIPPING_PANEL_URL; }
  }

  function mylerzToken() { return String(mylerzSettings().mylerzAdminToken || '').trim(); }

  // Legacy compatibility
  function shipbluToken() { return mylerzToken(); }
  function shipbluSettings() { return mylerzSettings(); }

  function gatewayError(err) {
    if (err && err.payload && err.payload.errors && err.payload.errors.length) {
      return err.payload.errors.join('، ');
    }
    if (err && err.payload && err.payload.error) { return err.payload.error; }
    return (err && err.message) || 'تعذر الاتصال بمنصة الشحن';
  }

  // Primary: readable JSON call (works when the gateway answers CORS or is
  // same-origin). POSTs fall back to a preflight-free opaque call so a
  // gateway without CORS handling still receives ship/cancel requests.
  function gatewayRequest(path, method, body, useFallback) {
    var headers = {};
    var token = mylerzToken();
    if (method !== 'GET') { headers['Content-Type'] = 'application/json'; }
    if (token) { headers['x-admin-token'] = token; }
    var options = { method: method, headers: headers, keepalive: true };
    if (body !== undefined) { options.body = JSON.stringify(body || {}); }
    try {
      if (typeof global.AbortController === 'function') {
        var controller = new global.AbortController();
        options.signal = controller.signal;
        global.setTimeout(function () { try { controller.abort(); } catch (e) { /* ignore */ } }, 8000);
      }
    } catch (error) { /* send without the timeout guard */ }
    return fetch(mylerzBaseUrl() + path, options).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (json) {
        if (!response.ok || json.success === false) {
          var err = new Error(json.error || ('Gateway ' + response.status));
          err.payload = json;
          throw err;
        }
        return json;
      });
    }).catch(function (err) {
      if (useFallback && method === 'POST' && !(err && err.payload)) {
        var fbBody = Object.assign({}, body || {});
        if (token) { fbBody.adminToken = token; }
        return fetch(mylerzBaseUrl() + path, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify(fbBody),
          mode: 'no-cors',
          keepalive: true
        }).then(function () { return { success: true, opaque: true }; });
      }
      throw err;
    });
  }

  function orderShipPayload(o) {
    var qty = Number(o.qty) || 0;
    if (!qty && Array.isArray(o.items)) {
      qty = o.items.reduce(function (sum, it) { return sum + (Number(it.qty) || 1); }, 0);
    }
    var weight = 0.5;
    var firstSize = (Array.isArray(o.items) && o.items[0]) ? String(o.items[0].size || '') : '';
    if (/كجم|كيلو|kg/i.test(firstSize) || firstSize.indexOf('1000') > -1) { weight = 1; }
    else if (firstSize.indexOf('250') > -1) { weight = 0.25; }
    else if (firstSize.indexOf('500') > -1) { weight = 0.5; }
    return {
      customerName: o.customer || '',
      phone: digits(o.phone || ''),
      externalRef: o.orderRef || o.id || '',
      cod: Number(o.total) || 0,
      firstLine: o.firstLine || o.address || '',
      buildingNumber: o.buildingNumber || '',
      city: o.city || o.cityName || '',
      zone: o.zone || '',
      description: String(o.itemsSummary || o.product || '').split('\n')[0].slice(0, 140),
      itemsCount: qty || 1,
      unitWeightKg: weight,
      notes: o.note || '',
      allowToOpenPackage: false
    };
  }

  function findOrderById(orders, id) {
    var found = null;
    (orders || []).forEach(function (o) { if (String(o.id) === String(id)) { found = o; } });
    return found;
  }

  function patchOrder(orderId, patch, message) {
    var orders = read(ORDERS_KEY, []);
    if (!Array.isArray(orders)) { orders = []; }
    var updated = findOrderById(orders, orderId);
    if (!updated) { return null; }
    Object.keys(patch || {}).forEach(function (key) { updated[key] = patch[key]; });
    write(ORDERS_KEY, orders);
    if (global.StoreBackend && global.StoreBackend.adminUpdateOrder) {
      global.StoreBackend.adminUpdateOrder(orderId, Object.assign({}, patch, { skipTimeline: true })).catch(function () {});
    }
    if (message) { commit(message, true); }
    return updated;
  }

  function timelineWith(order, statusCodeValue, by) {
    var timeline = [];
    try { timeline = JSON.parse(order.timelineJson || '[]'); } catch (error) { timeline = []; }
    if (!Array.isArray(timeline)) { timeline = []; }
    timeline.push({ status: statusCodeValue, at: new Date().toISOString(), by: by || 'الإدارة' });
    return JSON.stringify(timeline);
  }

  // After a ShipBlu cancel/delete the AWB no longer exists, so the order goes
  // back to "being prepared" and can be shipped again.
  function revertShipment(orderId, mode) {
    var orders = read(ORDERS_KEY, []);
    if (!Array.isArray(orders)) { orders = []; }
    var current = findOrderById(orders, orderId);
    if (!current) { return; }
    var patch = {
      status: 'قيد التجهيز',
      statusCode: 'OPENED',
      ShipBluPrevTrackingNumber: current.ShipBluTrackingNumber || '',
      ShipBluShipmentId: '',
      ShipBluTrackingNumber: '',
      timelineJson: timelineWith(current, 'OPENED')
    };
    if (mode === 'cancelled') { patch.ShipBluCancelledAt = new Date().toISOString(); }
    if (mode === 'deleted') { patch.ShipBluDeletedAt = new Date().toISOString(); }
    patchOrder(orderId, patch, mode === 'cancelled' ? 'تم إلغاء الشحنة في ShipBlu ورجع الطلب لقيد التجهيز' : 'تم حذف الشحنة ورجع الطلب لقيد التجهيز');
  }

  /* ---------- Dropped images ---------- */
  // Uploaded photos are compressed to JPEG data URLs and saved inside the
  // product/settings records in Realtime Database. No Storage or billing needed.
  var UPLOADS_KEY = 'app_admin_uploads';
  var uploadCache = {};

  function allUploads() { return Promise.resolve({}); }
  function writeUploads() { return Promise.resolve(); }
  function wipeUploads() { uploadCache = {}; return Promise.resolve(); }
  function readUpload() { return Promise.resolve(null); }
  function saveUpload(dataUrl) {
    var id = 'up_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    uploadCache[id] = dataUrl;
    return Promise.resolve(id);
  }

  // Resize/compress photos before saving. This keeps quality good but avoids
  // storing very large base64 images in Firebase (better performance/SEO).
  function fileToJpeg(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//i.test(file.type || '')) { reject(new Error('Not an image')); return; }
      var reader = new global.FileReader();
      reader.onerror = function () { reject(new Error('Read failed')); };
      reader.onload = function () {
        var img = new global.Image();
        img.onerror = function () { reject(new Error('Decode failed')); };
        img.onload = function () {
          var maxDim = 960;
          var scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          var canvas = doc.createElement('canvas');
          var ctx = canvas.getContext('2d');
          if (!ctx) { resolve(reader.result); return; }
          function render(s, quality) {
            canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * s));
            canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * s));
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL('image/jpeg', quality);
          }
          var quality = 0.78;
          var out = render(scale, quality);
          // Keep payload reasonable for Firebase Realtime Database.
          while (out.length > 180000 && quality > 0.50) {
            quality -= 0.08;
            out = render(scale, quality);
          }
          while (out.length > 180000 && scale > 0.35) {
            scale *= 0.82;
            quality = Math.max(quality, 0.62);
            out = render(scale, quality);
          }
          resolve(out);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function storeDroppedFile(file) {
    return fileToJpeg(file).then(function (dataUrl) {
      if (global.StoreBackend && global.StoreBackend.enabled()) {
        return global.StoreBackend.uploadDataUrl(dataUrl, (file && file.name) || 'upload.jpg')
          .then(function (url) { return url || dataUrl; })
          .catch(function () { return dataUrl; });
      }
      // Static-demo fallback: keep the image only in memory for this page view.
      return saveUpload(dataUrl).then(function () { return dataUrl; })
        .catch(function () { return dataUrl; });
    });
  }

  function resolveImage(value, callback) {
    var v = String(value || '');
    if (!v) { callback(''); return; }
    if (v.indexOf('data:') === 0) { callback(v); return; }
    if (v.indexOf('idb:') === 0) {
      readUpload(v.slice(4)).then(function (url) { callback(url || ''); });
      return;
    }
    callback(sitePath(v));
  }

  var BLANK_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

  function applyStoredImage(img, value) {
    if (!img) { return; }
    var v = String(value || '');
    if (isUploadedRef(v)) {
      // Uploaded images have no responsive variants: blank first so the
      // original photo never flashes while the new one loads.
      img.removeAttribute('srcset');
      img.src = BLANK_IMAGE;
      resolveImage(v, function (url) { if (url) { img.src = url; } });
      return;
    }
    resolveImage(v, function (url) {
      if (!url || img.getAttribute('src') === url) { return; }
      img.removeAttribute('srcset');
      img.src = url;
    });
  }

  // Uploaded refs (legacy idb:, data URLs and Firebase URLs) have no
  // responsive srcset variants, so every renderer must clear srcset for them.
  function isUploadedRef(value) {
    return /^(?:(?:\.\.\/)*backend\/uploads\/|idb:|data:)/i.test(String(value || ''));
  }

  // product.js uses this when a package with an uploaded image is selected.
  global.adminImageResolver = resolveImage;
  global.adminIsUploadedRef = isUploadedRef;
  global.adminApplyCustomDetail = applyCustomDetail;

  // product.js reads this before its first paint, so edited prices, packages
  // and images appear immediately instead of flashing the original values.
  global.adminProductState = function (key) {
    if (!key) { return null; }
    return {
      product: productByKey(key) || {},
      variants: variantsForSite(key),
      overrides: read(PRODUCTS_KEY, {})[key] || {},
      gallery: galleriesFor(key),
      galleryOverride: Object.prototype.hasOwnProperty.call(getGalleries(), key)
    };
  };

  function productByKey(key) {
    if (!key) { return null; }
    var override = read(PRODUCTS_KEY, {})[key] || {};
    if (override._created) {
      return Object.assign({}, override, {
        key: key,
        url: override.url || customProductUrl(key),
        _created: true
      });
    }
    var base = null;
    for (var i = 0; i < DATA.products.length; i++) {
      if (DATA.products[i].key === key) { base = DATA.products[i]; break; }
    }
    if (!base) return null;
    return Object.assign({}, base, override, { key: key, _created: false });
  }

  function getCategories() {
    var saved = read(CATS_KEY, null);
    return Array.isArray(saved) ? saved : (DATA.categories || []);
  }

  function getVariantOverrides() { return read(VARIANTS_KEY, {}); }

  // Product-level sub-images (the extra photos in a product gallery). They are
  // stored separately from the main product image on purpose.
  function getGalleries() { return read(GALLERY_KEY, {}); }

  function galleriesFor(key) {
    var value = getGalleries()[key];
    return Array.isArray(value) ? value.slice() : [];
  }

  function hasGalleryOverride(key) {
    return Object.prototype.hasOwnProperty.call(getGalleries(), key);
  }

  // The original product pages already contain extra photos. Count/list them
  // from the store data so a product with no saved override still shows its
  // real number of sub-images in the library.
  function defaultGallery(key) {
    var base = productByKey(key);
    if (!base || !base.image || base._created) return [];
    var dir = String(base.image).replace(/\/[^/]*$/, '');
    return (DATA.images || []).filter(function (path) {
      return String(path).replace(/\/[^/]*$/, '') === dir && !/\/photo-1-/i.test(path);
    }).map(function (path) { return String(path).replace(/-normal\.jpg$/i, '-800.avif'); });
  }

  function effectiveGallery(key) {
    return hasGalleryOverride(key) ? galleriesFor(key) : defaultGallery(key);
  }

  function productsInCategory(category) {
    return getAllProducts().filter(function (p) {
      return !category || p.category === category;
    });
  }

  function mergedVariants(key) {
    var base = (DATA.variants[key] || []).map(function (v) { return Object.assign({}, v); });
    var over = getVariantOverrides()[key] || {};
    var out = base.map(function (v) {
      return Object.assign({}, v, over[v.uid] || {}, { uid: v.uid });
    });
    Object.keys(over).forEach(function (uid) {
      var row = over[uid];
      if (row && row._added && !base.some(function (v) { return v.uid === uid; })) {
        out.push(Object.assign({ uid: uid }, row));
      }
    });
    return out;
  }

  // A product-level image override must win over the package photos too,
  // otherwise selecting a package on first paint restores the original image.
  function variantsForSite(key) {
    var list = mergedVariants(key);
    var image = (read(PRODUCTS_KEY, {})[key] || {}).image;
    if (!image) { return list; }
    return list.map(function (v) { return Object.assign({}, v, { image: image }); });
  }

  function srcsetFor(path) {
    var m = /^(.*)-(\d+)\.(avif|webp|jpg|jpeg|png)$/.exec(String(path || ''));
    if (!m || m[2] !== '800') return '';
    return [100, 400, 800, 1200, 1600, 2000].map(function (w) {
      return sitePath(m[1] + '-' + w + '.' + m[3]) + ' ' + w + 'w';
    }).join(', ');
  }

  var dropSeq = 0;

  function imagePicker(value, cls) {
    var fileId = 'adfile' + (++dropSeq);
    return '<div class="ad-imgpick" data-dropzone>' +
      '<input class="ad-input ' + cls + '" type="text" dir="ltr" value="' + esc(value || '') + '" placeholder="اسحب صورة هنا أو الصق المسار">' +
      '<select class="ad-select ad-pick"><option value="">— اختر من ملفات الموقع —</option>' +
      (DATA.images || []).map(function (p) {
        return '<option value="' + esc(p) + '"' + (p === value ? ' selected' : '') + '>' + esc(p) + '</option>';
      }).join('') + '</select>' +
      '<label class="ad-dropzone" for="' + fileId + '">' +
      '<i class="fa-solid fa-cloud-arrow-up"></i><span>اسحب صورة هنا أو اضغط للاختيار</span>' +
      '<input id="' + fileId + '" class="ad-file" type="file" accept="image/*" hidden></label>' +
      '<img class="ad-drop-preview" alt="معاينة الصورة" hidden></div>';
  }

  function hydratePickers() {
    Array.prototype.forEach.call(refs.body.querySelectorAll('.ad-imgpick'), function (wrap) {
      var input = wrap.querySelector('input[type=text]');
      var preview = wrap.querySelector('.ad-drop-preview');
      if (!input || !preview) { return; }
      var value = input.value.trim();
      if (!value) { preview.hidden = true; preview.removeAttribute('src'); return; }
      resolveImage(value, function (url) {
        if (!url) { preview.hidden = true; return; }
        preview.src = url;
        preview.hidden = false;
      });
    });
  }

  function acceptDroppedFile(file, wrap) {
    if (!file || !wrap) { return; }
    var input = wrap.querySelector('input[type=text]');
    if (!input) { return; }
    notify('جارٍ تجهيز الصورة...');
    storeDroppedFile(file).then(function (value) {
      input.value = value;
      input.dispatchEvent(new global.Event('change', { bubbles: true }));
      notify('تمت إضافة الصورة — اضغط حفظ لتطبيقها على المتجر');
    }).catch(function () { notify('ما قدرناش نقرأ الصورة — جرّب ملف JPG أو PNG تاني'); });
  }

  /* ---------- Apply all saved data to the storefront ---------- */
  function applyThumb(btn, ref) {
    if (!btn || !ref) return;
    btn.setAttribute('data-src', ref);
    var img = btn.querySelector('img');
    if (!img) { img = doc.createElement('img'); img.alt = ''; img.loading = 'lazy'; btn.appendChild(img); }
    img.removeAttribute('srcset');
    img.removeAttribute('data-sizes-auto');
    resolveImage(ref, function (url) { if (url) img.src = url; });
  }

  function applyGallery(detail, key) {
    // Use the effective list so removing a saved "zero images" override brings
    // the original sub-images back in an already-open product tab.
    var list = effectiveGallery(key);
    var strip = detail.querySelector('.pd-thumbs');
    if (!strip || (!list.length && !hasGalleryOverride(key))) return;
    var thumbs = Array.prototype.slice.call(strip.querySelectorAll('.pd-thumb'));
    thumbs.forEach(function (btn, i) { btn.hidden = i > list.length; });
    if (!list.length) return; // saved as zero sub-images: hide all but the main photo
    list.forEach(function (ref, i) {
      var pos = i + 1; // thumb 0 is the main photo; edit sub-images only
      var btn = thumbs[pos];
      if (!btn) {
        btn = thumbs[0] ? thumbs[0].cloneNode(true) : doc.createElement('button');
        btn.type = 'button';
        btn.className = 'pd-thumb';
        btn.classList.remove('is-active');
        strip.appendChild(btn);
        thumbs[pos] = btn;
      }
      applyThumb(btn, ref);
      btn.hidden = false; // a thumb hidden by an earlier, shorter gallery must reappear
      btn.classList.remove('is-active');
    });
    thumbs.forEach(function (btn, i) { if (i > list.length) { btn.hidden = true; } });
  }

  // A product created in the admin panel has no static HTML page of its own.
  // It reuses a real product page as a shell; this repaints every text field
  // that belongs to the product before the page is revealed.
  function applyCustomDetail(detail, product) {
    if (!detail || !product || (!product._created && !product.specs && !product.specVisible && product.organic === undefined)) { return; }
    var name = product.name || 'منتج';
    detail.setAttribute('data-product-name', name);
    detail.setAttribute('data-product-key', product.key || '');
    if (product._created) { detail.setAttribute('data-product-custom-created', '1'); }
    else { detail.removeAttribute('data-product-custom-created'); }
    detail.setAttribute('data-product-price', product.price != null ? product.price : 0);
    detail.setAttribute('data-product-url', product.url || customProductUrl(product.key));
    if (product.image) { detail.setAttribute('data-product-image', product.image); }

    function text(selector, value) {
      var node = detail.querySelector(selector);
      if (node && value != null) { node.textContent = value; }
    }
    text('.pd-title', name);
    text('.product-cat', product.category || '');
    // "عضوي" is now an explicit per-product choice from the admin form.
    // Products saved before this option existed keep showing it by default.
    var organicBadge = detail.querySelector('#pdOrganicBadge') || detail.querySelector('.pd-meta .badge-olive');
    if (organicBadge) { organicBadge.hidden = product.organic === false; }
    if (Object.prototype.hasOwnProperty.call(product, 'short') || Object.prototype.hasOwnProperty.call(product, 'description')) {
      text('.pd-short', product.short || product.description || '');
    }
    text('.breadcrumb span:last-child', name);
    text('#productComments .section-head .section-title', 'تعليقات على ' + name);
    if (Object.prototype.hasOwnProperty.call(product, 'description') || Object.prototype.hasOwnProperty.call(product, 'short')) {
      var descNode = detail.querySelector('.pd-panel[data-panel="desc"] .prose');
      var descValue = product.description || product.short || '';
      if (descNode) {
        if (global.ProductDescription) { global.ProductDescription.renderInto(descNode, descValue); }
        else { descNode.textContent = descValue; }
      }
    }
    var main = doc.getElementById('pdMainImage');
    if (main) { main.alt = name; }
    var mainBtn = doc.getElementById('pdMainBtn');
    if (mainBtn) { mainBtn.setAttribute('aria-label', 'تكبير صورة ' + name); }
    if (product.name) { doc.title = product.name + ' | الهاشمي للعسل الجبلي'; }

    var specs = detail.querySelector('.pd-specs');
    if (specs) {
      var previousRows = Array.prototype.map.call(specs.querySelectorAll('dt'), function (dt) {
        var dd = dt.parentNode && dt.parentNode.querySelector('dd');
        return dd ? dd.textContent : '';
      });
      specs.innerHTML = '';
      var values = product.specs || {};
      var definitions = getSpecDefinitions();
      definitions.forEach(function (definition, index) {
        if (values[definition.fieldKey] === undefined && previousRows[index] !== undefined && previousRows[index] !== '') {
          values[definition.fieldKey] = previousRows[index].replace(/%$/, '');
        }
      });
      var entries = definitions.filter(function (definition) {
        if (definition.active === false) { return false; }
        if (product.specVisible && product.specVisible[definition.fieldKey] === false) { return false; }
        return values[definition.fieldKey] !== undefined && values[definition.fieldKey] !== '';
      });
      if (!entries.length && product.category && !product.specVisible) {
        entries = [{ fieldKey: 'source', label: 'المصدر', fieldType: 'text' }];
        values.source = product.category;
      }
      entries.forEach(function (definition) {
        var row = doc.createElement('div');
        row.className = 'spec-field';
        var label = doc.createElement('label');
        label.textContent = definition.label;
        var value = values[definition.fieldKey];
        var displayValue = definition.fieldType === 'boolean'
          ? (/^(true|1|نعم)$/i.test(String(value)) ? 'نعم' : 'لا')
          : String(value) + (definition.fieldType === 'percentage' ? '%' : '');
        var output = doc.createElement('output');
        output.textContent = displayValue;
        row.appendChild(label); row.appendChild(output);
        specs.appendChild(row);
      });
    }
  }

  function isOn(value) { return value === true || value === 1 || value === '1'; }

  // The top offers strip (ad tiles) is mutually exclusive with the tab
  // groups (best / featured / new / sale): a product cannot be on the
  // strip while also belonging to a tab group, and vice versa.
  function exclusiveFlags(flags) {
    if (!flags) { return flags; }
    if (flags.promo) {
      flags.best = false;
      flags.featured = false;
      flags.new = false;
      flags.sale = false;
    }
    if (flags.best || flags.featured || flags.new || flags.sale) {
      flags.promo = false;
    }
    return flags;
  }

  function effectiveFlags(key, override) {
    var o = override || {};
    var base = productByKey(key) || {};
    var flags = {};
    FLAGS.forEach(function (f) {
      flags[f.key] = o[f.key] == null ? isOn(base[f.key]) : !!o[f.key];
    });
    return exclusiveFlags(flags);
  }

  function paintBadges(card, flags) {
    var box = card.querySelector('.product-badges');
    if (!box) { return; }
    var sale = box.querySelector('.badge-sale');
    box.innerHTML = '';
    if (sale) { box.appendChild(sale.cloneNode(true)); }
    FLAGS.forEach(function (f) {
      if (!flags[f.key] || !f.badge) { return; }
      // A preserved .badge-sale already represents the "sale" flag, so don't
      // add a second copy of the same badge on the next repaint.
      if (f.key === 'sale' && sale) { return; }
      var span = doc.createElement('span');
      span.className = f.badge;
      span.textContent = f.key === 'new' ? 'جديد' : f.label;
      span.title = f.label;
      span.setAttribute('aria-label', f.label);
      box.appendChild(span);
    });
  }

  // One card repaint path for static cards, shop clones, and cards generated
  // for a section the product was not originally listed in.
  function paintCard(card, key, override) {
    var o = override || {};
    var flags = effectiveFlags(key, o);
    var adminHidden = !!o.hidden;
    var wasAdminHidden = card.getAttribute('data-admin-hidden') === '1';
    // Only force the visibility when the admin hid the product, or when it was
    // hidden before and has just been restored. Otherwise pages such as
    // favourites and the shop filters keep control of their own cards.
    if (adminHidden) {
      card.hidden = true;
      card.style.display = 'none';
    } else if (wasAdminHidden) {
      card.hidden = false;
      card.style.display = '';
    }
    card.setAttribute('data-admin-hidden', adminHidden ? '1' : '0');
    FLAGS.forEach(function (f) { card.setAttribute(f.attr, flags[f.key] ? '1' : '0'); });
    paintBadges(card, flags);

    if (o.name) {
      card.setAttribute('data-name', o.name);
      var a = card.querySelector('.product-name a');
      if (a) { a.textContent = o.name; }
      else { var n = card.querySelector('.product-name'); if (n) { n.textContent = o.name; } }
    }
    if (o.price != null && o.price !== '') {
      card.setAttribute('data-price', o.price);
      var priceEl = card.querySelector('.price-now');
      if (priceEl) { priceEl.setAttribute('data-mc-price', o.price); priceEl.textContent = money(o.price); }
    }
    if (o.category) {
      card.setAttribute('data-category', o.category);
      var catEl = card.querySelector('.product-cat');
      if (catEl) { catEl.textContent = o.category; }
    }
    if (o.image) { applyStoredImage(card.querySelector('.product-media img'), o.image); }
  }

  // A card for a product that has no static card in a given homepage panel is
  // built from a real card on the same page, so markup and styling stay exact.
  function buildCard(template, product, override) {
    var card = template.cloneNode(true);
    /* Same reveal-state reset as the homepage clones (see syncHomeTabs). */
    card.classList.remove('motion-item', 'is-inview');
    if (card.dataset) { delete card.dataset.motionWatched; }
    // The template card is hidden so it never shows on the page. A generated
    // card must drop that attribute or it would stay invisible.
    card.removeAttribute('hidden');
    card.setAttribute('aria-hidden', 'false');
    card.setAttribute('data-key', product.key);
    card.setAttribute('data-category', override.category || product.category);
    card.setAttribute('data-price', override.price != null ? override.price : product.price);
    card.setAttribute('data-name', override.name || product.name);
    card.setAttribute('data-onsale', '0');
    card.setAttribute('data-rating', product.rating || '0');

    // Every link in a card, including the buy button, must point to the new
    // product; leaving the template's button href would open a different item.
    Array.prototype.forEach.call(card.querySelectorAll('a[href]'), function (a) {
      a.href = sitePath(product.url || '');
      a.setAttribute('aria-label', override.name || product.name);
    });
    Array.prototype.forEach.call(card.querySelectorAll('.fav-toggle'), function (b) {
      b.setAttribute('data-key', product.key);
      b.setAttribute('aria-label', 'أضف ' + (override.name || product.name) + ' إلى المفضلة');
    });
    var nameEl = card.querySelector('.product-name a') || card.querySelector('.product-name');
    if (nameEl) { nameEl.textContent = override.name || product.name; }
    var catEl = card.querySelector('.product-cat');
    if (catEl) { catEl.textContent = override.category || product.category; }
    var shortEl = card.querySelector('.product-short');
    if (shortEl) { shortEl.textContent = override.short || product.short || product.name; }
    var priceEl = card.querySelector('.price-now');
    if (priceEl) {
      var n = override.price != null ? override.price : product.price;
      priceEl.setAttribute('data-mc-price', n);
      priceEl.textContent = money(n);
    }
    var img = card.querySelector('.product-media img');
    if (img) {
      var src = override.image || product.image || '';
      img.removeAttribute('srcset');
      img.setAttribute('src', sitePath(src));
      img.alt = override.name || product.name;
    }
    card.classList.add('is-visible');
    return card;
  }

  // Products created in the admin panel have no static card in the HTML. Add
  // one to the shop (and the favourites grid) using an existing card as the
  // exact template, then let paintCard() apply the saved values.
  function syncProductCards(overrides) {
    var products = getAllProducts().filter(function (p) { return !!p._created; });
    var keys = products.map(function (p) { return p.key; });
    // Removing cards is destructive: only do it once the store data is
    // settled (cache or a real snapshot), never while it is still loading.
    var canRemove = !!(global.STORE_HAS_CACHE || global.STORE_BOOTED);
    Array.prototype.forEach.call(doc.querySelectorAll('#productGrid, #favGrid'), function (grid) {
      var template = grid.querySelector('.product-card[data-key]');
      if (!template) { return; }
      // Remove cards for products deleted from the admin panel.
      if (canRemove) {
        Array.prototype.forEach.call(grid.querySelectorAll('.product-card[data-custom-product="1"]'), function (card) {
          if (keys.indexOf(card.getAttribute('data-key')) === -1 && card.parentNode) {
            card.parentNode.removeChild(card);
          }
        });
      }
      products.forEach(function (product) {
        var exists = false;
        Array.prototype.forEach.call(grid.querySelectorAll('.product-card[data-key]'), function (card) {
          if (card.getAttribute('data-key') === product.key) { exists = true; }
        });
        if (exists) { return; }
        var card = buildCard(template, product, overrides[product.key] || {});
        card.setAttribute('data-custom-product', '1');
        card.classList.add('is-visible');
        grid.appendChild(card);
      });
    });
  }

  // Keep the three homepage sections in sync with the admin flags. Products
  // can belong to more than one section, so extra cards are cloned.
  function syncHomeTabs(overrides) {
    var panels = Array.prototype.slice.call(doc.querySelectorAll('.tab-panel[data-panel]'));
    if (!panels.length) { return; }
    var templates = {};
    panels.forEach(function (panel) {
      Array.prototype.forEach.call(panel.querySelectorAll('.product-card[data-key]'), function (card) {
        var key = card.getAttribute('data-key');
        if (!templates[key]) { templates[key] = card; }
      });
    });
    var fallback = panels[0].querySelector('.product-card[data-key]');
    if (!fallback) { return; }

    panels.forEach(function (panel) {
      var panelName = panel.getAttribute('data-panel');
      // Homepage calls the gold section "gold" while the product flag is
      // "featured"; best and new use the same name in both places.
      var flagName = panelName === 'gold' ? 'featured' : panelName;
      var grid = panel.querySelector('.product-grid') || panel;
      Array.prototype.forEach.call(grid.querySelectorAll('.product-card[data-key]'), function (card) {
        // Keep the hidden template so later admin edits can rebuild this
        // section without a page reload.
        if (card.getAttribute('data-key') === '__template__') { return; }
        card.parentNode.removeChild(card);
      });
      getAllProducts().forEach(function (p) {
        var o = overrides[p.key] || {};
        if (p.hidden || !effectiveFlags(p.key, o)[flagName]) { return; }
        var card = templates[p.key]
          ? templates[p.key].cloneNode(true)
          : buildCard(fallback, p, o);
        /* Clones inherit the template's scroll-reveal state (motion-item
           without is-inview = invisible). Reset it so the motion observer
           prepares this card on its own. */
        card.classList.remove('motion-item', 'is-inview');
        if (card.dataset) { delete card.dataset.motionWatched; }
        paintCard(card, p.key, o);
        grid.appendChild(card);
      });
    });
  }

  var applyingSiteNow = false;
  var applySiteTimer = 0;
  function applySite() {
    // applySite() dispatches 'admin:applied' at the end, and this same file
    // listens for that event to refresh — guard re-entry so the nested call
    // becomes a no-op instead of recursing until stack overflow.
    if (applyingSiteNow) { return; }
    // The first Firebase document burst fires many storage events; coalesce
    // them so the 1 MB product record is not parsed and repainted every time.
    if (applySiteTimer) { return; }
    applySiteTimer = global.setTimeout(function () {
      applySiteTimer = 0;
      if (applyingSiteNow) { return; }
      applyingSiteNow = true;
      try {
        applySiteBody();
      } finally {
        applyingSiteNow = false;
      }
    }, 80);
  }

  function applySiteBody() {
    var cats = getCategories();
    var overrides = read(PRODUCTS_KEY, {});
    var vOverrides = getVariantOverrides();
    var settings = read(SETTINGS_KEY, {});

    syncProductCards(overrides);
    Array.prototype.forEach.call(doc.querySelectorAll('.product-card[data-key]'), function (card) {
      var key = card.getAttribute('data-key');
      paintCard(card, key, overrides[key] || {});
    });

    var detail = doc.getElementById('productDetail');
    if (detail) {
      var key = detail.getAttribute('data-product-key');
      if (!key) {
        try {
          var params = new URLSearchParams(global.location.search);
          key = params.get('product') || params.get('app_product') || '';
          if (key) { detail.setAttribute('data-product-key', key); }
        } catch (e) { key = ''; }
      }
      var o = overrides[key] || {};
      var customProduct = productByKey(key);
      if (customProduct && (customProduct._created || customProduct.organic !== undefined || o.description != null || o.short != null || o.specs || o.specVisible)) { applyCustomDetail(detail, customProduct); }
      if (o.name) detail.setAttribute('data-product-name', o.name);
      if (o.category) { var dc = detail.querySelector('.product-cat'); if (dc) dc.textContent = o.category; }
      if (o.image) {
        applyStoredImage(doc.getElementById('pdMainImage'), o.image);
        applyThumb(detail.querySelector('.pd-thumb'), o.image);
      }
      applyGallery(detail, key);
      if (o.price != null && o.price !== '') {
        detail.setAttribute('data-product-price', o.price);
        Array.prototype.forEach.call(detail.querySelectorAll('[data-mc-price]'), function (el) {
          if (!el.closest('.variant-opt')) {
            el.setAttribute('data-mc-price', o.price);
            el.textContent = money(o.price);
          }
        });
      }
      if (vOverrides[key] && Object.keys(vOverrides[key]).length && global.adminRefreshVariants) {
        global.adminRefreshVariants(variantsForSite(key));
      } else if (o.price != null && o.price !== '' && global.adminSetBasePrice) {
        global.adminSetBasePrice(o.price);
      }
    }

    // Home category cards
    var grid = doc.querySelector('#categories .category-grid');
    if (grid) {
      grid.innerHTML = cats.map(function (c) {
        var raw = c.image || '';
        var stored = isUploadedRef(raw);
        var src = stored ? '' : sitePath(raw);
        var ss = stored ? '' : srcsetFor(src);
        var link = c.url || ('shop.html?app_cat=' + encodeURIComponent(c.name));
        return '<a href="' + esc(sitePath(link)) + '" class="category-card">' +
          '<img alt="' + esc(c.name) + '" src="' + esc(src) + '"' +
          (ss ? ' srcset="' + esc(ss) + '" sizes="(min-width: 900px) 25vw, (min-width: 640px) 50vw, 92vw"' : '') +
          ' loading="lazy">' +
          '<span class="category-scrim"></span><span class="category-body">' +
          '<i class="fa-solid fa-' + esc(c.icon || 'jar') + '"></i><strong>' + esc(c.name) + '</strong>' +
          '<small>' + esc(c.desc || '') + '</small></span></a>';
      }).join('');
      Array.prototype.forEach.call(grid.querySelectorAll('img'), function (img, i) {
        if (cats[i]) { applyStoredImage(img, cats[i].image); }
      });
      grid.classList.remove('is-loading');
    }

    // Shop filter chips
    var chips = null;
    Array.prototype.forEach.call(doc.querySelectorAll('.filter-chips'), function (el) {
      if (!chips && el.querySelector('.filter-cat')) chips = el;
    });
    if (chips) {
      var wanted = new URLSearchParams(global.location.search).get('app_cat');
      chips.innerHTML = cats.map(function (c) {
        return '<label class="chip"><input type="checkbox" class="filter-cat" value="' + esc(c.name) + '"' +
          (wanted === c.name ? ' checked' : '') + '><span>' + esc(c.name) + '</span></label>';
      }).join('');
    }

    if (settings.title) {
      var p = (location.pathname || '').toLowerCase();
      var isHome = p === '/' || p.endsWith('/index.html') || p === '';
      if (isHome) doc.title = settings.title;
    }
    if (settings.logo) {
      Array.prototype.forEach.call(doc.querySelectorAll('.brand-logo-img'), function (img) {
        applyStoredImage(img, settings.logo);
      });
    }
    if (settings.whatsapp) {
      Array.prototype.forEach.call(doc.querySelectorAll('a[href*="wa.me/"]'), function (link) {
        link.href = 'https://wa.me/' + digits(settings.whatsapp);
      });
    }
    if (settings.phone) {
      Array.prototype.forEach.call(doc.querySelectorAll('a[href^="tel:"]'), function (link) {
        link.href = 'tel:' + digits(settings.phone);
      });
    }
    if (settings.footerNote) {
      var notes = doc.querySelectorAll('.footer-bottom span');
      if (notes.length > 1) notes[1].textContent = settings.footerNote;
    }

    // Rebuild the homepage sections from the saved flags before revealing
    // the page, so a product never flashes in its old section.
    syncHomeTabs(overrides);

    // Homepage gallery images edited from the library tab.
    if (global.renderHomeGallery) { try { global.renderHomeGallery(); } catch (e) { /* decorative */ } }

    // Saved values are on screen now — reveal prices and product photos.
    doc.documentElement.classList.remove('admin-pending');
    doc.dispatchEvent(new global.CustomEvent('admin:applied'));
  }

  /* ---------- renderers ---------- */
  function renderOverview() {
    var overrides = read(PRODUCTS_KEY, {});
    var vOverrides = getVariantOverrides();
    var cats = getCategories();
    var orders = read(ORDERS_KEY, []);
    var comments = read(COMMENTS_KEY, []);
    var favs = read('app_favorites', []);
    var cart = read('app_cart', []);
    var allProducts = getAllProducts();
    var hidden = allProducts.filter(function (p) { return !!p.hidden; }).length;
    var packages = Object.keys(vOverrides).reduce(function (n, k) { return n + Object.keys(vOverrides[k]).length; }, 0);
    var approved = comments.filter(function (c) { return c.approved; }).length;
    var revenue = orders.reduce(function (sum, o) {
      return o.status === 'ملغي' ? sum : sum + (Number(o.total) || 0);
    }, 0);

    var stats = [
      ['layer-group', cats.length, 'قسم'],
      ['jar', allProducts.length - hidden, 'منتج ظاهر'],
      ['eye-slash', hidden, 'منتج مخفي'],
      ['box-open', packages, 'عبوة معدّلة'],
      ['receipt', orders.length, 'طلب مسجّل'],
      ['comments', approved, 'تقييم معتمد'],
      ['heart', Array.isArray(favs) ? favs.length : 0, 'عنصر مفضلة'],
      ['coins', money(revenue), 'إجمالي الطلبات']
    ];
    var links = [
      ['house', 'الرئيسية', 'index.html'], ['jar', 'المتجر', 'shop.html'],
      ['basket-shopping', 'سلة التسوق', 'cart.html'], ['paper-plane', 'إتمام الطلب', 'checkout.html'],
      ['heart', 'المفضلة', 'favorites.html'], ['box', 'طلباتي', 'my-orders.html'],
      ['book-open', 'قصتنا', 'about.html'], ['envelope', 'تواصل معنا', 'contact.html']
    ];

    var html = '<h3>نظرة عامة على المتجر</h3>' +
      '<p class="ad-hint">ملخص سريع لبيانات المتجر. أي تعديل في اللوحة يظهر للعملاء فور حفظه.</p><div class="ad-stats">';
    stats.forEach(function (s) {
      html += '<div class="ad-stat"><i class="fa-solid fa-' + s[0] + '"></i><b>' + esc(s[1]) + '</b><span>' + esc(s[2]) + '</span></div>';
    });
    html += '</div><div class="ad-section"><p class="ad-section-title">روابط سريعة</p><div class="ad-links">';
    links.forEach(function (l) {
      html += '<a class="ad-link" href="' + esc(localPath(l[2])) + '"><i class="fa-solid fa-' + l[0] + '"></i>' + esc(l[1]) + '</a>';
    });
    html += '</div></div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="overview">' + html + '</div>';
  }

  function categoryRow(c, i) {
    return '<tr data-row="' + i + '">' +
      '<td><input class="ad-input ad-c-name" type="text" value="' + esc(c.name || '') + '"></td>' +
      '<td><input class="ad-input ad-c-desc" type="text" value="' + esc(c.desc || '') + '"></td>' +
      '<td><input class="ad-input ad-c-icon" type="text" dir="ltr" value="' + esc(c.icon || 'jar') + '"></td>' +
      '<td>' + imagePicker(c.image, 'ad-c-image') + '</td>' +
      '<td><button class="ad-btn danger tiny" type="button" data-act="del-category" data-row="' + i + '"><i class="fa-solid fa-trash-can"></i></button></td>' +
      '</tr>';
  }

  function renderCategories() {
    var cats = getCategories();
    var html = '<h3>إدارة الأقسام</h3>' +
      '<p class="ad-hint">القسم يظهر في الرئيسية وفي فلتر المتجر. أضف قسماً جديداً واربط به المنتجات من تبويب «المنتجات».</p>' +
      '<div class="ad-row" style="margin-bottom:.8rem">' +
      '<button class="ad-btn" type="button" data-act="save-categories"><i class="fa-solid fa-floppy-disk"></i> حفظ الأقسام</button>' +
      '<button class="ad-btn ghost" type="button" data-act="add-category"><i class="fa-solid fa-plus"></i> إضافة قسم</button>' +
      '<button class="ad-btn ghost" type="button" data-act="reset-categories"><i class="fa-solid fa-rotate-left"></i> استعادة الأصل</button></div>' +
      '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>اسم القسم</th><th>الوصف</th><th>الأيقونة</th><th>صورة القسم (JPG)</th><th></th></tr></thead><tbody id="adCatBody">';
    cats.forEach(function (c, i) { html += categoryRow(c, i); });
    html += '</tbody></table></div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="categories">' + html + '</div>';
  }

  function newVariantRow(v) {
    return '<tr data-uid="' + esc(v.uid) + '">' +
      '<td><input class="ad-input ad-nv-size" type="text" dir="ltr" value="' + esc(v.size || '') + '"></td>' +
      '<td><input class="ad-input ad-nv-pack" type="text" value="' + esc(v.packaging || '') + '"></td>' +
      '<td><input class="ad-input ad-nv-price" type="number" min="0" step="1" value="' + esc(v.price || 0) + '"></td>' +
      '<td><input class="ad-input ad-nv-old" type="number" min="0" step="1" value="' + esc(v.oldPrice || 0) + '"></td>' +
      '<td><label class="ad-check"><input class="ad-nv-avail" type="checkbox"' + (v.available === false ? '' : ' checked') + '> متوفرة</label></td>' +
      '<td><button class="ad-btn danger tiny" type="button" data-act="del-new-variant" data-uid="' + esc(v.uid) + '"><i class="fa-solid fa-trash-can"></i></button></td>' +
      '</tr>';
  }

  function newGalleryRow(value, i) {
    return '<div class="ad-gallery-row">' +
      '<span class="ad-gallery-num">' + (i + 1) + '</span>' +
      '<div class="ad-gallery-pick">' + imagePicker(value, 'ad-ng-img') + '</div>' +
      '<button class="ad-btn danger tiny" type="button" data-act="del-new-gallery" data-index="' + i + '" aria-label="حذف الصورة"><i class="fa-solid fa-trash-can"></i></button></div>';
  }

  function productForm(product) {
    var editing = !!(product && product.key);
    var p = product || {};
    var flags = editing ? effectiveFlags(p.key, p) : { best: false, featured: false, new: false, sale: false, promo: false };
    var specs = (editing && p.specs) || {};
    var specVisible = (editing && p.specVisible) || {};
    var specDefs = getSpecDefinitions();
    var variants = editing ? mergedVariants(p.key) : [];
    var gallery = editing ? effectiveGallery(p.key) : [];
    if (!variants.length) {
      variants = [{ uid: 'ad-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        size: '', packaging: '', price: p.price || 0, oldPrice: 0, image: '', available: true }];
    }

    function specField(definition) {
      var value = specs[definition.fieldKey];
      var type = definition.fieldType === 'number' ? 'number' : 'text';
      var visible = specVisible[definition.fieldKey] !== false;
      return '<div class="ad-field ad-spec-value-field"><label class="ad-label">اسم الحقل</label><input class="ad-input ad-spec-label-inline" data-spec-label-key="' + esc(definition.fieldKey) + '" type="text" value="' + esc(definition.label) + '"><label class="ad-label">قيمة ' + esc(definition.label) + '</label>' +
        '<input class="ad-input ad-np-spec" data-spec="' + esc(definition.fieldKey) + '" type="' + type + '" value="' + esc(value == null ? '' : value) + '">' +
        '<label class="ad-check"><input class="ad-np-spec-visible" data-spec="' + esc(definition.fieldKey) + '" type="checkbox"' + (visible ? ' checked' : '') + '> إظهار هذا الحقل</label></div>';
    }

    function specDefinitionRow(definition, index) {
      return '<tr data-spec-row="' + index + '">' +
        '<td><input class="ad-input ad-spec-label" type="text" value="' + esc(definition.label) + '"></td>' +
        '<td><select class="ad-select ad-spec-type"><option value="text"' + (definition.fieldType === 'text' ? ' selected' : '') + '>نص</option><option value="number"' + (definition.fieldType === 'number' ? ' selected' : '') + '>رقم</option><option value="boolean"' + (definition.fieldType === 'boolean' ? ' selected' : '') + '>نعم / لا</option><option value="percentage"' + (definition.fieldType === 'percentage' ? ' selected' : '') + '>نسبة مئوية</option></select></td>' +
        '<td><label class="ad-check"><input class="ad-spec-active" type="checkbox"' + (definition.active === false ? '' : ' checked') + '> ظاهر</label></td>' +
        '<td><button class="ad-btn danger tiny" type="button" data-act="del-spec-definition" data-index="' + index + '"><i class="fa-solid fa-trash-can"></i></button><input class="ad-spec-key" type="hidden" value="' + esc(definition.fieldKey) + '"></td></tr>';
    }

    var html = '<section class="ad-section" id="adNewProductForm">' +
      '<p class="ad-section-title">' + (editing ? 'تعديل تفاصيل المنتج' : 'إضافة منتج جديد') + '</p>' +
      '<p class="ad-hint">أدخل كل بيانات المنتج مرة واحدة: الاسم والقسم والسعر والصور والوصف والعبوات والتصنيفات. المنتج يظهر بعد الحفظ في المتجر والرئيسية والبحث وصفحة المنتج مباشرة.</p>' +
      '<input type="hidden" id="adNewKey" value="' + (editing ? esc(p.key) : '') + '">' +
      '<div class="ad-grid">' +
      '<div class="ad-field"><label class="ad-label">اسم المنتج *</label><input class="ad-input" id="adNewName" type="text" value="' + esc(p.name || '') + '" placeholder="مثال: عسل جبلي مميز"></div>' +
      '<div class="ad-field"><label class="ad-label">القسم</label><select class="ad-select" id="adNewCategory">' + categoryOptions(p.category || '') + '</select></div>' +
      '<div class="ad-field"><label class="ad-label">أو اكتب قسماً جديداً</label><input class="ad-input" id="adNewCategoryOther" type="text" placeholder="اتركه فارغاً لاستخدام القسم المختار"></div>' +
      '<div class="ad-field"><label class="ad-label">السعر (ج.م) *</label><input class="ad-input" id="adNewPrice" type="number" min="0" step="1" value="' + esc(p.price != null ? p.price : 0) + '"></div>' +
      '<div class="ad-field"><label class="ad-label">السعر قبل الخصم</label><input class="ad-input" id="adNewOldPrice" type="number" min="0" step="1" value="' + esc(p.oldPrice || 0) + '"></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">وصف قصير (يظهر في البطاقة)</label><input class="ad-input" id="adNewShort" type="text" value="' + esc(p.short || '') + '" placeholder="جملة واحدة عن المنتج"></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">الوصف الكامل</label><textarea class="ad-input" id="adNewDescription" rows="6" placeholder="وصف المنتج وكيفية استخدامه">' + esc(p.description || '') + '</textarea>' +
      '<p class="ad-hint" style="margin:.4rem 0 0">تنسيق تلقائي: سطر فارغ = فقرة جديدة، «## عنوان» أو سطر ينتهي بـ «:» = عنوان فرعي، «- » = قائمة نقطية، «1. » = قائمة مرقمة، «**كلمة**» = خط عريض.</p>' +
      '<div class="ad-desc-preview prose" id="adDescriptionPreview" dir="rtl" aria-live="polite"></div></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">الصورة الرئيسية</label>' + imagePicker(p.image || '', 'ad-np-image') + '</div>' +
      '<div class="ad-field" style="grid-column:1/-1"><div class="ad-flags">' +
      '<label class="ad-check"><input id="adNewBest" type="checkbox"' + (flags.best ? ' checked' : '') + '> الأكثر مبيعًا</label>' +
      '<label class="ad-check"><input id="adNewFeatured" type="checkbox"' + (flags.featured ? ' checked' : '') + '> منتج ذهبي</label>' +
      '<label class="ad-check"><input id="adNewIsNew" type="checkbox"' + (flags['new'] ? ' checked' : '') + '> وصل حديثًا</label>' +
      '<label class="ad-check"><input id="adNewSale" type="checkbox"' + (flags.sale ? ' checked' : '') + '> تبويب العروض (تحت)</label>' +
      '<label class="ad-check"><input id="adNewPromo" type="checkbox"' + (flags.promo ? ' checked' : '') + '> شريط العروض (فوق)</label>' +
      '<label class="ad-check"><input id="adNewOrganic" type="checkbox"' + (editing ? (p.organic !== false ? ' checked' : '') : (p.organic ? ' checked' : '')) + '> عضوي</label>' +
      '<label class="ad-check"><input id="adNewVisible" type="checkbox"' + (p.hidden ? '' : ' checked') + '> ظاهر في المتجر</label>' +
      '</div></div>' +
      specDefs.filter(function (definition) { return definition.active !== false; }).map(specField).join('') +
      '</div>' +
      '<div class="ad-row ad-spec-visibility-actions" style="grid-column:1/-1;margin-top:-.2rem;margin-bottom:.4rem"><span class="ad-label" style="margin:0">حقول المواصفات الظاهرة:</span>' +
      '<button class="ad-btn ghost tiny" type="button" data-act="set-spec-visibility" data-count="2">إظهار حقلين</button>' +
      '<button class="ad-btn ghost tiny" type="button" data-act="set-spec-visibility" data-count="3">إظهار 3 حقول</button>' +
      '<button class="ad-btn ghost tiny" type="button" data-act="set-spec-visibility" data-count="all">إظهار الكل</button>' +
      '<button class="ad-btn ghost tiny" type="button" data-act="set-spec-visibility" data-count="none">إخفاء الكل</button></div>' +
      '<div class="ad-section ad-spec-definition-section" style="grid-column:1/-1;margin-top:.8rem"><p class="ad-section-title">إدارة حقول المواصفات</p>' +
      '<p class="ad-hint">غيّر أسماء الحقول أو أضف حقولاً جديدة أو احذفها. الحقول المحذوفة لا تظهر في المنتج، ولا تؤثر على العبوات أو الطلبات.</p>' +
      '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>اسم الحقل</th><th>نوع القيمة</th><th>الظهور</th><th></th></tr></thead><tbody id="adSpecDefinitionBody">' +
      specDefs.map(specDefinitionRow).join('') +
      '</tbody></table></div><div class="ad-row" style="margin-top:.6rem">' +
      '<button class="ad-btn ghost" type="button" data-act="add-spec-definition"><i class="fa-solid fa-plus"></i> إضافة حقل</button>' +
      '<button class="ad-btn ghost" type="button" data-act="save-spec-definitions"><i class="fa-solid fa-floppy-disk"></i> حفظ أسماء الحقول</button></div></div>' +
      '<div class="ad-section" style="margin-top:.8rem"><p class="ad-section-title">الصور الفرعية للمعرض</p>' +
      '<div class="ad-gallery-list" id="adNewGalleryList">' +
      (gallery.length ? gallery.map(newGalleryRow).join('') : '<div class="ad-empty">لا توجد صور فرعية — أضف صورة اختيارياً.</div>') +
      '</div><div class="ad-row" style="margin-top:.6rem">' +
      '<button class="ad-btn ghost" type="button" data-act="add-new-gallery"><i class="fa-solid fa-plus"></i> إضافة صورة</button></div></div>' +
      '<div class="ad-section" style="margin-top:.8rem"><p class="ad-section-title">العبوات والأسعار</p>' +
      '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>الحجم</th><th>النوع</th><th>السعر</th><th>السعر قبل</th><th>التوفر</th><th></th></tr></thead>' +
      '<tbody id="adNewVariantBody">' + variants.map(newVariantRow).join('') + '</tbody></table></div>' +
      '<div class="ad-row" style="margin-top:.6rem">' +
      '<button class="ad-btn ghost" type="button" data-act="add-new-variant"><i class="fa-solid fa-plus"></i> إضافة عبوة</button>' +
      '<button class="ad-btn" type="button" data-act="save-new-product"><i class="fa-solid fa-floppy-disk"></i> ' +
      (editing ? 'حفظ تفاصيل المنتج' : 'إضافة المنتج') + '</button>' +
      '<button class="ad-btn ghost" type="button" data-act="cancel-product-form">إلغاء</button>' +
      '</div></div></section>';

    return html;
  }

  // When set, the products tab renderer filters the product list to the
  // products selected for the top offers strip (the "promo" tab).
  var PROMO_FILTER = null;
  var OFFERS_PICKER_OPEN = false;

  function renderProducts() {
    var overrides = read(PRODUCTS_KEY, {});
    var products = getAllProducts();
    var isOffers = activeTab === 'promo';
    var html = '';
    if (isOffers) {
      html = '<h3>العروض</h3>' +
        '<p class="ad-hint">المنتجات التي تظهر في شريط العروض أعلى الصفحة الرئيسية. اضغط «إضافة عروض» لاختيار المنتجات، و«إزالة» لإخراج أي منتج من الشريط.</p>' +
        '<div class="ad-row" style="margin-bottom:.8rem">' +
        '<button class="ad-btn" type="button" data-act="add-offers"><i class="fa-solid fa-plus"></i> إضافة عروض</button>' +
        '<button class="ad-btn ghost" type="button" data-act="save-products"><i class="fa-solid fa-floppy-disk"></i> حفظ العروض</button></div>' +
        (OFFERS_PICKER_OPEN ? offersPickerHtml(products) : '');
    } else {
      html = '<h3>إدارة المنتجات</h3>' +
      '<p class="ad-hint">أضف منتجاً جديداً بكل تفاصيله من النموذج التالي، أو عدّل المنتجات الموجودة في الجدول. اختر التصنيفات من «إضافة منتج جديد» أو من خانة «التصنيف» في الجدول. الحفظ يطبّق فوراً على كل الصفحات.</p>' +
      '<div class="ad-row" style="margin-bottom:.8rem">' +
      '<button class="ad-btn" type="button" data-act="add-new-product"><i class="fa-solid fa-plus"></i> إضافة منتج جديد</button>' +
      '<button class="ad-btn" type="button" data-act="save-products"><i class="fa-solid fa-floppy-disk"></i> حفظ التغييرات</button>' +
      '<button class="ad-btn ghost" type="button" data-act="reset-products"><i class="fa-solid fa-rotate-left"></i> استعادة الأسعار الأصلية</button></div>' +
        '';
    }

    var list = (PROMO_FILTER && activeTab === 'promo') ? products.filter(PROMO_FILTER) : products;
    if (isOffers && !list.length) {
      html += '<div class="ad-empty">لا توجد عروض حالياً. اضغط «إضافة عروض» لاختيار منتجات تظهر في شريط العروض.</div>';
    } else {
      html += '<div class="ad-table-wrap"><table class="ad-table"><thead><tr>' +
      '<th>الصورة</th><th>المنتج</th><th>السعر</th><th>القسم</th><th>التصنيف</th><th>الظهور</th><th>تفاصيل</th><th>صفحة المنتج</th><th></th>' +
      '</tr></thead><tbody>';
    list.forEach(function (p) {
      var o = overrides[p.key] || {};
      var flags = effectiveFlags(p.key, o);
      var flagBoxes = FLAGS.filter(function (f) { return !isOffers || f.key === 'promo'; }).map(function (f) {
        var adminLabel = f.key === 'sale' ? 'تبويب العروض (تحت)' : f.label;
        return '<label class="ad-check ad-flag"><input class="ad-p-flag" type="checkbox" data-key="' + esc(p.key) +
          '" data-flag="' + f.key + '"' + (flags[f.key] ? ' checked' : '') + '> ' + adminLabel + '</label>';
      }).join('');
      html += '<tr>' +
        '<td>' + imagePicker(o.image || p.image || '', 'ad-p-image') + '</td>' +
        '<td><input class="ad-input ad-p-name" type="text" data-key="' + esc(p.key) + '" value="' + esc(o.name || p.name) + '"><br><button class="ad-btn ghost tiny ad-product-edit-inline" type="button" data-act="edit-product" data-key="' + esc(p.key) + '"><i class="fa-solid fa-pen"></i> تعديل المنتج</button>' +
        (p._created ? '<br><span class="ad-tag ok">منتج مضاف</span>' : '') + '</td>' +
        '<td><input class="ad-input ad-p-price" type="number" min="0" step="1" data-key="' + esc(p.key) + '" value="' + esc(o.price != null ? o.price : p.price) + '"></td>' +
        '<td><select class="ad-select ad-p-cat" data-key="' + esc(p.key) + '">' +
        categoryOptions(p.category || '') + '</select></td>' +
        '<td><div class="ad-flags">' + flagBoxes + '</div></td>' +
        '<td><label class="ad-check"><input class="ad-p-visible" type="checkbox" data-key="' + esc(p.key) + '"' + (o.hidden ? '' : ' checked') + '> ظاهر</label></td>' +
        '<td><button class="ad-btn ghost tiny" type="button" data-act="edit-product" data-key="' + esc(p.key) + '"><i class="fa-solid fa-sliders"></i> تعديل</button></td>' +
        '<td><a class="ad-btn ghost tiny" href="' + esc(localPath(p.url || customProductUrl(p.key))) + '">فتح <i class="fa-solid fa-arrow-left"></i></a></td>' +
        '<td>' + (isOffers ? '<button class="ad-btn ghost tiny" type="button" data-act="remove-offer" data-key="' + esc(p.key) + '" title="إزالة من العروض"><i class="fa-solid fa-xmark"></i> إزالة</button>' : '') + (p._created ? '<button class="ad-btn danger tiny" type="button" data-act="del-product" data-key="' + esc(p.key) + '"><i class="fa-solid fa-trash-can"></i></button>' : '') + '</td>' +
        '</tr>';
    });
      html += '</tbody></table></div>';
    }
    var editing = editingProductKey && productByKey(editingProductKey);
    refs.body.innerHTML = '<div class="ad-pane" data-pane="' + (isOffers ? 'promo' : 'products') + '">' +
      (editing ? productForm(editing) : '') + html + '</div>';
    if (editing) {
      var form = doc.getElementById('adNewProductForm');
      if (form) { form.scrollIntoView({ block: 'start', behavior: 'instant' }); }
    }
    var descInput = doc.getElementById('adNewDescription');
    var descPreview = doc.getElementById('adDescriptionPreview');
    if (descInput && descPreview && global.ProductDescription) {
      global.ProductDescription.renderInto(descPreview, descInput.value);
    }
  }

  // The "promo" tab manages the top offers strip (the ad tiles). It starts
  // empty and only lists products that were added to the strip via the
  // "إضافة عروض" button. The strip is mutually exclusive with the tab groups.
  function renderPromoTab() {
    PROMO_FILTER = function (p) {
      var f = effectiveFlags(p.key);
      return !!(f && f.promo);
    };
    renderProducts();
  }

  function offersPickerHtml(products) {
    var overrides = read(PRODUCTS_KEY, {});
    var avail = products.filter(function (p) {
      return !effectiveFlags(p.key, overrides[p.key] || {}).promo;
    });
    if (!avail.length) {
      return '<div class="ad-offers-picker"><div class="ad-empty">كل المنتجات مضافة إلى العروض بالفعل.</div>' +
        '<div class="ad-row" style="margin-top:.6rem"><button class="ad-btn ghost" type="button" data-act="cancel-add-offers">إلغاء</button></div></div>';
    }
    var html = '<div class="ad-offers-picker">' +
      '<p class="ad-hint">اختر المنتجات التي تريد إضافتها إلى شريط العروض. المنتج الذي يظهر في شريط العروض لا يظهر في تبويبات المجموعات (الأكثر مبيعاً / الذهب / الجديد / العروض).</p>' +
      '<div class="ad-offers-list">';
    avail.forEach(function (p) {
      html += '<label class="ad-check"><input type="checkbox" class="ad-offer-pick" value="' + esc(p.key) + '"> ' + esc(p.name || p.key) + '</label>';
    });
    html += '</div><div class="ad-row" style="margin-top:.7rem">' +
      '<button class="ad-btn" type="button" data-act="confirm-add-offers"><i class="fa-solid fa-plus"></i> إضافة المحدد</button>' +
      '<button class="ad-btn ghost" type="button" data-act="cancel-add-offers">إلغاء</button></div></div>';
    return html;
  }

  function productOptions(selected) {
    return getAllProducts().map(function (p) {
      return '<option value="' + esc(p.key) + '"' + (p.key === selected ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
  }

  function variantRow(v) {
    return '<tr data-uid="' + esc(v.uid) + '">' +
      '<td><input class="ad-input ad-v-size" type="text" dir="ltr" value="' + esc(v.size || '') + '"></td>' +
      '<td><input class="ad-input ad-v-pack" type="text" value="' + esc(v.packaging || '') + '"></td>' +
      '<td><input class="ad-input ad-v-price" type="number" min="0" step="1" value="' + esc(v.price) + '"></td>' +
      '<td><input class="ad-input ad-v-old" type="number" min="0" step="1" value="' + esc(v.oldPrice || 0) + '"></td>' +
      '<td><label class="ad-check"><input class="ad-v-avail" type="checkbox"' + (v.available === false ? '' : ' checked') + '> متوفرة</label></td>' +
      '<td><button class="ad-btn danger tiny" type="button" data-act="del-variant" data-uid="' + esc(v.uid) + '"><i class="fa-solid fa-trash-can"></i></button></td>' +
      '</tr>';
  }

  function renderPackages() {
    var list = mergedVariants(packageProduct);
    var product = productByKey(packageProduct) || {};
    var basePrice = Number(product.price) || 0;
    var hasPackages = !!list.length;
    var html = '<h3>العبوات والأسعار</h3>' +
      '<p class="ad-hint">كل عبوة سعرها مستقل. التعديل يظهر على صفحة المنتج وفي السلة والطلب فور الحفظ.</p>' +
      '<div class="ad-row" style="margin-bottom:.8rem">' +
      '<label class="ad-label" for="adPackageProduct">المنتج</label>' +
      '<select class="ad-select" id="adPackageProduct" style="max-width:280px">' + productOptions(packageProduct) + '</select>' +
      '<button class="ad-btn" type="button" data-act="save-variants"><i class="fa-solid fa-floppy-disk"></i> حفظ العبوات</button>' +
      '<button class="ad-btn ghost" type="button" data-act="add-variant"><i class="fa-solid fa-plus"></i> إضافة عبوة</button>' +
      '<button class="ad-btn ghost" type="button" data-act="reset-variants"><i class="fa-solid fa-rotate-left"></i> استعادة الأسعار</button></div>' +
      '<p class="ad-hint">المنتج: <strong>' + esc(product.name || '—') + '</strong> · السعر الأساسي: <strong>' + esc(money(basePrice)) + '</strong>' + (hasPackages ? ' · عدد العبوات: <strong>' + list.length + '</strong>' : ' · لا توجد عبوات لهذا المنتج بعد — السعر الأساسي هو السعر المعروض.') + '</p>' +
      '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>الحجم</th><th>النوع</th><th>السعر</th><th>السعر قبل</th><th>التوفر</th><th></th></tr></thead><tbody id="adVariantBody">' + (hasPackages ? list.map(function (v) { return variantRow(v); }).join('') : '') + '</tbody></table></div>' +
      (!hasPackages ? '<div class="ad-empty">لا توجد عبوات لهذا المنتج — أضف عبوة جديدة ليتم تعيين سعرها.</div>' : '');
    refs.body.innerHTML = '<div class="ad-pane" data-pane="packages">' + html + '</div>';
  }

  function categoryOptions(selected) {
    var cats = getCategories().slice();
    if (selected && !cats.some(function (c) { return c.name === selected; })) {
      cats.push({ name: selected });
    }
    return cats.map(function (c) {
      return '<option value="' + esc(c.name) + '"' + (c.name === selected ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');
  }

  function renumberGalleryRows() {
    Array.prototype.forEach.call(refs.body.querySelectorAll('#adGalleryList .ad-gallery-row'), function (row, i) {
      var num = row.querySelector('.ad-gallery-num');
      if (num) num.textContent = i + 1;
      var del = row.querySelector('[data-act="del-gallery-image"]');
      if (del) del.setAttribute('data-index', i);
    });
  }

  function galleryRow(value, i) {
    return '<div class="ad-gallery-row">' +
      '<span class="ad-gallery-num">' + (i + 1) + '</span>' +
      '<div class="ad-gallery-pick">' + imagePicker(value, 'ad-gallery-img') + '</div>' +
      '<button class="ad-btn danger tiny" type="button" data-act="del-gallery-image" data-index="' + i + '" aria-label="حذف الصورة"><i class="fa-solid fa-trash-can"></i></button></div>';
  }

  // Homepage "من عالم العسل" gallery — stored under the reserved galleries key
  // so it syncs through the same Firebase path as product sub-images.
  var HOME_GALLERY_KEY = '__home_gallery__';
  var DEFAULT_HOME_GALLERY = [
    { src: 'assets/images/site/photo-07-800.avif', alt: 'خلايا نحل وعسل جبلي خام ذهبي من مناحل الهاشمي' },
    { src: 'assets/images/site/photo-08-800.avif', alt: 'عسل سدر مصري أصلي في عبوة زجاجية من الهاشمي للعسل الجبلي' },
    { src: 'assets/images/site/photo-09-800.avif', alt: 'قطرات عسل نحل طبيعية أثناء فرز العسل الجبلي الخام' },
    { src: 'assets/images/site/photo-10-800.avif', alt: 'أقراص شمع العسل الممتلئة بالعسل الطبيعي الخام' },
    { src: 'assets/images/site/photo-11-800.avif', alt: 'جرار عسل جبلي خام جاهزة للتعبئة في متجر الهاشمي' },
    { src: 'assets/images/site/photo-12-800.avif', alt: 'عسل طبيعي خام مع أقراص الشمع من مناحل الهاشمي' }
  ];

  function homeGalleryItems() {
    var saved = getGalleries()[HOME_GALLERY_KEY];
    if (Array.isArray(saved) && saved.length) {
      return saved.map(function (it) {
        return typeof it === 'string' ? { src: it, alt: '' } : { src: String((it && it.src) || ''), alt: String((it && it.alt) || '') };
      }).filter(function (it) { return it.src; });
    }
    return DEFAULT_HOME_GALLERY.map(function (it) { return Object.assign({}, it); });
  }

  function homeGalleryRow(item, i) {
    return '<div class="ad-gallery-row">' +
      '<span class="ad-gallery-num">' + (i + 1) + '</span>' +
      '<div class="ad-gallery-pick">' + imagePicker(item.src || '', 'ad-home-gallery-img') + '</div>' +
      '<input class="ad-input ad-home-gallery-alt" style="flex:0 1 220px" type="text" value="' + esc(item.alt || '') + '" placeholder="النص البديل للصورة (للبحث وإمكانية الوصول)">' +
      '<button class="ad-btn danger tiny" type="button" data-act="del-home-gallery-image" data-index="' + i + '" aria-label="حذف الصورة"><i class="fa-solid fa-trash-can"></i></button></div>';
  }

  function renumberHomeGalleryRows() {
    Array.prototype.forEach.call(refs.body.querySelectorAll('#adHomeGalleryList .ad-gallery-row'), function (row, i) {
      var num = row.querySelector('.ad-gallery-num');
      if (num) num.textContent = i + 1;
      var del = row.querySelector('[data-act="del-home-gallery-image"]');
      if (del) del.setAttribute('data-index', i);
    });
  }

  function renderImages() {
    var cats = getCategories();
    var catName = imageCategory && cats.some(function (c) { return c.name === imageCategory; })
      ? imageCategory : ((cats[0] || {}).name || '');
    var list = productsInCategory(catName);
    var selected = imageProduct && list.some(function (p) { return p.key === imageProduct; })
      ? imageProduct : ((list[0] || {}).key || '');
    imageCategory = catName;
    imageProduct = selected;
    var product = productByKey(selected) || {};
    var subImages = effectiveGallery(selected);
    var overrides = read(PRODUCTS_KEY, {});
    var countLabel = function (n) { return n === 1 ? 'صورة فرعية واحدة' : (n ? n + ' صور فرعية' : 'بدون صور فرعية'); };
    var homeItems = homeGalleryItems();

    var html = '<h3>مكتبة الصور</h3>' +
      '<p class="ad-hint">اختار القسم ثم المنتج، وبعدين أضف الصور الفرعية (الصور الإضافية في معرض المنتج). الصورة الرئيسية بتتعدّل من تبويب المنتجات.</p>' +
      '<div class="ad-section"><p class="ad-section-title">صور قسم «من عالم العسل» — الصفحة الرئيسية</p>' +
      '<p class="ad-hint">الصور والترتيب والنص البديل لقسم اللقطات في الصفحة الرئيسية. الحفظ يطبّق فورًا على كل الزوار.</p>' +
      '<div class="ad-gallery-list" id="adHomeGalleryList">';
    homeItems.forEach(function (it, i) { html += homeGalleryRow(it, i); });
    if (!homeItems.length) html += '<div class="ad-empty">لا توجد صور — اضغط «إضافة صورة».</div>';
    html += '</div><div class="ad-row" style="margin-top:.75rem">' +
      '<button class="ad-btn ghost" type="button" data-act="add-home-gallery-image"><i class="fa-solid fa-plus"></i> إضافة صورة</button>' +
      '<button class="ad-btn" type="button" data-act="save-home-gallery"><i class="fa-solid fa-floppy-disk"></i> حفظ وتطبيق</button></div></div>' +
      '<div class="ad-steps">' +
      '<div class="ad-step"><label class="ad-label" for="adImgCategory"><span class="ad-step-num">1</span> القسم</label>' +
      '<select class="ad-select" id="adImgCategory">' + categoryOptions(catName) + '</select></div>' +
      '<div class="ad-step"><label class="ad-label" for="adImgProduct"><span class="ad-step-num">2</span> المنتج</label>' +
      '<select class="ad-select" id="adImgProduct">' + list.map(function (p) {
        var o = overrides[p.key] || {};
        return '<option value="' + esc(p.key) + '"' + (p.key === selected ? ' selected' : '') + '>' +
          esc(o.name || p.name) + ' — ' + countLabel(effectiveGallery(p.key).length) + '</option>';
      }).join('') + '</select>' +
      '<p class="ad-hint ad-img-count">عدد الصور الفرعية: <strong>' + subImages.length + '</strong></p></div></div>' +
      '<div class="ad-section"><p class="ad-section-title">الصور الفرعية — ' + esc(product.name || 'منتج') +
      ' <small>' + subImages.length + ' صورة (بدون الصورة الرئيسية)</small></p>' +
      '<div class="ad-gallery-list" id="adGalleryList">';
    subImages.forEach(function (v, i) { html += galleryRow(v, i); });
    if (!subImages.length) html += '<div class="ad-empty">لا توجد صور فرعية — اضغط «إضافة صورة».</div>';
    html += '</div><div class="ad-row" style="margin-top:.75rem">' +
      '<button class="ad-btn ghost" type="button" data-act="add-gallery-image"><i class="fa-solid fa-plus"></i> إضافة صورة</button>' +
      '<button class="ad-btn" type="button" data-act="save-gallery"><i class="fa-solid fa-floppy-disk"></i> حفظ وتطبيق</button>' +
      '<span class="ad-hint">اسحب الصورة إلى المربع أو اضغط لاختيار ملف — بتتحفظ جوّه المتصفح.</span></div></div>' +
      '<div class="ad-section"><p class="ad-section-title">ملفات الصور المتاحة — اضغط «اختيار» لإدراجها في الصورة المحددة</p><div class="ad-gallery">';
    (DATA.images || []).forEach(function (p) {
      html += '<figure class="ad-gallery-item"><img loading="lazy" src="' + esc(sitePath(p)) + '" alt="">' +
        '<figcaption dir="ltr">' + esc(p) + '</figcaption>' +
        '<button class="ad-btn ghost tiny" type="button" data-act="pick-image" data-path="' + esc(p) + '">اختيار</button></figure>';
    });
    html += '</div></div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="images">' + html + '</div>';
  }

  function hydrateGallery() {
    allUploads().then(function (items) {
      var gallery = refs.body.querySelector('.ad-gallery');
      if (!gallery || !activeTab || activeTab !== 'images') { return; }
      Object.keys(items).forEach(function (id) {
        var fig = doc.createElement('figure');
        fig.className = 'ad-gallery-item';
        var img = doc.createElement('img');
        img.loading = 'lazy';
        img.alt = '';
        img.src = items[id];
        var caption = doc.createElement('figcaption');
        caption.dir = 'ltr';
        caption.textContent = id;
        var btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ad-btn ghost tiny';
        btn.setAttribute('data-act', 'pick-image');
        btn.setAttribute('data-path', 'idb:' + id);
        btn.textContent = 'اختيار';
        fig.appendChild(img);
        fig.appendChild(caption);
        fig.appendChild(btn);
        gallery.appendChild(fig);
      });
      hydratePickers();
    });
  }

  function renderOrders() {
    var orders = read(ORDERS_KEY, []);
    if (!Array.isArray(orders)) { orders = []; }
    // Skip the full rebuild when nothing meaningful changed (sync ticks fire
    // renders every few seconds; rebuilding the whole table each time froze
    // the panel and wiped whatever the admin was typing).
    var _osig = orders.map(function (o) { return [o.id, o.status, o.statusCode, o.total, o.shipmentStatus, o.carrierTrackingNumber, o.platformShipmentId].join('|'); }).join(';') + '|b:' + (window.STORE_BOOTED ? 1 : 0);
    if (refs.body.dataset.ordersSig === _osig && refs.body.querySelector('.ad-pane[data-pane="orders"]')) { return; }
    refs.body.dataset.ordersSig = _osig;
    var statuses = ['جديد', 'تمت الموافقة', 'تم التواصل', 'تم الحجز', 'قيد التجهيز', 'تم الشحن', 'مكتمل', 'ملغي'];
    var html = '<h3>الطلبات</h3>' +
      '<p class="ad-hint">كل الطلبات الواردة من الموقع أو المضافة من هنا، مع بيانات العميل الكاملة والموقع والملاحظة. الطلبات محفوطة محلياً على هذا الجهاز.</p>' +
      '<div class="ad-section"><p class="ad-section-title">إضافة طلب</p><div class="ad-grid">' +
      '<div class="ad-field"><label class="ad-label">اسم العميل</label><input class="ad-input" id="adOrderCustomer" type="text"></div>' +
      '<div class="ad-field"><label class="ad-label">رقم الهاتف</label><input class="ad-input" id="adOrderPhone" type="tel"></div>' +
      '<div class="ad-field"><label class="ad-label">المنتج / العبوة</label><select class="ad-select" id="adOrderProduct">' + productOptions() + '</select></div>' +
      '<div class="ad-field"><label class="ad-label">الكمية</label><input class="ad-input" id="adOrderQty" type="number" min="1" value="1"></div>' +
      '<div class="ad-field"><label class="ad-label">الإجمالي (ج.م)</label><input class="ad-input" id="adOrderTotal" type="number" min="0" value="375"></div>' +
      '<div class="ad-field"><label class="ad-label">الحالة</label><select class="ad-select" id="adOrderStatus">' +
      statuses.map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select></div>' +
      '</div><div class="ad-row" style="margin-top:.7rem"><button class="ad-btn" type="button" data-act="add-order"><i class="fa-solid fa-plus"></i> إضافة الطلب</button></div></div>';

    html += '<div class="ad-section"><p class="ad-section-title">الطلبات المسجّلة (' + orders.length + ')</p>';
    if (!orders.length) html += '<div class="ad-empty">' + (window.STORE_BOOTED ? 'لا توجد طلبات بعد.' : 'جاري تحميل الطلبات من السيرفر…') + '</div>';
    else {
      html += '<div class="ad-table-wrap"><table class="ad-table"><thead><tr>' +
        '<th>رقم الطلب</th><th>العميل</th><th>العنوان والتفاصيل</th><th>المنتجات</th><th>الإجمالي</th><th>القناة</th><th>الحالة</th><th></th>' +
        '</tr></thead><tbody>';
      orders.forEach(function (o) {
        var details = [];
        if (o.address) { details.push('العنوان: ' + esc(o.address)); }
        var _locUrl = safeUrl(o.locationUrl);
        if (_locUrl) { details.push('<a href="' + esc(_locUrl) + '" target="_blank" rel="noopener">رابط الموقع على الخريطة</a>'); }
        if (o.note) { details.push('ملاحظة: ' + esc(o.note)); }
        var _trackNo = o.carrierTrackingNumber || o.trackingNumber || o.ShipBluTrackingNumber || ''; if (_trackNo) { details.push('رقم تتبع الشحنة: <span dir="ltr">' + esc(_trackNo) + '</span>'); }
        var items = o.itemsSummary || (String(o.product || '') + ' × ' + (Number(o.qty) || 1));
        var shipped = o.statusCode === 'OUT_FOR_DELIVERY' || o.status === 'تم الشحن';
        var cancelled = o.statusCode === 'CANCELLED' || o.status === 'ملغي';
        // Unified stage chip (same labels/colors the customer sees): the
        // carrier stage from the platform wins once it passes "pending".
        var _stageChip = '';
        (function () {
          var shipMap = {
            created: ['تم الإنشاء', 'is-created'],
            'in-transit': ['في الطريق', 'is-transit'],
            'out-for-delivery': ['خارج للتسليم', 'is-out'],
            delivered: ['تم التسليم', 'is-done'],
            failed: ['فشل التسليم', 'is-error'],
            returned: ['مرتجعة', 'is-returned'],
            cancelled: ['ملغي', 'is-cancelled']
          };
          var _code = statusCode(o.statusCode || o.status);
          var _ship = String(o.shipmentStatus || '');
          var _stage = null;
          if (_code === 'CANCELLED' || o.status === 'ملغي') { _stage = { label: 'ملغي', cls: 'is-cancel' }; }
          else if (_ship && _ship !== 'pending' && shipMap[_ship]) { _stage = { label: o.shipmentStatusLabel || shipMap[_ship][0], cls: shipMap[_ship][1] }; }
          else {
            var _labels = { NEW: 'جديد', OPENED: 'تمت الموافقة', CONTACTED: 'تم التواصل', RESERVED: 'تم الحجز', PACKING: 'قيد التجهيز', OUT_FOR_DELIVERY: 'تم الشحن', PAID: 'تم التحصيل', DELIVERED: 'مكتمل', REJECTED: 'مرفوض', CANCELLED: 'ملغي' };
            var _clss = { NEW: 'is-flow', OPENED: 'is-on', CONTACTED: 'is-on', RESERVED: 'is-on', PACKING: 'is-warn', OUT_FOR_DELIVERY: 'is-warn', PAID: 'is-paid', DELIVERED: 'is-paid', REJECTED: 'is-cancel', CANCELLED: 'is-cancel' };
            _stage = { label: _labels[_code] || o.status || 'جديد', cls: _clss[_code] || 'is-flow' };
          }
          if (_stage) { _stageChip = '<br><span class="status-chip ' + _stage.cls + '">' + esc(_stage.label) + '</span>'; }
        })();
        html += '<tr>' +
          '<td dir="ltr"><small>' + esc(o.orderRef || o.id) + '</small><br><small>' + esc(o.date || '') + '</small></td>' +
          '<td>' + esc(o.customer) + '<br><small dir="ltr">' + esc(o.phone) + '</small></td>' +
          '<td>' + (details.length ? details.join('<br>') : '<small>—</small>') + '</td>' +
          '<td><small style="white-space:pre-line">' + esc(items) + '</small></td>' +
          '<td>' + esc(money(o.total)) + '</td>' +
          '<td><span class="ad-tag ' + (o.channel === 'whatsapp' ? 'warn' : 'ok') + '">' +
            (o.channel === 'whatsapp' ? 'واتساب' : (o.channel === 'platform' ? 'الموقع' : 'إدارة')) + '</span></td>' +
          '<td><select class="ad-select ad-o-status" data-id="' + esc(o.id) + '">' +
          statuses.map(function (s) { return '<option' + (s === o.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
          '</select>' + _stageChip + '</td>' +
          '<td>' +
          (o.platformShipmentId || o.shipmentId || o.carrierTrackingNumber
            ? '<span class="ad-tag ok" title="الطلب وصل منصة الشحن">✅ في منصة الشحن' + (o.shipmentStatusLabel ? ' — ' + esc(o.shipmentStatusLabel) : '') + '</span> ' +
              '<a class="ad-btn ghost tiny" href="' + SHIPPING_PANEL_URL + '/?ref=' + encodeURIComponent(o.orderRef || o.id || '') + '" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i> فتح في المنصة</a> '
            : (cancelled ? '' : '<span class="ad-tag warn" title="الطلب لسه ما وصلش منصة الشحن">⚠️ لم يصل للمنصة</span> ' +
              '<button class="ad-btn ghost tiny" type="button" data-act="push-to-platform" data-id="' + esc(o.id) + '"><i class="fa-solid fa-rotate"></i> إرسال للمنصة</button> ')) +
          (_trackNo
            ? '<span class="ad-tag ok" title="رقم التتبع من ShipBlu">رقم تتبع: <span dir="ltr">' + esc(_trackNo) + '</span></span> '
            : '') +
          (!cancelled && !shipped ? '<button class="ad-btn ghost tiny" type="button" data-act="cancel-order" data-id="' + esc(o.id) + '"><i class="fa-solid fa-xmark"></i> إلغاء الطلب</button> ' : '') +
          '<button class="ad-btn danger tiny" type="button" data-act="del-order" data-id="' + esc(o.id) + '"><i class="fa-solid fa-trash-can"></i></button></td>' +
          '</tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '</div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="orders">' + html + '</div>';
  }

  function renderComments() {
    var comments = read(COMMENTS_KEY, []);
    var html = '<h3>التقييمات والتعليقات</h3>' +
      '<p class="ad-hint">تعليقات العملاء تظهر فوراً في صفحة المنتج وصفحة الرئيسية. يمكنك إخفاء أي تعليق غير لائق أو حذفه من هنا.</p>' +
      '<p class="ad-hint">ملاحظة: التعليقات محفوطة محلياً على هذا الجهاز لأن الواجهة الخلفية غير مفعّلة بعد.</p>' +
      '<div class="ad-section"><p class="ad-section-title">إضافة تقييم</p><div class="ad-grid">' +
      '<div class="ad-field"><label class="ad-label">المنتج</label><select class="ad-select" id="adCommentProduct">' + productOptions() + '</select></div>' +
      '<div class="ad-field"><label class="ad-label">الاسم</label><input class="ad-input" id="adCommentName" type="text"></div>' +
      '<div class="ad-field"><label class="ad-label">التقييم</label><select class="ad-select" id="adCommentRating"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">التعليق</label><input class="ad-input" id="adCommentText" type="text"></div>' +
      '</div><div class="ad-row" style="margin-top:.7rem"><label class="ad-check"><input type="checkbox" id="adCommentApproved" checked> معتمد فوراً</label>' +
      '<button class="ad-btn" type="button" data-act="add-comment"><i class="fa-solid fa-plus"></i> إضافة</button></div></div>';

    html += '<div class="ad-section"><p class="ad-section-title">التعليقات (' + comments.length + ')</p>';
    if (!comments.length) html += '<div class="ad-empty">لا توجد تعليقات بعد.</div>';
    else {
      html += '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>المنتج</th><th>العميل</th><th>التقييم</th><th>التعليق</th><th>الحالة</th><th></th></tr></thead><tbody>';
      comments.forEach(function (c) {
        var p = productByKey(c.productKey);
        html += '<tr><td>' + esc(p ? p.name : c.product) + '</td><td>' + esc(c.name) + '</td>' +
          '<td>' + esc(c.rating) + ' <i class="fa-solid fa-star" style="color:#c89a17"></i></td><td>' + esc(c.text) + '</td>' +
          '<td><span class="ad-tag ' + (c.approved ? 'ok' : 'warn') + '">' + (c.approved ? 'معتمد' : 'مخفي') + '</span></td>' +
          '<td class="ad-row"><button class="ad-btn ghost tiny" type="button" data-act="toggle-comment" data-id="' + esc(c.id) + '">' + (c.approved ? 'إخفاء' : 'اعتماد') + '</button>' +
          '<button class="ad-btn danger tiny" type="button" data-act="del-comment" data-id="' + esc(c.id) + '"><i class="fa-solid fa-trash-can"></i></button></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '</div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="comments">' + html + '</div>';
  }

  /* ---------- Contact messages sent by customers ---------- */
  function renderMessages() {
    var messages = read(MESSAGES_KEY, []);
    if (!Array.isArray(messages)) { messages = []; }
    var html = '<div class="ad-section"><p class="ad-section-title">رسائل العملاء (' + messages.length + ')</p>';
    html += '<p class="ad-hint">كل رسالة تُرسل من صفحة اتصل بنا تُحفظ في Realtime Database وتظهر هنا تلقائياً.</p>';
    if (!messages.length) { html += '<div class="ad-empty">لا توجد رسائل بعد.</div>'; }
    else {
      html += '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>التاريخ</th><th>الاسم</th><th>الجوال</th><th>النوع</th><th>رقم الطلب</th><th>الرسالة</th><th></th></tr></thead><tbody>';
      messages.forEach(function (m) {
        var when = m.createdAt || m.date || '';
        var d = new Date(when);
        if (!isNaN(d.getTime())) { when = d.toLocaleString('ar-EG'); }
        var phone = digits(m.phone || (m.value && m.value.phone) || '');
        html += '<tr><td>' + esc(when) + '</td><td>' + esc(m.name || (m.value && m.value.name) || '') + '</td>' +
          '<td>' + (phone ? '<a href="tel:' + esc(phone) + '">' + esc(phone) + '</a>' : '') + '</td>' +
          '<td>' + esc(m.messageType || (m.value && m.value.messageType) || '') + '</td>' +
          '<td>' + esc(m.orderRef || (m.value && m.value.orderRef) || '') + '</td>' +
          '<td>' + esc(m.body || (m.value && m.value.message) || '') + '</td>' +
          '<td class="ad-row"><button class="ad-btn danger tiny" type="button" data-act="del-message" data-id="' + esc(m.key || m.id || '') + '"><i class="fa-solid fa-trash-can"></i></button></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '</div>';

    // Order chats are grouped per customer/order and shown in the same tab.
    var chats = read('app_admin_order_chats', []);
    if (!Array.isArray(chats)) { chats = []; }
    var groups = {};
    chats.slice().sort(function (a, b) {
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    }).forEach(function (m) {
      var ref = String(m.orderRef || m.orderKey || '');
      var key = ref || String(m.customerName || m.senderName || 'عميل');
      var name = m.customerName || m.customer || m.senderName || 'العميل';
      if (!groups[key]) {
        groups[key] = {
          key: key, ref: ref, name: name,
          phone: m.phone || m.customerPhone || '', rows: []
        };
      }
      if (name !== 'العميل') { groups[key].name = name; }
      if (m.phone || m.customerPhone) { groups[key].phone = m.phone || m.customerPhone; }
      groups[key].rows.push(m);
    });
    var groupKeys = Object.keys(groups);
    html += '<div class="ad-section" style="margin-top:1rem"><p class="ad-section-title">محادثات الطلبات (' + groupKeys.length + ')</p>' +
      '<p class="ad-hint">النقطة الخضراء = رسالة عميل لم يُرد عليها بعد. الصفراء = تم الرد على آخر رسالة.</p>';
    if (!groupKeys.length) { html += '<div class="ad-empty">لا توجد محادثات طلبات بعد.</div>'; }
    else {
      html += '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>العميل</th><th>رقم الطلب</th><th>آخر رسالة</th><th>التاريخ</th><th></th></tr></thead><tbody>';
      groupKeys.forEach(function (key) {
        var g = groups[key];
        var last = g.rows[g.rows.length - 1] || {};
        var pending = String(last.senderType || '') !== 'admin';
        var dot = pending ? 'green' : 'yellow';
        var stateLabel = pending ? 'رسالة جديدة' : 'تم الرد';
        var when = last.createdAt || '';
        var d = new Date(when);
        if (!isNaN(d.getTime())) { when = d.toLocaleString('ar-EG'); }
        html += '<tr><td><span class="ad-chat-dot is-' + dot + '" title="' + stateLabel + '"></span> ' + esc(g.name) +
          ' <span class="ad-chat-state is-' + dot + '">' + stateLabel + '</span>' +
          (g.phone ? ' <span class="ad-muted">' + esc(digits(g.phone)) + '</span>' : '') + '</td>' +
          '<td>' + esc(g.ref || '—') + '</td><td>' + esc(last.body || '') + '</td><td>' + esc(when) + '</td>' +
          '<td class="ad-row"><button class="ad-btn ghost tiny" type="button" data-act="open-order-chat" data-id="' + esc(g.key) + '"><i class="fa-solid fa-comment-dots"></i> محادثة العميل</button> <button class="ad-btn danger tiny" type="button" data-act="del-chat-conversation" data-id="' + esc(g.key) + '" aria-label="حذف المحادثة"><i class="fa-solid fa-trash-can"></i></button></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '</div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="messages">' + html + '</div>';
  }

  /* ---------- Order chat window ---------- */
  function chatKeyOf(message) {
    return String(message.orderRef || message.orderKey || '') ||
      String(message.customerName || message.customer || message.senderName || 'عميل');
  }
  function adminChatRows() {
    var chats = read('app_admin_order_chats', []);
    if (!Array.isArray(chats)) { chats = []; }
    return chats.filter(function (m) { return chatKeyOf(m) === activeChatKey; })
      .sort(function (a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); });
  }
  function renderAdminChat() {
    var list = refs.chat.querySelector('#adChatList');
    if (!list) { return; }
    list.innerHTML = '';
    adminChatRows().forEach(function (m) {
      var mine = String(m.senderType || '') === 'admin';
      var bubble = doc.createElement('article');
      bubble.className = 'ad-chat-bubble ' + (mine ? 'is-admin' : 'is-customer');
      var name = doc.createElement('strong');
      name.textContent = mine ? 'أنت' : (m.senderName || m.customerName || m.customer || 'العميل');
      var body = doc.createElement('p'); body.textContent = m.body || '';
      var time = doc.createElement('time'); time.textContent = m.createdAt || '';
      bubble.appendChild(name); bubble.appendChild(body); bubble.appendChild(time);
      var foot = doc.createElement('div');
      foot.className = 'ad-chat-bubble-foot';
      var delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ad-chat-del';
      delBtn.setAttribute('data-act', 'del-chat-message');
      delBtn.setAttribute('data-id', String(m.key || m.id || ''));
      delBtn.setAttribute('aria-label', 'حذف هذه الرسالة');
      delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
      foot.appendChild(delBtn);
      bubble.appendChild(foot);
      list.appendChild(bubble);
    });
    list.scrollTop = list.scrollHeight;
  }
  function watchChats() {
    if (chatUnsubscribe) { chatUnsubscribe(); chatUnsubscribe = null; }
    if (!window.StoreBackend || !window.StoreBackend.realtimeSubscribe) { return; }
    chatUnsubscribe = window.StoreBackend.realtimeSubscribe(function () {
      if (!refs.chat.hidden && activeChatKey) { renderAdminChat(); }
      if (!refs.panel.hidden && activeTab === 'messages') { renderActive(); }
    });
  }
  function openAdminChat(key) {
    activeChatKey = String(key || '');
    var rows = adminChatRows();
    var customer = null;
    for (var i = rows.length - 1; i >= 0; i -= 1) {
      if (String(rows[i].senderType || '') !== 'admin') { customer = rows[i]; break; }
    }
    var name = customer ? (customer.customerName || customer.customer || customer.senderName || 'العميل') : 'العميل';
    refs.chat.querySelector('#adChatTitle').textContent = 'محادثة ' + name +
      (activeChatKey && activeChatKey !== name ? ' — ' + activeChatKey : '');
    refs.chat.hidden = false;
    renderAdminChat();
    var input = refs.chat.querySelector('#adChatInput');
    if (input) { window.setTimeout(function () { input.focus(); }, 60); }
  }
  function closeAdminChat() {
    activeChatKey = '';
    refs.chat.hidden = true;
    if (!refs.panel.hidden && activeTab === 'messages') { renderActive(); }
  }
  function deleteChatMessage(btn) {
    var key = String(btn.getAttribute('data-id') || btn.getAttribute('data-key') || '');
    if (!key) { return; }
    if (global.StoreBackend && global.StoreBackend.adminDeleteChat) {
      global.StoreBackend.adminDeleteChat(key).catch(function () { /* backend may be offline */ });
    }
    var chats = read('app_admin_order_chats', []);
    if (Array.isArray(chats)) {
      write('app_admin_order_chats', chats.filter(function (m) { return String(m.key || m.id || '') !== key; }));
    }
    if (activeChatKey) { renderAdminChat(); }
  }
  function sendAdminChat() {
    if (!activeChatKey) { return; }
    var input = refs.chat.querySelector('#adChatInput');
    var body = input ? input.value.trim() : '';
    if (!body) { return; }
    var rows = adminChatRows();
    var customer = null;
    for (var i = rows.length - 1; i >= 0; i -= 1) {
      if (String(rows[i].senderType || '') !== 'admin') { customer = rows[i]; break; }
    }
    var name = customer ? (customer.customerName || customer.customer || customer.senderName || 'العميل') : 'العميل';
    var ref = customer ? String(customer.orderRef || customer.orderKey || activeChatKey) : activeChatKey;
    var key = window.DataSystem && window.DataSystem.generateKey
      ? window.DataSystem.generateKey('order_messages') : 'order-message-' + Date.now().toString(36);
    var data = {
      orderKey: activeChatKey, orderRef: ref,
      customerKey: (customer && customer.customerKey) || '',
      customerName: name, customer: name,
      phone: (customer && (customer.phone || customer.customerPhone)) || '',
      senderType: 'admin', senderName: 'الإدارة',
      body: body, readByAdmin: true, readByCustomer: false,
      createdAt: new Date().toISOString()
    };
    if (input) { input.value = ''; }
    if (window.DataSystem) {
      window.DataSystem.set('order_messages', key, data).then(function (result) {
        renderAdminChat();
        notify(result && result.success === false ? 'تعذّر إرسال الرد' : 'تم إرسال الرد للعميل');
      }).catch(function () { notify('تعذّر إرسال الرد'); });
    }
  }

  /* ---------- Analytics ---------- */
  var MONTHS_SHORT = ['ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون', 'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس'];

  function pad2(n) { return String(n).length < 2 ? '0' + n : String(n); }

  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

  function parseStoredDate(value) {
    var d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  function weekStart(date) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 1) % 7)); // السبت أول الأسبوع
    return d;
  }

  function analyticsBuckets(period) {
    var buckets = [];
    var now = new Date();
    if (period === 'week') {
      var base = weekStart(now);
      for (var w = 7; w >= 0; w--) {
        var start = new Date(base.getFullYear(), base.getMonth(), base.getDate() - w * 7);
        var end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
        buckets.push({
          key: dateKey(start),
          label: pad2(start.getDate()) + '/' + pad2(start.getMonth() + 1),
          title: pad2(start.getDate()) + '/' + pad2(start.getMonth() + 1) + ' — ' + pad2(end.getDate()) + '/' + pad2(end.getMonth() + 1),
          count: 0, revenue: 0, comments: 0
        });
      }
    } else if (period === 'day') {
      for (var d = 13; d >= 0; d--) {
        var day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - d);
        buckets.push({
          key: dateKey(day),
          label: pad2(day.getDate()) + '/' + pad2(day.getMonth() + 1),
          title: day.getDate() + '/' + (day.getMonth() + 1) + '/' + day.getFullYear(),
          count: 0, revenue: 0, comments: 0
        });
      }
    } else {
      for (var m = 11; m >= 0; m--) {
        var month = new Date(now.getFullYear(), now.getMonth() - m, 1);
        buckets.push({
          key: month.getFullYear() + '-' + pad2(month.getMonth() + 1),
          label: MONTHS_SHORT[month.getMonth()] + ' ' + month.getFullYear(),
          title: MONTHS_SHORT[month.getMonth()] + ' ' + month.getFullYear(),
          count: 0, revenue: 0, comments: 0
        });
      }
    }
    return buckets;
  }

  function analyticsChart(buckets) {
    var W = 760, H = 260, left = 46, right = 18, top = 18, bottom = 44;
    var pw = W - left - right, ph = H - top - bottom;
    var maxCount = Math.max.apply(null, buckets.map(function (b) { return b.count; }).concat([1]));
    var maxRevenue = Math.max.apply(null, buckets.map(function (b) { return b.revenue; }).concat([1]));
    var out = ['<svg class="ad-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="مخطط الطلبات والمبيعات">'];
    for (var g = 0; g <= 4; g++) {
      var gy = top + ph * (g / 4);
      var gv = Math.round(maxCount * (1 - g / 4));
      out.push('<line class="ad-chart-grid" x1="' + left + '" y1="' + gy + '" x2="' + (W - right) + '" y2="' + gy + '"></line>');
      out.push('<text class="ad-chart-axis" x="' + (left - 8) + '" y="' + (gy + 4) + '" text-anchor="end">' + gv + '</text>');
    }
    var slot = pw / buckets.length;
    var bw = Math.max(7, Math.min(28, slot * 0.55));
    var points = [];
    buckets.forEach(function (b, i) {
      var cx = left + slot * i + slot / 2;
      var h = (b.count / maxCount) * ph;
      var by = top + ph - h;
      var ry = top + ph - (b.revenue / maxRevenue) * ph;
      points.push(cx + ',' + ry);
      out.push('<g><title>' + esc(b.title + ' | طلبات: ' + b.count + ' | مبيعات: ' + money(b.revenue)) + '</title>' +
        '<rect class="ad-chart-bar" x="' + (cx - bw / 2) + '" y="' + by + '" width="' + bw + '" height="' + Math.max(h, 1) + '" rx="5"></rect></g>');
      out.push('<text class="ad-chart-axis" x="' + cx + '" y="' + (H - bottom + 20) + '" text-anchor="middle">' + esc(b.label) + '</text>');
      if (b.revenue > 0) { out.push('<circle class="ad-chart-dot" cx="' + cx + '" cy="' + ry + '" r="3"></circle>'); }
    });
    if (buckets.some(function (b) { return b.revenue > 0; })) {
      out.push('<polyline class="ad-chart-line" points="' + points.join(' ') + '"></polyline>');
    }
    var total = buckets.reduce(function (s, b) { return s + b.count; }, 0);
    if (!total) {
      out.push('<text class="ad-chart-empty" x="' + (W / 2) + '" y="' + (top + ph / 2) + '" text-anchor="middle">لا توجد طلبات في هذه الفترة بعد</text>');
    }
    out.push('</svg>');
    return out.join('');
  }

  function renderAnalytics() {
    var buckets = analyticsBuckets(analyticsPeriod);
    var byKey = {};
    buckets.forEach(function (b) { byKey[b.key] = b; });

    function bucketFor(date) {
      if (analyticsPeriod === 'month') { return byKey[date.getFullYear() + '-' + pad2(date.getMonth() + 1)]; }
      if (analyticsPeriod === 'week') { return byKey[dateKey(weekStart(date))]; }
      return byKey[dateKey(date)];
    }

    // Live orders plus the archive kept when old orders are purged after 24h.
    // Deduplicate by ref so an order counts once even while it is still live.
    var orders = read(ORDERS_KEY, []);
    if (!Array.isArray(orders)) { orders = []; }
    var archived = read('app_admin_order_archive', []);
    if (!Array.isArray(archived)) { archived = []; }
    var counted = {};
    orders.concat(archived).forEach(function (o) {
      var id = String(o.orderRef || o.id || '');
      if (!id || counted[id]) { return; }
      counted[id] = true;
      var d = parseStoredDate(o.createdAt || o.date);
      var b = d && bucketFor(d);
      if (!b) { return; }
      b.count += 1;
      b.revenue += Number(o.total) || 0;
    });

    var comments = read(COMMENTS_KEY, []);
    if (!Array.isArray(comments)) { comments = []; }
    comments.forEach(function (c) {
      var d = parseStoredDate(c.date || c.created_at);
      var b = d && bucketFor(d);
      if (b) { b.comments += 1; }
    });

    var totals = buckets.reduce(function (acc, b) {
      acc.count += b.count; acc.revenue += b.revenue; acc.comments += b.comments; return acc;
    }, { count: 0, revenue: 0, comments: 0 });

    var periods = [
      { id: 'month', label: 'كل شهر' },
      { id: 'week', label: 'كل أسبوع' },
      { id: 'day', label: 'كل يوم' }
    ];
    var html = '<h3>التحليلات</h3>' +
      '<p class="ad-hint">نظرة سريعة على الطلبات والمبيعات والتقييمات حسب الفترة المختارة. الطلبات التي تُحذف تلقائياً بعد 24 ساعة تظل محسوبة هنا من الأرشيف الإحصائي.</p>' +
      '<div class="ad-analytics-controls">' + periods.map(function (p) {
        return '<button class="ad-btn ghost tiny ad-period' + (analyticsPeriod === p.id ? ' is-active' : '') +
          '" type="button" data-act="analytics-period" data-period="' + p.id + '">' + p.label + '</button>';
      }).join('') + '</div>' +
      '<div class="ad-stats">' +
      '<div class="ad-stat"><i class="fa-solid fa-receipt"></i><b>' + totals.count + '</b><span>طلبات الفترة</span></div>' +
      '<div class="ad-stat"><i class="fa-solid fa-coins"></i><b>' + esc(money(totals.revenue)) + '</b><span>إجمالي المبيعات</span></div>' +
      '<div class="ad-stat"><i class="fa-solid fa-hand-holding-dollar"></i><b>' + esc(money(totals.count ? totals.revenue / totals.count : 0)) + '</b><span>متوسط الطلب</span></div>' +
      '<div class="ad-stat"><i class="fa-solid fa-comment-dots"></i><b>' + totals.comments + '</b><span>تقييمات جديدة</span></div>' +
      '</div>' +
      '<div class="ad-section ad-chart-card"><div class="ad-chart-head">' +
      '<p class="ad-section-title">نشاط المتجر</p>' +
      '<div class="ad-chart-legend"><span><i class="ad-legend-bar"></i> الطلبات</span><span><i class="ad-legend-line"></i> المبيعات</span></div>' +
      '</div><div class="ad-chart-wrap">' + analyticsChart(buckets) + '</div></div>';

    html += '<div class="ad-section"><p class="ad-section-title">التفصيل</p>' +
      '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>الفترة</th><th>الطلبات</th><th>المبيعات</th><th>التقييمات</th></tr></thead><tbody>';
    buckets.slice().reverse().forEach(function (b) {
      html += '<tr><td>' + esc(b.title) + '</td><td>' + b.count + '</td><td>' + esc(money(b.revenue)) + '</td><td>' + b.comments + '</td></tr>';
    });
    html += '</tbody></table></div></div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="analytics">' + html + '</div>';
  }

  function renderSettings() {
    var s = read(SETTINGS_KEY, {});
    var html = '<h3>إعدادات المتجر</h3>' +
      '<p class="ad-hint">تُطبّق هذه الإعدادات على كل صفحات الموقع فور الحفظ.</p><div class="ad-grid">' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">عنوان الموقع</label><input class="ad-input" id="adSetTitle" type="text" value="' + esc(s.title || DEFAULT_SETTINGS.title) + '"></div>' +
      '<div class="ad-field"><label class="ad-label">رقم واتساب (بدون +)</label><input class="ad-input" id="adSetWhatsapp" type="text" dir="ltr" value="' + esc(s.whatsapp || DEFAULT_SETTINGS.whatsapp) + '"></div>' +
      '<div class="ad-field"><label class="ad-label">رقم الهاتف</label><input class="ad-input" id="adSetPhone" type="text" dir="ltr" value="' + esc(s.phone || DEFAULT_SETTINGS.phone) + '"></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">نصّ طلب واتساب الافتراضي (اختياري)</label><input class="ad-input" id="adSetWaMessage" type="text" value="' + esc(s.whatsappMessage || '') + '" placeholder="اتركه فارغاً لاستخدام الرسالة التلقائية"></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">مسار الشعار</label>' + imagePicker(s.logo || DEFAULT_SETTINGS.logo, 'ad-set-logo') + '</div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">رسالة الفوتر</label><input class="ad-input" id="adSetFooter" type="text" value="' + esc(s.footerNote || DEFAULT_SETTINGS.footerNote) + '"></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">رابط Webhook منصة الشحن (Mylerz)</label><input class="ad-input" id="adSetMylerzUrl" type="text" dir="ltr" value="' + esc(s.mylerzWebhookUrl || DEFAULT_SETTINGS.mylerzWebhookUrl) + '" placeholder="' + esc(DEFAULT_SETTINGS.mylerzWebhookUrl) + '"></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">مفتاح Webhook الشحن (x-api-key)</label><input class="ad-input" id="adSetMylerzKey" type="text" dir="ltr" value="' + esc(s.mylerzWebhookKey || '') + '" placeholder="STORE_API_KEY من ملف .env في المنصة"></div>' +
      '<div class="ad-field" style="grid-column:1/-1"><label class="ad-label">منصة إدارة الشحن</label>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      '<a class="ad-btn ghost" href="' + SHIPPING_PANEL_URL + '" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i> فتح منصة الشحن (Mylerz)</a>' +
      '<button class="ad-btn ghost" type="button" data-act="test-shipping-platform"><i class="fa-solid fa-plug-circle-check"></i> اختبار الاتصال بالمنصة</button>' +
      '<span id="adShippingStatus" class="ad-hint"></span>' +
      '</div><p class="ad-hint">كل الشحن الفعلي (إنشاء بوليصة Mylerz، الإلغاء، AWB) بيتم من منصة الشحن — مش من لوحة المتجر.</p></div>' +
      '</div><div class="ad-row" style="margin-top:.8rem"><button class="ad-btn" type="button" data-act="save-settings"><i class="fa-solid fa-floppy-disk"></i> حفظ وتطبيق</button>' +
      '<button class="ad-btn ghost" type="button" data-act="reset-settings"><i class="fa-solid fa-rotate-left"></i> استعادة الافتراضي</button></div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="settings">' + html + '</div>';
  }

  function allData() {
    var data = {};
    [SETTINGS_KEY, PRODUCTS_KEY, CATS_KEY, VARIANTS_KEY, GALLERY_KEY, ORDERS_KEY, COMMENTS_KEY,
      'app_admin_order_archive', 'app_admin_newsletter', 'app_cart', 'app_favorites', 'app_customer_name', 'app_my_orders', 'app_checkout_draft'].forEach(function (key) {
      var value = global.StoreState && global.StoreState.raw(key);
      if (value != null) data[key] = value;
    });
    return data;
  }

  // Shared restore path for both file upload and the JSON textarea. Uploads
  // are cleared first so a restore really returns the store to the saved
  // state instead of leaving newer images behind.
  function restoreBackup(text) {
    var data;
    try { data = JSON.parse(text); } catch (error) { notify('الملف غير صالح — تأكد أنه JSON صحيح'); return; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) { notify('صيغة النسخة غير صحيحة'); return; }
    var keys = Object.keys(data).filter(function (key) {
      return key === UPLOADS_KEY || /^app_(admin_|cart$|favorites$|customer_name$|my_orders$)/.test(key);
    });
    if (!keys.length) { notify('الملف لا يحتوي على بيانات متجر صالحة'); return; }
    if (!global.confirm('سيتم استبدال البيانات الحالية بالنسخة المختارة. هل أنت متأكد؟')) { return; }
    var uploads = data[UPLOADS_KEY] || {};
    keys.forEach(function (key) {
      if (key !== UPLOADS_KEY && global.StoreState) { global.StoreState.set(key, data[key]); }
    });
    wipeUploads().then(function () { return writeUploads(uploads); }).then(function () {
      applySite(); renderActive(); notify('تم استيراد النسخة بنجاح');
    }).catch(function () {
      applySite(); renderActive(); notify('تم استيراد البيانات — تعذّر استيراد بعض الصور');
    });
  }

  function renderBackup() {
    var data = allData();
    data[UPLOADS_KEY] = {};
    var json = JSON.stringify(data, null, 2);
    var html = '<h3>النسخ الاحتياطي والاستيراد</h3>' +
      '<p class="ad-hint">صدّر كل بيانات المتجر واللوحة في ملف JSON، أو استورد ملفاً سابقاً لاستعادتها.</p>' +
      '<div class="ad-row" style="margin-bottom:.7rem"><button class="ad-btn" type="button" data-act="download-backup"><i class="fa-solid fa-download"></i> تنزيل نسخة ملف</button>' +
      '<button class="ad-btn ghost" type="button" data-act="load-backup-file"><i class="fa-solid fa-file-import"></i> تحميل ملف نسخة</button>' +
      '<button class="ad-btn ghost" type="button" data-act="import-backup"><i class="fa-solid fa-file-import"></i> استيراد من المربع أدناه</button>' +
      '<button class="ad-btn danger" type="button" data-act="wipe-admin"><i class="fa-solid fa-trash-can"></i> مسح بيانات اللوحة</button>' +
      '<input type="file" accept="application/json,.json" id="adBackupFile" hidden></div>' +
      '<div class="ad-field"><label class="ad-label">البيانات (JSON)</label><textarea class="ad-textarea" id="adBackupText" spellcheck="false">' + esc(json) + '</textarea></div>';
    refs.body.innerHTML = '<div class="ad-pane" data-pane="backup">' + html + '</div>';
    allUploads().then(function (items) {
      var box = refs.body.querySelector('#adBackupText');
      if (box && activeTab === 'backup') {
        data[UPLOADS_KEY] = items;
        box.value = JSON.stringify(data, null, 2);
      }
    });
  }

  function renderVisitors() {
    var visitors = read('app_admin_visitors', []);
    if (!Array.isArray(visitors)) { visitors = []; }
    // Dedupe by id (real unique visitors)
    var byId = {};
    visitors.forEach(function(v){ if(!v) return; var id = String(v.id||v.visitorId||'').trim(); if(!id) return; var prev = byId[id] || {}; byId[id] = Object.assign({}, prev, v, { id: id, name: v.name || prev.name || '', phone: v.phone || prev.phone || '', registered: !!(v.registered || v.name || v.phone || prev.name || prev.phone) }); });
    visitors = Object.keys(byId).map(function(k){ return byId[k]; });
    var registered = visitors.filter(function (v) { return v && (v.name || v.phone); });
    var named = visitors.filter(function (v) { return v && v.name; });
    var rows = visitors.slice().sort(function(a,b){ return String(b.lastSeen||b.updatedAt||'').localeCompare(String(a.lastSeen||a.updatedAt||'')); }).slice(0,200).map(function (v) {
      return '<tr>' +
        '<td><code>' + esc((v && v.id) || '') + '</code></td>' +
        '<td>' + esc((v && v.name) || '—') + '</td>' +
        '<td dir="ltr">' + esc((v && v.phone) || '—') + '</td>' +
        '<td>' + esc((v && v.browser) || '—') + '</td>' +
        '<td dir="ltr">' + esc((v && v.ip) || '—') + '</td>' +
        '<td><code>' + esc((v && v.fingerprint) || '—') + '</code></td>' +
        '<td>' + esc(((v && (v.lastSeen || v.firstSeen)) || '').slice(0,19).replace('T',' ')) + '</td>' +
      '</tr>';
    }).join('');
    refs.body.innerHTML = '<div class="ad-pane" data-pane="visitors">' +
      '<div class="ad-head"><div><h2 class="ad-title">الزوار والحسابات</h2><p class="ad-sub">معرّف يُنشأ تلقائيًا عند أول دخول (بصمة جهاز/متصفح + IP عند توفره) لمتابعة عدد الداخلين والمُسجلين.</p></div></div>' +
      '<div class="ad-cards">' +
        '<div class="ad-card"><div class="ad-card-icon"><i class="fa-solid fa-users"></i></div><div><strong>' + visitors.length + '</strong><span>زوار حقيقيون (لهم ID)</span></div></div>' +
        '<div class="ad-card"><div class="ad-card-icon"><i class="fa-solid fa-user-check"></i></div><div><strong>' + registered.length + '</strong><span>سجلوا بياناتهم (اسم/هاتف)</span></div></div>' +
        '<div class="ad-card"><div class="ad-card-icon"><i class="fa-solid fa-id-card"></i></div><div><strong>' + named.length + '</strong><span>كتبوا اسمهم</span></div></div>' +
      '</div>' +
      '<div class="ad-section" style="margin-top:16px"><p class="ad-section-title">سجل الزوار (' + visitors.length + ')</p>' +
      (visitors.length ? '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>ID</th><th>الاسم</th><th>الهاتف</th><th>المتصفح</th><th>IP</th><th>البصمة</th><th>آخر ظهور</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="ad-empty">لا يوجد زوار مسجلون بعد.</div>') +
      '</div></div>';
  }

  function adminReceiptHtml(r) {
    var items = Array.isArray(r.items) ? r.items : [];
    var rows = items.map(function (it, i) {
      var qty = Number(it.qty) || 1;
      var price = Number(it.price) || 0;
      return '<tr><td style="padding:8px;border-bottom:1px solid #eee;text-align:center">' + (i+1) + '</td><td style="padding:8px;border-bottom:1px solid #eee">' + esc(it.name||'') + '</td><td style="padding:8px;border-bottom:1px solid #eee;text-align:center">' + qty + '</td><td style="padding:8px;border-bottom:1px solid #eee;text-align:center">' + esc(String(price)) + '</td><td style="padding:8px;border-bottom:1px solid #eee;text-align:center">' + esc(String(price*qty)) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" style="padding:8px">' + esc(r.itemsSummary||'') + '</td></tr>';
    return '<div style="font-family:Tahoma,Arial,sans-serif;direction:rtl;color:#2a2118;line-height:1.7">' +
      '<h2 style="margin:0 0 8px;color:#6b4a1f">بوليصة طلب - الهاشمي</h2>' +
      '<div><strong>رقم البوليصة:</strong> ' + esc(r.receiptId||r.id||'') + '</div>' +
      '<div><strong>رقم الطلب:</strong> ' + esc(r.orderRef||'') + '</div>' +
      '<div><strong>العميل:</strong> ' + esc(r.customerName||'') + ' — ' + esc(r.phone||'') + '</div>' +
      '<div><strong>ID:</strong> ' + esc(r.visitorId||r.customerId||'') + '</div>' +
      '<div><strong>التاريخ:</strong> ' + esc(String(r.createdAt||'').replace('T',' ').slice(0,19)) + '</div>' +
      '<div style="margin:10px 0"><strong>العنوان:</strong> ' + esc(r.address||'—') + '</div>' +
      '<table style="width:100%;border-collapse:collapse;margin:10px 0"><thead><tr style="background:#faf3e8"><th style="padding:8px">#</th><th style="padding:8px">المنتج</th><th style="padding:8px">الكمية</th><th style="padding:8px">السعر</th><th style="padding:8px">الإجمالي</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div style="font-size:18px;font-weight:800;color:#8a5a22">الإجمالي: ' + esc((window.formatMoney?window.formatMoney(r.total):String(r.total||0))) + '</div>' +
      '</div>';
  }
  function openAdminReceipt(id) {
    var receipts = read('app_admin_receipts', []);
    if (!Array.isArray(receipts)) receipts = [];
    var r = receipts.find(function(x){ return String(x && (x.id||x.receiptId||x.orderRef)) === String(id); });
    if (!r) return;
    var w = window.open('', '_blank', 'width=900,height=900');
    if (!w) { if (global.showToast) { global.showToast('تعذر فتح نافذة البوليصة'); } else { alert('تعذر فتح نافذة البوليصة'); } return; }
    w.document.write('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>بوليصة</title></head><body style="margin:20px;background:#f6f1e8">' + adminReceiptHtml(r) + '<script>window.onload=function(){window.print&&0;}</script></body></html>');
    w.document.close();
  }

  // clear all receipts
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-act="clear-receipts"]') : null;
    if (!btn) return;
    e.preventDefault();
    if (!confirm('هل تريد حذف كل البوليصات؟')) return;
    var pane = btn.closest ? btn.closest('.ad-pane[data-pane="receipts"]') : null;
    var tb = pane && pane.querySelector('tbody');
    if (tb) { tb.innerHTML = ''; }
    markOwnWrite('app_admin_receipts');
    write('app_admin_receipts', []);
    notify('تم حذف كل البوليصات');
  });
  // admin receipt delete handler
  document.addEventListener('click', function (e) {
    var del = e.target && e.target.closest ? e.target.closest('[data-receipt-delete]') : null;
    if (!del || !del.closest('.ad-pane[data-pane="receipts"]')) return;
    e.preventDefault();
    e.stopPropagation();
    var id = del.getAttribute('data-receipt-delete');
    if (!confirm('هل تريد حذف هذه البوليصة؟')) return;
    // Optimistic: drop the row now; the storage listener re-renders the
    // pane once from the updated state in the background.
    var rTr = del.closest ? del.closest('tr') : null;
    if (rTr && rTr.parentNode) { rTr.parentNode.removeChild(rTr); }
    var receipts = read('app_admin_receipts', []);
    if (!Array.isArray(receipts)) receipts = [];
    receipts = receipts.filter(function(x){ return String(x && (x.id||x.receiptId||x.orderRef)) !== String(id); });
    markOwnWrite('app_admin_receipts');
    write('app_admin_receipts', receipts);
    notify('تم حذف البوليصة');
  });
  // admin receipt open handler
  document.addEventListener('click', function(e){
    var t = e.target && e.target.closest ? e.target.closest('[data-receipt-open]') : null;
    if(!t || !t.closest('.ad-pane[data-pane="receipts"]')) return;
    e.preventDefault();
    openAdminReceipt(t.getAttribute('data-receipt-open'));
  });

  function receiptFromOrder(o) {
    if (!o) return null;
    return {
      id: o.receiptId || ('R-' + (o.orderRef || o.id || '')),
      receiptId: o.receiptId || ('R-' + (o.orderRef || o.id || '')),
      orderRef: o.orderRef || o.id || '',
      visitorId: o.visitorId || o.customerId || '',
      customerId: o.customerId || o.visitorId || '',
      customerName: o.customer || o.customerName || '',
      phone: o.phone || '',
      address: o.address || '',
      note: o.note || '',
      itemsSummary: o.itemsSummary || o.product || '',
      total: o.total || 0,
      paymentMethod: 'الدفع عند الاستلام',
      status: o.status || o.statusCode || 'NEW',
      createdAt: o.createdAt || ''
    };
  }
  function renderReceiptsAdmin() {
    var receipts = read('app_admin_receipts', []);
    if (!Array.isArray(receipts)) { receipts = []; }
    if (!receipts.length) {
      var orders = read('app_admin_orders', []);
      if (Array.isArray(orders)) {
        receipts = orders.map(receiptFromOrder).filter(Boolean);
      }
    }
    var _rsig = receipts.map(function (r) { return [r.receiptId || r.id, r.orderRef, r.total, r.status].join('|'); }).join(';') + '|b:' + (window.STORE_BOOTED ? 1 : 0);
    if (refs.body.dataset.receiptsSig === _rsig && refs.body.querySelector('.ad-pane[data-pane="receipts"]')) { return; }
    refs.body.dataset.receiptsSig = _rsig;
    var rows = receipts.slice().sort(function(a,b){ return String(b.createdAt||'').localeCompare(String(a.createdAt||'')); }).slice(0,200).map(function (r) {
      var total = (window.formatMoney ? window.formatMoney(r.total) : (r.total||0));
      var rid = esc(String(r.receiptId || r.id || r.orderRef || ''));
      return '<tr class="ad-receipt-row" data-receipt-open="' + rid + '" style="cursor:pointer">' +
        '<td><code>' + esc(r.receiptId || r.id || '') + '</code></td>' +
        '<td><code>' + esc(r.orderRef || '') + '</code></td>' +
        '<td>' + esc(r.customerName || '—') + '</td>' +
        '<td dir="ltr">' + esc(r.phone || '—') + '</td>' +
        '<td>' + esc(String(total)) + '</td>' +
        '<td>' + esc((r.createdAt || '').slice(0,19).replace('T',' ')) + '</td>' +
        '<td style="white-space:nowrap"><button type="button" class="ad-btn ad-btn-ghost ad-btn-sm" data-receipt-open="' + rid + '">عرض</button> <button type="button" class="ad-btn ad-btn-danger ad-btn-sm" data-receipt-delete="' + rid + '">حذف</button></td>' +
      '</tr>';
    }).join('');
    refs.body.innerHTML = '<div class="ad-pane" data-pane="receipts">' +
      '<div class="ad-head"><div><h2 class="ad-title">البوليصات</h2><p class="ad-sub">كل بوليصة مرتبطة بطلب. تقدر تعرضها أو تحذفها.</p></div>' +
      '<div class="ad-actions"><button type="button" class="ad-btn ad-btn-danger" data-act="clear-receipts"' + (receipts.length ? '' : ' disabled') + '>حذف كل البوليصات</button></div></div>' +
      '<div class="ad-section"><p class="ad-section-title">كل البوليصات (' + receipts.length + ')</p>' +
      (receipts.length ? '<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>رقم البوليصة</th><th>رقم الطلب</th><th>الاسم</th><th>الهاتف</th><th>الإجمالي</th><th>التاريخ</th><th>إجراء</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="ad-empty">' + (window.STORE_BOOTED ? 'لا توجد بوليصات بعد.' : 'جاري تحميل البوليصات من السيرفر…') + '</div>') +
      '</div></div>';
  }

  var RENDERERS = {
    overview: renderOverview, categories: renderCategories, products: renderProducts, promo: renderPromoTab,
    packages: renderPackages, images: renderImages, orders: renderOrders,
    receipts: renderReceiptsAdmin,
    comments: renderComments, messages: renderMessages,
    settings: renderSettings, backup: renderBackup
  };

  function renderActive() {
    if (RENDERERS[activeTab]) { RENDERERS[activeTab](); }
    hydratePickers();
    if (activeTab === 'images') { hydrateGallery(); }
  }

  function switchTab(id) {
    if (!RENDERERS[id]) return;
    activeTab = id;
    if (id !== 'promo') { OFFERS_PICKER_OPEN = false; }
    Array.prototype.forEach.call(refs.tabs.querySelectorAll('.ad-tab'), function (btn) {
      var on = btn.getAttribute('data-tab') === id;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    renderActive();
  }

  // The panel fills the viewport, so stop the storefront behind it from
  // scrolling (that scrollbar would leave a thin uncovered strip on the right).
  function lockScroll() {
    doc.documentElement.style.overflow = 'hidden';
    doc.body.style.overflow = 'hidden';
  }

  function unlockScroll() {
    doc.documentElement.style.overflow = '';
    doc.body.style.overflow = '';
  }

  function requestAdminOpen() {
    if (isAuthed()) { openPanel(); return; }
    lockScroll();
    refs.backdrop.hidden = false;
    refs.password.value = '';
    refs.error.textContent = '';
    setTimeout(function(){ try { refs.password.focus(); } catch(e) {} }, 50);
  }
  window.openAdminPanel = requestAdminOpen;
  window.__openAdminPanel = requestAdminOpen;
  function openPanel() {
    lockScroll();
    refs.backdrop.hidden = true;
    refs.panel.hidden = false;
    renderActive();
  }

  /* X / Escape: close only. The login session stays alive, so reopening the
     panel (fab or ?admin=1) needs no password; only خروج signs out. */
  function closePanel() {
    try { global.sessionStorage.removeItem('app_admin_panel_open'); } catch (e) {}
    refs.panel.hidden = true;
    unlockScroll();
  }

  function isAuthed() {
    try { return global.sessionStorage.getItem(AUTH_KEY) === '1'; } catch (error) { return false; }
  }

  var shippingBusy = {};
  var ownWriteGuard = { key: '', at: 0 };
  function markOwnWrite(key) { ownWriteGuard.key = key; ownWriteGuard.at = Date.now(); }
  function hasShippingBusy(){ return Object.keys(shippingBusy).some(function(k){ return !!shippingBusy[k]; }); }

  var _adminRenderTimer = 0;
  function scheduleAdminRender(delay) {
    if (_adminRenderTimer) return;
    _adminRenderTimer = global.setTimeout(function () {
      _adminRenderTimer = 0;
      if (!refs.panel || refs.panel.hidden) return;
      if (['overview', 'orders', 'comments', 'messages', 'receipts'].indexOf(activeTab) === -1) return;
      if (activeTab === 'orders' && hasShippingBusy()) { scheduleAdminRender(250); return; }
      renderActive();
    }, delay || 120);
  }

  /* ---------- actions ---------- */
  // Save handlers already changed the inputs in place. Re-applying the site is
  // enough; re-rendering the whole pane on every save would waste a frame.
  function commit(message, rerender) {
    applySite();
    if (rerender) { renderActive(); }
    notify(message);
    // Notify other tabs (product pages) of admin updates via localStorage timestamp
    try {
      localStorage.setItem('elhashimi_admin_updated', Date.now().toString());
    } catch (e) { /* localStorage not available */ }
    // Also try BroadcastChannel as fallback
    try {
      var channel = new BroadcastChannel('elhashimi-admin');
      channel.postMessage({ type: 'admin-updated', timestamp: Date.now() });
      channel.close();
    } catch (e) { /* BroadcastChannel not supported */ }
  }

  function saveSpecDefinitions(silent) {
    var rows = refs.body.querySelectorAll('#adSpecDefinitionBody tr');
    var definitions = [];
    var inlineLabels = {};
    Array.prototype.forEach.call(refs.body.querySelectorAll('.ad-spec-label-inline'), function (input) {
      var key = input.getAttribute('data-spec-label-key');
      if (key) { inlineLabels[key] = input.value.trim(); }
    });
    Array.prototype.forEach.call(rows, function (row, index) {
      var label = row.querySelector('.ad-spec-label');
      var key = row.querySelector('.ad-spec-key');
      var type = row.querySelector('.ad-spec-type');
      var active = row.querySelector('.ad-spec-active');
      var fieldKey = key && key.value ? key.value : ('field-' + Date.now().toString(36) + '-' + index);
      var text = inlineLabels[fieldKey] || (label ? label.value.trim() : '');
      if (!text) { return; }
      definitions.push({
        fieldKey: fieldKey,
        label: text,
        fieldType: type ? type.value : 'text',
        active: !!(active && active.checked),
        sortOrder: (index + 1) * 10
      });
    });
    if (!definitions.length) { if (!silent) { notify('أضف حقل مواصفات واحدًا على الأقل'); } return false; }
    write(SPEC_DEFS_KEY, definitions);
    var fieldsGrid = refs.body.querySelector('#adNewProductForm > .ad-grid');
    if (fieldsGrid) {
      var activeKeys = definitions.filter(function (definition) { return definition.active !== false; }).map(function (definition) { return definition.fieldKey; });
      Array.prototype.forEach.call(fieldsGrid.querySelectorAll('.ad-np-spec'), function (input) {
        if (activeKeys.indexOf(input.getAttribute('data-spec')) === -1 && input.parentNode) { input.parentNode.remove(); }
      });
      definitions.filter(function (definition) { return definition.active !== false; }).forEach(function (definition) {
        var input = fieldsGrid.querySelector('.ad-np-spec[data-spec="' + definition.fieldKey + '"]');
        if (input) {
          var label = input.parentNode.querySelector('.ad-label');
          if (label) { label.textContent = 'قيمة ' + definition.label; }
          var inlineLabel = input.parentNode.querySelector('.ad-spec-label-inline');
          if (inlineLabel) { inlineLabel.value = definition.label; }
          return;
        }
        var html = '<div class="ad-field ad-spec-value-field"><label class="ad-label">اسم الحقل</label><input class="ad-input ad-spec-label-inline" data-spec-label-key="' + esc(definition.fieldKey) + '" type="text" value="' + esc(definition.label) + '"><label class="ad-label">قيمة ' + esc(definition.label) + '</label><input class="ad-input ad-np-spec" data-spec="' + esc(definition.fieldKey) + '" type="' + (definition.fieldType === 'number' ? 'number' : 'text') + '" value=""><label class="ad-check"><input class="ad-np-spec-visible" data-spec="' + esc(definition.fieldKey) + '" type="checkbox" checked> إظهار هذا الحقل</label></div>';
        fieldsGrid.insertAdjacentHTML('beforeend', html);
      });
    }
    if (!silent) { notify('تم حفظ أسماء وحقول المواصفات'); }
    return true;
  }

  function addSpecDefinition() {
    var body = refs.body.querySelector('#adSpecDefinitionBody');
    if (!body) { return; }
    var index = body.querySelectorAll('tr').length;
    var key = 'field-' + Date.now().toString(36) + '-' + index;
    body.insertAdjacentHTML('beforeend', '<tr data-spec-row="' + index + '"><td><input class="ad-input ad-spec-label" type="text" value="حقل جديد"></td><td><select class="ad-select ad-spec-type"><option value="text" selected>نص</option><option value="number">رقم</option><option value="boolean">نعم / لا</option><option value="percentage">نسبة مئوية</option></select></td><td><label class="ad-check"><input class="ad-spec-active" type="checkbox" checked> ظاهر</label></td><td><button class="ad-btn danger tiny" type="button" data-act="del-spec-definition" data-index="' + index + '"><i class="fa-solid fa-trash-can"></i></button><input class="ad-spec-key" type="hidden" value="' + esc(key) + '"></td></tr>');
  }

  function setSpecVisibility(count) {
    var inputs = Array.prototype.slice.call(refs.body.querySelectorAll('.ad-np-spec-visible'));
    var visibleCount = count === 'all' ? inputs.length : count === 'none' ? 0 : Number(count) || 0;
    inputs.forEach(function (input, index) { input.checked = index < visibleCount; });
  }

  // The light snapshot can serve product photos as /api/product-image URLs;
  // such a URL must never be persisted as the stored photo.
  function isImageProxyUrl(value) { return /^\/api\/product-image\?/.test(String(value || '').trim()); }

  function saveProducts() {
    // Sync the quick-table image input with the product form image when the
    // form is open for that product, so a changed image is not reverted.
    var formImg = refs.body.querySelector('.ad-np-image');
    var formKey = refs.body.querySelector('#adNewKey');
    if (formImg && formKey && formKey.value) {
      var rowImg = refs.body.querySelector('.ad-p-image[data-key="' + formKey.value + '"]');
      if (rowImg && rowImg.value.trim() !== formImg.value.trim()) {
        rowImg.value = formImg.value.trim();
      }
    }
    var overrides = read(PRODUCTS_KEY, {});
    Array.prototype.forEach.call(refs.body.querySelectorAll('.ad-p-name'), function (input) {
      var key = input.getAttribute('data-key');
      var price = refs.body.querySelector('.ad-p-price[data-key="' + key + '"]');
      var cat = refs.body.querySelector('.ad-p-cat[data-key="' + key + '"]');
      var visible = refs.body.querySelector('.ad-p-visible[data-key="' + key + '"]');
      var image = refs.body.querySelector('.ad-p-image[data-key="' + key + '"]') ||
        input.closest('tr').querySelector('.ad-p-image');
      var base = productByKey(key) || {};
      var imageValue = (image && image.value.trim() !== '') ? image.value.trim() : (base.image || '');
      if (isImageProxyUrl(imageValue)) {
        notify('بيانات صور المنتجات لسه بتتحمل من السيرفر — استنى لحظة وأعد الحفظ');
        return;
      }
      var flags = {};
      FLAGS.forEach(function (f) {
        var box = refs.body.querySelector('.ad-p-flag[data-key="' + key + '"][data-flag="' + f.key + '"]');
        flags[f.key] = !!(box && box.checked);
      });
      flags = exclusiveFlags(flags);
      // Keep details saved by the full product form (description, packages,
      // specs...) when only the quick table is used for an edit.
      overrides[key] = Object.assign({}, overrides[key] || {}, {
        name: input.value.trim() || base.name,
        price: (price && String(price.value).trim() !== '') ? (Number(price.value) || 0) : (base.price || 0),
        category: cat ? cat.value : base.category,
        image: imageValue,
        hidden: !(visible && visible.checked),
        best: flags.best,
        featured: flags.featured,
        new: flags.new,
        sale: flags.sale,
        promo: flags.promo
      });
    });
    write(PRODUCTS_KEY, overrides);
    commit('تم حفظ المنتجات وتطبيقها على المتجر');
  }

  function saveNewProduct() {
    var get = function (id) { return refs.body.querySelector('#' + id); };
    var name = get('adNewName') ? get('adNewName').value.trim() : '';
    if (!name) { notify('اكتب اسم المنتج أولاً'); if (get('adNewName')) { get('adNewName').focus(); } return; }
    if (!saveSpecDefinitions(true)) { return; }
    var category = get('adNewCategoryOther') && get('adNewCategoryOther').value.trim();
    if (!category && get('adNewCategory')) { category = get('adNewCategory').value; }
    category = category || (getCategories()[0] && getCategories()[0].name) || 'عسل جبلي';

    // A new category entered in the form becomes a real category so it appears
    // in the shop filter and in the category manager.
    var cats = getCategories().slice();
    if (!cats.some(function (c) { return c.name === category; })) {
      cats.push({ name: category, desc: '', icon: 'jar', image: '', url: 'shop.html?app_cat=' + encodeURIComponent(category) });
      write(CATS_KEY, cats);
    }

    var key = get('adNewKey') && get('adNewKey').value.trim();
    var editing = !!key;
    if (!key) { key = 'adprod-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
    var existingProduct = productByKey(key) || {};
    var flags = {
      best: !!(get('adNewBest') && get('adNewBest').checked),
      featured: !!(get('adNewFeatured') && get('adNewFeatured').checked),
      'new': !!(get('adNewIsNew') && get('adNewIsNew').checked),
      sale: !!(get('adNewSale') && get('adNewSale').checked),
      promo: !!(get('adNewPromo') && get('adNewPromo').checked)
    };
    flags = exclusiveFlags(flags);
    var specs = Object.assign({}, existingProduct.specs || {});
    var specVisible = Object.assign({}, existingProduct.specVisible || {});
    Array.prototype.forEach.call(refs.body.querySelectorAll('.ad-np-spec'), function (input) {
      var value = input.value.trim();
      var fieldKey = input.getAttribute('data-spec');
      if (value) { specs[fieldKey] = value; }
      else { delete specs[fieldKey]; }
    });
    Array.prototype.forEach.call(refs.body.querySelectorAll('.ad-np-spec-visible'), function (input) {
      specVisible[input.getAttribute('data-spec')] = !!input.checked;
    });

    var products = read(PRODUCTS_KEY, {});
    var newProductImage = get('adNewName') && refs.body.querySelector('.ad-np-image') ? refs.body.querySelector('.ad-np-image').value.trim() : '';
    if (isImageProxyUrl(newProductImage)) {
      notify('بيانات الصور لسه بتتحمل من السيرفر — استنى لحظة وأعد المحاولة');
      return;
    }
    var productRecord = {
      _created: true,
      createdAt: existingProduct.createdAt || new Date().toISOString(),
      key: key,
      name: name,
      url: existingProduct.url || customProductUrl(key),
      category: category,
      price: Number(get('adNewPrice') && get('adNewPrice').value) || 0,
      oldPrice: Number(get('adNewOldPrice') && get('adNewOldPrice').value) || 0,
      // Star rating is calculated from customer comments, never entered here.
      rating: 0,
      short: get('adNewShort') ? get('adNewShort').value.trim() : '',
      description: get('adNewDescription') ? get('adNewDescription').value.trim() : '',
      image: newProductImage,
      hidden: !(get('adNewVisible') && get('adNewVisible').checked),
      best: flags.best,
      featured: flags.featured,
      'new': flags['new'],
      sale: flags.sale,
      promo: flags.promo,
      organic: !!(get('adNewOrganic') && get('adNewOrganic').checked),
      specs: specs,
      specVisible: specVisible
    };
    if (editing && !existingProduct.description && !productRecord.description) { delete productRecord.description; }
    if (editing && !existingProduct.short && !productRecord.short) { delete productRecord.short; }
    var hasSpecVisibilityEdit = Object.keys(specVisible).some(function (fieldKey) { return specVisible[fieldKey] === false; });
    if (!existingProduct._created && !Object.keys(specs).length && !hasSpecVisibilityEdit) {
      delete productRecord.specs;
      delete productRecord.specVisible;
    }
    products[key] = productRecord;
    write(PRODUCTS_KEY, products);

    var variantRows = {};
    // Package image editing was removed because the price templates have no
    // package photos. Keep any image already stored for an edited product.
    var oldVariants = getVariantOverrides()[key] || {};
    Array.prototype.forEach.call(refs.body.querySelectorAll('#adNewVariantBody tr'), function (tr) {
      var uid = tr.getAttribute('data-uid') || ('ad-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
      var find = function (cls) { return tr.querySelector(cls); };
      var size = find('.ad-nv-size') ? find('.ad-nv-size').value.trim() : '';
      var pack = find('.ad-nv-pack') ? find('.ad-nv-pack').value.trim() : '';
      var price = Number(find('.ad-nv-price') && find('.ad-nv-price').value) || 0;
      var oldPrice = Number(find('.ad-nv-old') && find('.ad-nv-old').value) || 0;
      var image = (oldVariants[uid] && oldVariants[uid].image) || '';
      // Empty package rows are ignored so a new product with no packages uses
      // its base price instead of showing a blank button.
      if (!size && !pack && !price && !image) { return; }
      variantRows[uid] = {
        _added: true,
        size: size,
        packaging: pack,
        price: price,
        oldPrice: oldPrice,
        image: image,
        available: !(find('.ad-nv-avail') && !find('.ad-nv-avail').checked)
      };
    });
    var allVariants = getVariantOverrides();
    allVariants[key] = variantRows;
    write(VARIANTS_KEY, allVariants);

    var gallery = Array.prototype.map.call(refs.body.querySelectorAll('#adNewGalleryList .ad-ng-img'), function (input) {
      return input.value.trim();
    }).filter(function (value) { return !!value; });
    var galleries = getGalleries();
    galleries[key] = gallery;
    write(GALLERY_KEY, galleries);

    editingProductKey = key;
    commit(editing ? 'تم حفظ تفاصيل المنتج وتطبيقها' : 'تمت إضافة المنتج وتطبيقه على المتجر', true);
  }

  function saveCategories() {
    var rows = [];
    Array.prototype.forEach.call(refs.body.querySelectorAll('#adCatBody tr'), function (tr) {
      var get = function (cls) { return tr.querySelector(cls); };
      rows.push({
        name: get('.ad-c-name').value.trim(),
        desc: get('.ad-c-desc').value.trim(),
        icon: get('.ad-c-icon').value.trim() || 'jar',
        image: get('.ad-c-image').value.trim(),
        url: 'shop.html?app_cat=' + encodeURIComponent(get('.ad-c-name').value.trim())
      });
    });
    write(CATS_KEY, rows.filter(function (c) { return c.name; }));
    commit('تم حفظ الأقسام وتطبيقها');
  }

  function saveVariants() {
    var key = packageProduct;
    var all = getVariantOverrides();
    var allRows = {};
    // The package photo column is gone; never overwrite an image that was
    // already saved for one of these packages.
    var currentImages = {};
    mergedVariants(key).forEach(function (v) { currentImages[v.uid] = v.image || ''; });
    Array.prototype.forEach.call(refs.body.querySelectorAll('#adVariantBody tr'), function (tr) {
      var uid = tr.getAttribute('data-uid');
      var get = function (cls) { return tr.querySelector(cls); };
      allRows[uid] = {
        _added: /^ad-/.test(uid),
        size: get('.ad-v-size').value.trim(),
        packaging: get('.ad-v-pack').value.trim(),
        price: Number(get('.ad-v-price').value) || 0,
        oldPrice: Number(get('.ad-v-old').value) || 0,
        image: currentImages[uid] || '',
        available: get('.ad-v-avail').checked
      };
    });
    all[key] = allRows;
    write(VARIANTS_KEY, all);
    commit('تم حفظ العبوات والأسعار');
  }

  function addOrder() {
    var key = refs.body.querySelector('#adOrderProduct').value;
    var p = productByKey(key) || {};
    var qty = Math.max(1, Number(refs.body.querySelector('#adOrderQty').value) || 1);
    var total = Number(refs.body.querySelector('#adOrderTotal').value) || (Number(p.price) * qty);
    var customer = refs.body.querySelector('#adOrderCustomer').value.trim();
    if (!customer) { notify('اكتب اسم العميل أولاً'); return; }
    var orders = read(ORDERS_KEY, []);
    if (!Array.isArray(orders)) { orders = []; }
    var status = refs.body.querySelector('#adOrderStatus').value;
    // منع تكرار orderRef: نضيف جزء عشوائي صغير
    var ref = 'HS-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    var order = {
      id: ref, orderRef: ref, customer: customer,
      phone: refs.body.querySelector('#adOrderPhone').value.trim(),
      address: '', note: '', locationUrl: '', items: [],
      itemsSummary: (p.name || key) + ' × ' + qty,
      productKey: key, product: p.name || key, qty: qty, total: total,
      status: status, statusCode: statusCode(status), channel: 'admin',
      date: new Date().toLocaleString('ar-EG'), createdAt: new Date().toISOString(),
      timelineJson: JSON.stringify([{ status: statusCode(status), at: new Date().toISOString(), by: 'الإدارة' }])
    };
    orders.unshift(order);
    write(ORDERS_KEY, orders.slice(0, 100));
    commit('تمت إضافة الطلب', true);
    if (global.StoreBackend && global.StoreBackend.saveOrder) {
      global.StoreBackend.saveOrder(order).catch(function () {});
    }
  }

  function addComment() {
    var key = refs.body.querySelector('#adCommentProduct').value;
    var text = refs.body.querySelector('#adCommentText').value.trim();
    var name = refs.body.querySelector('#adCommentName').value.trim();
    if (!text || !name) { notify('اكتب الاسم والتعليق أولاً'); return; }
    var comments = read(COMMENTS_KEY, []);
    comments.unshift({
      id: String(Date.now()).slice(-6), productKey: key,
      product: (productByKey(key) || {}).name || key, name: name,
      rating: Number(refs.body.querySelector('#adCommentRating').value) || 5,
      text: text, approved: refs.body.querySelector('#adCommentApproved').checked,
      date: new Date().toLocaleString('ar-EG')
    });
    write(COMMENTS_KEY, comments.slice(0, 200));
    commit('تمت إضافة التقييم', true);
  }

  // Best-effort: cancel the platform shipment (and with it the Mylerz AWB)
  // when the store admin cancels/deletes the order here, so no ghost
  // shipment keeps living in the shipping panel for a dead order.
  function cancelPlatformShipment(order) {
    var shipmentId = order && order.platformShipmentId;
    if (!shipmentId || !global.fetch) { return; }
    var settings = mylerzSettings() || {};
    var url = String(settings.mylerzWebhookUrl || '').trim() || (SHIPPING_PANEL_URL + '/api/webhooks/store');
    var origin = '';
    try { origin = new global.URL(url).origin; } catch (e) { origin = SHIPPING_PANEL_URL; }
    if (!origin) { return; }
    var headers = { 'Content-Type': 'application/json' };
    if (settings.mylerzAdminToken) { headers['x-admin-token'] = settings.mylerzAdminToken; }
    global.fetch(origin + '/api/shipments/' + encodeURIComponent(shipmentId) + '/cancel', {
      method: 'POST', headers: headers, body: '{}'
    }).catch(function () {});
  }

  function handleAction(action, target) {
    if (action === 'save-products') return saveProducts();
    if (action === 'save-spec-definitions') return saveSpecDefinitions();
    if (action === 'add-spec-definition') return addSpecDefinition();
    if (action === 'set-spec-visibility') return setSpecVisibility(target);
    if (action === 'del-spec-definition') {
      var specRow = refs.body.querySelector('#adSpecDefinitionBody tr[data-spec-row="' + target + '"]');
      if (specRow && specRow.parentNode) { specRow.parentNode.removeChild(specRow); }
      return;
    }
    if (action === 'reset-products') {
      if (global.confirm('ستتم استعادة المنتجات الأصلية وحذف المنتجات المضافة. هل أنت متأكد؟')) {
        if (global.StoreState) { global.StoreState.remove(PRODUCTS_KEY); } global.location.reload();
      }
      return;
    }
    if (action === 'add-offers') { OFFERS_PICKER_OPEN = true; renderActive(); return; }
    if (action === 'cancel-add-offers') { OFFERS_PICKER_OPEN = false; renderActive(); return; }
    if (action === 'confirm-add-offers') {
      var picked = [];
      Array.prototype.forEach.call(refs.body.querySelectorAll('.ad-offer-pick:checked'), function (box) { picked.push(box.value); });
      if (!picked.length) { notify('اختر منتجاً واحداً على الأقل'); return; }
      var offerOverrides = read(PRODUCTS_KEY, {});
      picked.forEach(function (key) {
        offerOverrides[key] = Object.assign({}, offerOverrides[key] || {}, {
          best: false, featured: false, 'new': false, sale: false, promo: true
        });
      });
      write(PRODUCTS_KEY, offerOverrides);
      OFFERS_PICKER_OPEN = false;
      commit('تمت إضافة المنتجات إلى العروض', true);
      return;
    }
    if (action === 'remove-offer') {
      if (!target) { return; }
      var rmOverrides = read(PRODUCTS_KEY, {});
      rmOverrides[target] = Object.assign({}, rmOverrides[target] || {}, { promo: false });
      write(PRODUCTS_KEY, rmOverrides);
      commit('تمت إزالة المنتج من العروض', true);
      return;
    }
    if (action === 'add-new-product') {
      editingProductKey = '';
      refs.body.innerHTML = '<div class="ad-pane" data-pane="products">' + productForm(null) + '</div>';
      hydratePickers();
      var formPane = refs.body.querySelector('#adNewProductForm');
      if (formPane) { formPane.scrollIntoView({ block: 'start', behavior: 'instant' }); }
      return;
    }
    if (action === 'edit-product') { editingProductKey = target; renderActive(); return; }
    if (action === 'cancel-product-form') { editingProductKey = ''; renderActive(); return; }
    if (action === 'save-new-product') return saveNewProduct();
    if (action === 'del-product') {
      if (!target || !global.confirm('سيتم حذف هذا المنتج وصوره وعبواته من المتجر. هل أنت متأكد؟')) return;
      var allProducts = read(PRODUCTS_KEY, {}); delete allProducts[target]; write(PRODUCTS_KEY, allProducts);
      var allVariants = getVariantOverrides(); delete allVariants[target]; write(VARIANTS_KEY, allVariants);
      var allGalleries = getGalleries(); delete allGalleries[target]; write(GALLERY_KEY, allGalleries);
      var favs = read('app_favorites', []);
      if (Array.isArray(favs)) { write('app_favorites', favs.filter(function (key) { return key !== target; })); }
      editingProductKey = '';
      commit('تم حذف المنتج', true);
      return;
    }
    if (action === 'add-new-variant') {
      var body = refs.body.querySelector('#adNewVariantBody');
      if (body) {
        body.insertAdjacentHTML('beforeend', newVariantRow({
          uid: 'ad-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          size: '', packaging: '', price: 0, oldPrice: 0, image: '', available: true
        }));
        hydratePickers();
      }
      return;
    }
    if (action === 'del-new-variant') {
      var vrow = refs.body.querySelector('#adNewVariantBody tr[data-uid="' + target + '"]');
      if (vrow && vrow.parentNode) { vrow.parentNode.removeChild(vrow); }
      return;
    }
    if (action === 'add-new-gallery') {
      var host = refs.body.querySelector('#adNewGalleryList');
      if (!host) { return; }
      var emptyMsg = host.querySelector('.ad-empty'); if (emptyMsg) { emptyMsg.remove(); }
      host.insertAdjacentHTML('beforeend', newGalleryRow('', host.querySelectorAll('.ad-gallery-row').length));
      hydratePickers();
      var lastImg = host.querySelector('.ad-gallery-row:last-child input[type=text]');
      if (lastImg) { lastImg.focus(); }
      return;
    }
    if (action === 'del-new-gallery') {
      var grow = refs.body.querySelector('#adNewGalleryList .ad-gallery-row[data-index="' + Number(target) + '"]');
      if (grow && grow.parentNode) { grow.parentNode.removeChild(grow); }
      var listHost = refs.body.querySelector('#adNewGalleryList');
      Array.prototype.forEach.call(listHost.querySelectorAll('.ad-gallery-row'), function (row, i) {
        var num = row.querySelector('.ad-gallery-num'); if (num) { num.textContent = i + 1; }
        row.setAttribute('data-index', i);
        var del = row.querySelector('[data-act="del-new-gallery"]');
        if (del) { del.setAttribute('data-index', i); }
      });
      if (!listHost.querySelector('.ad-gallery-row')) {
        listHost.innerHTML = '<div class="ad-empty">لا توجد صور فرعية — أضف صورة اختيارياً.</div>';
      }
      return;
    }
    if (action === 'save-categories') return saveCategories();
    if (action === 'add-category') {
      var body = refs.body.querySelector('#adCatBody');
      body.insertAdjacentHTML('beforeend', categoryRow({ icon: 'jar' }, body.children.length));
      return;
    }
    if (action === 'del-category') {
      if (target && target.parentNode) target.parentNode.removeChild(target);
      return;
    }
    if (action === 'reset-categories') { if (!global.confirm('سيتم حذف الأقسام المخصصة نهائيًا والرجوع للأقسام الافتراضية. هل أنت متأكد؟')) return; if (global.StoreState) { global.StoreState.remove(CATS_KEY); } global.location.reload(); return; }
    if (action === 'save-variants') return saveVariants();
    if (action === 'add-variant') {
      var uid = 'ad-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      refs.body.querySelector('#adVariantBody').insertAdjacentHTML('beforeend',
        variantRow({ uid: uid, size: '', packaging: '', price: 0, oldPrice: 0, image: '', available: true }));
      return;
    }
    if (action === 'del-variant') {
      var tr = refs.body.querySelector('#adVariantBody tr[data-uid="' + target + '"]');
      if (tr) tr.remove();
      return;
    }
    if (action === 'reset-variants') {
      if (!global.confirm('سيتم حذف كل تعديلات العبوات لهذا المنتج والرجوع للعبوات الأصلية. هل أنت متأكد؟')) return;
      var all = getVariantOverrides(); delete all[packageProduct]; write(VARIANTS_KEY, all);
      global.location.reload(); return;
    }
    if (action === 'pick-image') {
      var input = (activeImageInput && activeImageInput.isConnected) ? activeImageInput : null;
      if (!input) { input = refs.body.querySelector('.ad-gallery-img'); }
      if (!input) { notify('أضف صورة أولاً ثم اختر من الملفات'); return; }
      input.value = target;
      input.dispatchEvent(new global.Event('change', { bubbles: true }));
      notify('تم إدراج الصورة — اضغط «حفظ وتطبيق»');
      return;
    }
    if (action === 'add-gallery-image') {
      var host = refs.body.querySelector('#adGalleryList');
      if (!host) return;
      var empty = host.querySelector('.ad-empty'); if (empty) empty.remove();
      host.insertAdjacentHTML('beforeend', galleryRow('', host.querySelectorAll('.ad-gallery-row').length));
      renumberGalleryRows();
      hydratePickers();
      var lastInput = host.querySelector('.ad-gallery-row:last-child input[type=text]');
      if (lastInput) lastInput.focus();
      return;
    }
    if (action === 'del-gallery-image') {
      var row = (target && target.classList && target.classList.contains('ad-gallery-row'))
        ? target : refs.body.querySelector('#adGalleryList .ad-gallery-row[data-index="' + Number(target) + '"]');
      if (row && row.parentNode) row.parentNode.removeChild(row);
      var listHost = refs.body.querySelector('#adGalleryList');
      if (listHost && !listHost.querySelector('.ad-gallery-row')) {
        listHost.innerHTML = '<div class="ad-empty">لا توجد صور فرعية — اضغط «إضافة صورة».</div>';
      } else { renumberGalleryRows(); }
      return;
    }
    if (action === 'save-gallery') {
      var select = refs.body.querySelector('#adImgProduct');
      if (!select || !select.value) { notify('اختر منتجاً أولاً'); return; }
      var values = Array.prototype.map.call(refs.body.querySelectorAll('#adGalleryList .ad-gallery-img'), function (el) {
        return el.value.trim();
      }).filter(function (v) { return !!v; });
      var galleries = getGalleries();
      galleries[select.value] = values; // keep an explicit empty list: the product really has zero sub-images
      write(GALLERY_KEY, galleries);
      commit('تم حفظ الصور الفرعية وتطبيقها على المتجر');
      return;
    }
    if (action === 'add-home-gallery-image') {
      var homeHost = refs.body.querySelector('#adHomeGalleryList');
      if (!homeHost) return;
      var homeEmpty = homeHost.querySelector('.ad-empty'); if (homeEmpty) homeEmpty.remove();
      homeHost.insertAdjacentHTML('beforeend', homeGalleryRow({ src: '', alt: '' }, homeHost.querySelectorAll('.ad-gallery-row').length));
      renumberHomeGalleryRows();
      hydratePickers();
      var homeLastInput = homeHost.querySelector('.ad-gallery-row:last-child input[type=text]');
      if (homeLastInput) homeLastInput.focus();
      return;
    }
    if (action === 'del-home-gallery-image') {
      var homeRow = (target && target.classList && target.classList.contains('ad-gallery-row'))
        ? target : refs.body.querySelector('#adHomeGalleryList .ad-gallery-row[data-index="' + Number(target) + '"]');
      if (homeRow && homeRow.parentNode) homeRow.parentNode.removeChild(homeRow);
      var homeListHost = refs.body.querySelector('#adHomeGalleryList');
      if (homeListHost && !homeListHost.querySelector('.ad-gallery-row')) {
        homeListHost.innerHTML = '<div class="ad-empty">لا توجد صور — اضغط «إضافة صورة».</div>';
      } else { renumberHomeGalleryRows(); }
      return;
    }
    if (action === 'save-home-gallery') {
      var items = Array.prototype.map.call(refs.body.querySelectorAll('#adHomeGalleryList .ad-gallery-row'), function (row) {
        var srcEl = row.querySelector('.ad-home-gallery-img');
        var altEl = row.querySelector('.ad-home-gallery-alt');
        return { src: srcEl ? srcEl.value.trim() : '', alt: altEl ? altEl.value.trim() : '' };
      }).filter(function (it) { return !!it.src; });
      var allGalleries = getGalleries();
      allGalleries[HOME_GALLERY_KEY] = items;
      write(GALLERY_KEY, allGalleries);
      commit('تم حفظ صور الرئيسية وتطبيقها على المتجر', true);
      return;
    }
    if (action === 'add-order') return addOrder();
    if (action === 'del-order') {
      if (!global.confirm('هل أنت متأكد من حذف هذا الطلب؟ لا يمكن التراجع عن الحذف.')) return;
      // Optimistic: the row disappears immediately; the storage listener
      // re-renders the pane once from the updated state in the background.
      var delRow = refs.body.querySelector('[data-act="del-order"][data-id="' + target + '"]');
      var delTr = delRow && delRow.closest ? delRow.closest('tr') : null;
      if (delTr && delTr.parentNode) { delTr.parentNode.removeChild(delTr); }
      var allOrders = read(ORDERS_KEY, []);
      if (Array.isArray(allOrders)) {
        allOrders.forEach(function (o) {
          if (String(o.id) !== target) { return; }
          try { if (global.OrderRetention) { global.OrderRetention.archive(o); } } catch (e) { /* archiving must never block the delete */ }
          if (global.StoreBackend && global.StoreBackend.enabled() && global.StoreBackend.adminArchiveOrder) {
            global.StoreBackend.adminArchiveOrder(o).catch(function () {});
          }
          cancelPlatformShipment(o);
        });
      }
      markOwnWrite(ORDERS_KEY);
      write(ORDERS_KEY, allOrders.filter(function (o) { return String(o.id) !== target; }));
      notify('تم حذف الطلب مع إبقائه في التحليلات');
      if (global.StoreBackend && global.StoreBackend.adminDeleteOrder) {
        global.StoreBackend.adminDeleteOrder(target).catch(function () {});
      }
      return;
    }
    if (action === 'push-to-platform') {
      // إعادة إرسال الطلب لمنصة الشحن (لو ما وصلش) — الشحن الفعلي بيتم من المنصة
      if (shippingBusy[target]) { return; }
      shippingBusy[target] = true;
      var pushOrders = read(ORDERS_KEY, []);
      if (!Array.isArray(pushOrders)) { pushOrders = []; }
      var pushTarget = findOrderById(pushOrders, target);
      if (!pushTarget) { delete shippingBusy[target]; notify('لم يتم العثور على الطلب'); return; }
      notify('جاري إرسال الطلب لمنصة الشحن...');
      var pushUrl = String((mylerzSettings().mylerzWebhookUrl || '').trim() || (SHIPPING_PANEL_URL + '/api/webhooks/store'));
      var pushKey = String((mylerzSettings().mylerzWebhookKey || '').trim() || DEFAULT_STORE_KEY);
      var pushPayload = {
        externalRef: pushTarget.orderRef || pushTarget.id || '',
        customerName: pushTarget.customer || '',
        phone: digits(pushTarget.phone || ''),
        address: {
          firstLine: pushTarget.firstLine || pushTarget.address || '',
          buildingNumber: pushTarget.buildingNumber || '',
          city: pushTarget.city || pushTarget.cityName || '',
          zone: pushTarget.zone || ''
        },
        cod: Number(pushTarget.subtotal !== undefined && pushTarget.subtotal !== null ? pushTarget.subtotal : pushTarget.total) || 0,
        notes: [pushTarget.note, pushTarget.locationUrl ? 'الموقع: ' + pushTarget.locationUrl : ''].filter(Boolean).join(' — '),
        items: (Array.isArray(pushTarget.items) ? pushTarget.items : []).map(function (it) {
          var suffix = (it.size ? ' — ' + it.size : '') + (it.packaging ? ' ' + it.packaging : '');
          var base = String(it.name || 'منتج').trim();
          if (suffix && base.endsWith(suffix)) { base = base.slice(0, -suffix.length).trim(); }
          var wText = String(it.size || '') + ' ' + String(it.packaging || '') + ' ' + base;
          var wKilo = wText.match(/([0-9]+(?:[.,][0-9]+)?)\s*(كجم|كيلو|kg)/i);
          var wGram = wText.match(/([0-9]+(?:[.,][0-9]+)?)\s*(جم|جرام|g\b)/i);
          var w = wKilo ? parseFloat(wKilo[1].replace(',', '.')) : (wGram ? parseFloat(wGram[1].replace(',', '.')) / 1000 : 0.5);
          return {
            name: (base + suffix).trim(),
            quantity: Number(it.qty || it.quantity) || 1,
            weight: w > 0 ? w : 0.5
          };
        })
      };
      var pushHeaders = { 'Content-Type': 'application/json' };
      if (pushKey) { pushHeaders['x-api-key'] = pushKey; }
      fetch(pushUrl, { method: 'POST', headers: pushHeaders, body: JSON.stringify(pushPayload) })
        .then(function (response) {
          return response.json().catch(function () { return {}; }).then(function (json) {
            if (!response.ok || json.success === false) {
              throw new Error(json.error || ('HTTP ' + response.status));
            }
            return json;
          });
        })
        .then(function (json) {
          var data = (json && json.data) || {};
          delete shippingBusy[target];
          var pushPatch = {
            platformShipmentId: data.id || '',
            platformShipmentAt: new Date().toISOString()
          };
          if (json && json.shippingCost !== undefined && json.shippingCost !== null) {
            pushPatch.shippingCost = json.shippingCost;
          }
          patchOrder(target, pushPatch);
          // إخطار أي تبويب مفتوح لتحديث الطلب فورًا
          try { window.dispatchEvent(new CustomEvent('order:updated', { detail: { orderRef: pushTarget.orderRef || pushTarget.id, platformShipmentId: data.id } })); } catch (e) {}
          commit('تم إرسال الطلب لمنصة الشحن ✓', true);
        })
        .catch(function (err) {
          delete shippingBusy[target];
          console.error('push to platform failed', err);
          notify('فشل إرسال الطلب للمنصة: ' + gatewayError(err));
        });
      return;
    }
    if (action === 'cancel-order') {
      var current = read(ORDERS_KEY, []);
      if (!Array.isArray(current)) { current = []; }
      var cancelledAt = new Date().toISOString();
      var changedOrder = null;
      current.forEach(function (o) {
        if (String(o.id) !== target) { return; }
        o.status = 'ملغي';
        o.statusCode = 'CANCELLED';
        o.cancelledAt = cancelledAt;
        var history = [];
        try { history = JSON.parse(o.timelineJson || '[]'); } catch (error) { history = []; }
        if (!Array.isArray(history)) { history = []; }
        history.push({ status: 'CANCELLED', at: cancelledAt, by: 'الإدارة' });
        o.timelineJson = JSON.stringify(history);
        changedOrder = o;
      });
      write(ORDERS_KEY, current);
      commit('تم إلغاء الطلب', true);
      if (changedOrder) { cancelPlatformShipment(changedOrder); }
      if (changedOrder && global.StoreBackend && global.StoreBackend.adminUpdateOrder) {
        global.StoreBackend.adminUpdateOrder(target, {
          status: changedOrder.status, statusCode: changedOrder.statusCode,
          cancelledAt: changedOrder.cancelledAt, timelineJson: changedOrder.timelineJson, skipTimeline: true
        }).catch(function () {});
      }
      return;
    }
    if (action === 'add-comment') return addComment();
    if (action === 'toggle-comment') {
      var comments = read(COMMENTS_KEY, []);
      comments.forEach(function (c) { if (String(c.id) === target) c.approved = !c.approved; });
      write(COMMENTS_KEY, comments); commit('تم تحديث التقييم', true); return;
    }
    if (action === 'del-comment') {
      if (!global.confirm('حذف هذا التقييم نهائيًا؟')) return;
      write(COMMENTS_KEY, read(COMMENTS_KEY, []).filter(function (c) { return String(c.id) !== target; }));
      commit('تم حذف التقييم', true); return;
    }
    if (action === 'open-order-chat') { openAdminChat(target); return; }
    if (action === 'close-order-chat') { closeAdminChat(); return; }
    if (action === 'del-message') {
      if (!global.confirm('حذف هذه الرسالة نهائيًا؟')) return;
      write(MESSAGES_KEY, read(MESSAGES_KEY, []).filter(function (m) {
        return String(m.key || m.id || '') !== target;
      }));
      if (global.StoreBackend && global.StoreBackend.enabled() && global.StoreBackend.adminDeleteMessage) {
        global.StoreBackend.adminDeleteMessage(target).catch(function () {});
      }
      commit('تم حذف الرسالة', true); return;
    }
    if (action === 'del-chat-message') {
      var chatMsgKey = String(target || '');
      if (chatMsgKey && !global.confirm('حذف هذه الرسالة نهائيًا؟')) return;
      if (chatMsgKey) {
        if (global.StoreBackend && global.StoreBackend.adminDeleteChat) {
          global.StoreBackend.adminDeleteChat(chatMsgKey).catch(function () { });
        }
        var chatList = read('app_admin_order_chats', []);
        if (Array.isArray(chatList)) {
          write('app_admin_order_chats', chatList.filter(function (m) { return String(m.key || m.id || '') !== chatMsgKey; }));
        }
      }
      commit('تم حذف الرسالة', true); return;
    }
    if (action === 'del-chat-conversation') {
      var convoId = String(target || '');
      if (convoId && !global.confirm('حذف محادثة العميل بالكامل نهائيًا؟')) return;
      if (convoId) {
        if (global.StoreBackend && global.StoreBackend.adminDeleteChatConversation) {
          global.StoreBackend.adminDeleteChatConversation(convoId).catch(function () { });
        }
        var convoChats = read('app_admin_order_chats', []);
        if (Array.isArray(convoChats)) {
          write('app_admin_order_chats', convoChats.filter(function (m) {
            var mRef = String(m.orderRef || m.orderKey || '');
            var mName = String(m.customerName || m.customer || m.senderName || '');
            return (mRef || mName) !== convoId;
          }));
        }
      }
      commit('تم حذف المحادثة', true); return;
    }
    if (action === 'save-settings') {
      var get = function (id) { return refs.body.querySelector('#' + id); };
      var currentSettings = mylerzSettings();
      write(SETTINGS_KEY, {
        title: get('adSetTitle').value.trim(),
        whatsapp: digits(get('adSetWhatsapp').value),
        phone: digits(get('adSetPhone').value),
        whatsappMessage: get('adSetWaMessage') ? get('adSetWaMessage').value.trim() : '',
        logo: refs.body.querySelector('.ad-set-logo').value.trim(),
        footerNote: get('adSetFooter').value.trim(),
        mylerzWebhookUrl: get('adSetMylerzUrl') ? get('adSetMylerzUrl').value.trim() : (currentSettings.mylerzWebhookUrl || DEFAULT_SETTINGS.mylerzWebhookUrl),
        mylerzWebhookKey: get('adSetMylerzKey') ? get('adSetMylerzKey').value.trim() : (currentSettings.mylerzWebhookKey || ''),
        mylerzAdminToken: currentSettings.mylerzAdminToken || ''
      });
      commit('تم حفظ الإعدادات وتطبيقها'); return;
    }
    if (action === 'test-shipping-platform') {
      var statusEl = refs.body.querySelector('#adShippingStatus');
      var testUrl = String((mylerzSettings().mylerzWebhookUrl || '').trim() || (SHIPPING_PANEL_URL + '/api/webhooks/store'));
      try {
        var origin = new global.URL(testUrl).origin;
      } catch (error) {
        origin = SHIPPING_PANEL_URL;
      }
      if (statusEl) { statusEl.textContent = 'جاري الاختبار...'; }
      fetch(origin + '/api/health').then(function (response) {
        return response.json().then(function (json) {
          // Status comes from MEASURED carrier calls + sync freshness on the
          // platform, never from mere env-var presence.
          var st = json && json.shippingStatus;
          var lastOk = json && json.carrierHealth && json.carrierHealth.lastOkAt
            ? new Date(json.carrierHealth.lastOkAt).toLocaleString('ar-EG') : '';
          var text, ok;
          if (st === 'connected') { text = '✅ منصة Mylerz متصلة وتعمل' + (lastOk ? ' — آخر اتصال ناجح: ' + lastOk : ''); ok = true; }
          else if (st === 'sync_stale') { text = '⚠️ المنصة تعمل لكن مزامنة الحالات متأخرة'; ok = false; }
          else if (st === 'error') { text = '❌ يوجد خطأ في اتصال Mylerz' + (json.carrierHealth && json.carrierHealth.lastError ? ' — ' + json.carrierHealth.lastError : ''); ok = false; }
          else if (st === 'untested') { text = '⚠️ منصة Mylerz مهيأة ولم يُختبر اتصالها بعد'; ok = false; }
          else if (json && json.carrierConfigured) { text = '✅ منصة Mylerz متصلة'; ok = true; }
          else { text = '⚠️ المنصة شغالة بس إعدادات الشحن ناقصة'; ok = false; }
          if (statusEl) { statusEl.textContent = text; }
          notify(ok ? 'منصة Mylerz متصلة ✓' : 'حالة منصة الشحن: تحتاج مراجعة');
        });
      }).catch(function () {
        if (statusEl) { statusEl.textContent = '❌ مفيش اتصال بالمنصة — راجع الرابط'; }
        notify('تعذر الاتصال بمنصة الشحن');
      });
      return;
    }
    if (action === 'reset-settings') { if (!global.confirm('سيتم استبدال كل الإعدادات الحالية بالإعدادات الافتراضية. هل أنت متأكد؟')) return; write(SETTINGS_KEY, DEFAULT_SETTINGS); commit('تمت استعادة الإعدادات الافتراضية', true); return; }
    if (action === 'download-backup') {
      // Build the export at click time so the uploaded images are always
      // included, even if the async preview has not finished yet.
      var data = allData();
      allUploads().then(function (items) {
        data[UPLOADS_KEY] = items;
        var text = JSON.stringify(data, null, 2);
        var box = refs.body.querySelector('#adBackupText');
        if (box) { box.value = text; }
        var blob = new global.Blob([text], { type: 'application/json' });
        var url = global.URL.createObjectURL(blob);
        var a = doc.createElement('a');
        a.href = url;
        a.download = 'hashemi-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
        global.URL.revokeObjectURL(url);
        notify('تم تنزيل نسخة كاملة بالصور المرفوعة');
      });
      return;
    }
    if (action === 'load-backup-file') {
      var input = refs.body.querySelector('#adBackupFile');
      if (!input) { return; }
      input.onchange = function () {
        var file = input.files && input.files[0];
        if (!file) { return; }
        var reader = new global.FileReader();
        reader.onload = function () {
          var text = String(reader.result || '');
          var box = refs.body.querySelector('#adBackupText');
          if (box) { box.value = text; }
          restoreBackup(text);
        };
        reader.readAsText(file);
        input.value = '';
      };
      input.click();
      return;
    }
    if (action === 'import-backup') {
      restoreBackup(refs.body.querySelector('#adBackupText').value);
      return;
    }
    if (action === 'wipe-admin') {
      if (!global.confirm('سيتم مسح كل بيانات لوحة الإدارة. هل أنت متأكد؟')) return;
      [SETTINGS_KEY, PRODUCTS_KEY, CATS_KEY, VARIANTS_KEY, GALLERY_KEY, ORDERS_KEY, COMMENTS_KEY, 'app_admin_order_archive', 'app_admin_newsletter', 'app_checkout_draft'].forEach(function (key) {
        if (global.StoreState) { global.StoreState.remove(key); }
      });
      wipeUploads();
      if (global.StoreBackend && global.StoreBackend.enabled() && global.StoreBackend.wipeAdmin) {
        global.StoreBackend.wipeAdmin().then(function () { global.location.reload(); },
          function () { global.location.reload(); });
        return;
      }
      global.location.reload();
    }
  }

  /* ---------- UI ---------- */
  function build() {
    // Remove lazy-loader placeholder FAB if present.
    Array.prototype.forEach.call(doc.querySelectorAll('.ad-fab'), function (el) { if (el && el.parentNode) el.parentNode.removeChild(el); });
    refs.fab = doc.createElement('button');
    refs.fab.type = 'button';
    refs.fab.className = 'ad-fab';
    refs.fab.title = 'لوحة إدارة المتجر';
    refs.fab.setAttribute('aria-label', 'فتح لوحة إدارة المتجر');
    // Inline SVG so the launcher icon is always visible, even if webfonts
    // are blocked (for example when opening the ZIP directly from disk).
    refs.fab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5 4.5 5.3v5.9c0 4.8 3.1 8.9 7.5 10.3 4.4-1.4 7.5-5.5 7.5-10.3V5.3L12 2.5Z"/></svg>';

    refs.backdrop = doc.createElement('div');
    refs.backdrop.className = 'ad-backdrop';
    refs.backdrop.hidden = true;
    refs.backdrop.innerHTML =
      '<div class="ad-login" role="dialog" aria-modal="true" aria-label="تسجيل دخول الإدارة">' +
      '<button class="ad-login-close" type="button" id="adLoginClose" aria-label="إغلاق والعودة للصفحة الرئيسية" title="إغلاق والعودة للصفحة الرئيسية"><i class="fa-solid fa-xmark"></i></button>' +
      '<div class="ad-login-badge"><i class="fa-solid fa-lock"></i></div>' +
      '<h2>دخول الإدارة</h2><p>هذه المنطقة مخصصة لإدارة المتجر. أدخل كلمة المرور للمتابعة.</p>' +
      '<form id="adLoginForm"><label class="ad-label" for="adPassword">كلمة المرور</label>' +
      '<input class="ad-input" id="adPassword" type="password" autocomplete="current-password" required>' +
      '<div class="ad-error" id="adError" role="alert"></div>' +
      '<button class="ad-btn wide" type="submit"><i class="fa-solid fa-right-to-bracket"></i> دخول</button></form></div>';

    refs.panel = doc.createElement('section');
    refs.panel.className = 'ad-panel';
    refs.panel.hidden = true;
    refs.panel.setAttribute('aria-label', 'لوحة إدارة متجر الهاشمي');
    var tabHtml = TABS.map(function (t, i) {
      return '<button type="button" class="ad-tab' + (i === 0 ? ' is-active' : '') + '" data-tab="' + t.id +
        '" role="tab" aria-selected="' + (i === 0 ? 'true' : 'false') + '"><i class="fa-solid fa-' + t.icon + '"></i> ' + t.label + '</button>';
    }).join('');
    refs.panel.innerHTML =
      '<header class="ad-head"><div class="ad-head-icon"><i class="fa-solid fa-gauge-high"></i></div>' +
      '<div class="ad-head-text"><strong>لوحة إدارة الهاشمي</strong><span>الأقسام · المنتجات · العبوات · الصور · الطلبات</span></div>' +
      '<button class="ad-btn" type="button" data-act="logout">خروج</button>' +
      '<button class="ad-btn" type="button" data-act="close-panel" aria-label="إغلاق"><i class="fa-solid fa-xmark"></i></button></header>' +
      '<nav class="ad-tabs" role="tablist" aria-label="أقسام اللوحة">' + tabHtml + '</nav><div class="ad-body"></div>';

    doc.body.appendChild(refs.fab);
    doc.body.appendChild(refs.backdrop);
    doc.body.appendChild(refs.panel);
    refs.body = refs.panel.querySelector('.ad-body');
    refs.tabs = refs.panel.querySelector('.ad-tabs');
    refs.form = refs.backdrop.querySelector('#adLoginForm');
    var loginCloseBtn = refs.backdrop.querySelector('#adLoginClose');
    if (loginCloseBtn) {
      loginCloseBtn.addEventListener('click', function () {
        global.location.href = 'index.html';
      });
    }
    refs.error = refs.backdrop.querySelector('#adError');
    refs.password = refs.backdrop.querySelector('#adPassword');

    refs.chat = doc.createElement('div');
    refs.chat.className = 'ad-chat-modal';
    refs.chat.hidden = true;
    refs.chat.innerHTML =
      '<div class="ad-chat-box" role="dialog" aria-modal="true" aria-label="محادثة الطلب">' +
      '<header class="ad-chat-head"><strong id="adChatTitle">محادثة الطلب</strong>' +
      '<button class="ad-btn" type="button" data-act="close-order-chat" aria-label="إغلاق المحادثة"><i class="fa-solid fa-xmark"></i></button></header>' +
      '<div class="ad-chat-list" id="adChatList"></div>' +
      '<form class="ad-chat-form" id="adChatForm"><input class="ad-input" id="adChatInput" type="text" autocomplete="off" aria-label="اكتب ردك على العميل" placeholder="اكتب ردك على العميل…">' +
      '<button class="ad-btn" type="submit"><i class="fa-solid fa-paper-plane"></i> إرسال</button></form></div>';
    doc.body.appendChild(refs.chat);
    refs.chat.addEventListener('click', function (event) {
      if (event.target === refs.chat) { closeAdminChat(); return; }
      var btn = event.target.closest && event.target.closest('[data-act="close-order-chat"]');
      if (btn) { closeAdminChat(); return; }
      var del = event.target.closest && event.target.closest('[data-act="del-chat-message"]');
      if (del) { deleteChatMessage(del); return; }
    });
    refs.chat.querySelector('#adChatForm').addEventListener('submit', function (event) {
      event.preventDefault(); sendAdminChat();
    });

    refs.fab.addEventListener('click', function () {
      if (isAuthed()) openPanel();
      else { lockScroll(); refs.backdrop.hidden = false; refs.password.value = ''; refs.error.textContent = ''; refs.password.focus(); }
    });

    refs.form.addEventListener('submit', function (event) {
      event.preventDefault();
      function accept() {
        try { global.sessionStorage.setItem(AUTH_KEY, '1'); } catch (error) { /* private mode */ }
        refs.error.textContent = ''; openPanel(); notify('أهلاً بك في لوحة الإدارة');
      }
      function reject() {
        refs.error.textContent = 'كلمة المرور غير صحيحة، حاول مرة أخرى.';
        refs.error.classList.remove('shake'); void refs.error.offsetWidth; refs.error.classList.add('shake');
        refs.password.select();
      }
      if (global.StoreBackend && typeof global.StoreBackend.login === 'function') {
        Promise.resolve(global.StoreBackend.login(refs.password.value))
          .then(function (result) { if (result && result.success !== false) { accept(); } else { reject(); } })
          .catch(reject);
        return;
      }
      reject();
    });

    refs.backdrop.addEventListener('click', function (event) {
      if (event.target === refs.backdrop) { refs.backdrop.hidden = true; unlockScroll(); }
    });

    refs.tabs.addEventListener('click', function (event) {
      var btn = event.target.closest('.ad-tab');
      if (btn) switchTab(btn.getAttribute('data-tab'));
    });

    refs.panel.addEventListener('click', function (event) {
      var picker = event.target.closest && event.target.closest('.ad-imgpick');
      if (picker) { activeImageInput = picker.querySelector('input[type=text]'); }
      var btn = event.target.closest('[data-act]');
      if (!btn) return;
      var action = btn.getAttribute('data-act');
      if (action === 'close-panel') { closePanel(); return; }
      if (action === 'logout') {
        try { global.sessionStorage.removeItem(AUTH_KEY); } catch (error) { /* ignore */ }
        try { global.sessionStorage.removeItem('app_admin_panel_open'); } catch (error) { /* ignore */ }
        if (global.StoreBackend && global.StoreBackend.logout) { global.StoreBackend.logout(); }
        refs.panel.hidden = true; unlockScroll();
        global.location.href = sitePath('index.html');
        return;
      }
      var arg = (action === 'del-category')
        ? btn.closest('tr')
        : (action === 'del-gallery-image')
          ? btn.closest('.ad-gallery-row')
        : (btn.getAttribute('data-uid') || btn.getAttribute('data-id') || btn.getAttribute('data-key') || btn.getAttribute('data-period') || btn.getAttribute('data-count') || btn.getAttribute('data-path') || btn.getAttribute('data-index'));
      handleAction(action, arg);
    });

    refs.panel.addEventListener('change', function (event) {
      var el = event.target;
      if (el.classList && el.classList.contains('ad-pick')) {
        var input = el.parentNode.querySelector('input[type=text]');
        if (input) {
          input.value = el.value;
          input.dispatchEvent(new global.Event('change', { bubbles: true }));
        }
        return;
      }
      if (el.classList && el.classList.contains('ad-file')) {
        acceptDroppedFile(el.files && el.files[0], el.closest('.ad-imgpick'));
        return;
      }
      if (el.type === 'text' && el.closest && el.closest('.ad-imgpick')) {
        var wrap = el.closest('.ad-imgpick');
        var preview = wrap.querySelector('.ad-drop-preview');
        var value = el.value.trim();
        if (!preview) { return; }
        if (!value) { preview.hidden = true; preview.removeAttribute('src'); return; }
        resolveImage(value, function (url) {
          if (url) { preview.src = url; preview.hidden = false; }
          else { preview.hidden = true; }
        });
        return;
      }
      if (el.id === 'adPackageProduct') { packageProduct = el.value; renderPackages(); return; }
      // Re-render through renderActive() so uploaded images are re-added to the
      // files gallery after the category/product list is rebuilt.
      if (el.id === 'adImgCategory') { imageCategory = el.value; imageProduct = ''; renderActive(); return; }
      if (el.id === 'adImgProduct') { imageProduct = el.value; renderActive(); return; }
      if (el.classList && el.classList.contains('ad-o-status')) {
        var id = el.getAttribute('data-id');
        var orders = read(ORDERS_KEY, []);
        if (!Array.isArray(orders)) { orders = []; }
        var changedStatus = null;
        var statusAt = new Date().toISOString();
        orders.forEach(function (o) {
          if (String(o.id) !== id) { return; }
          o.status = el.value; o.statusCode = statusCode(el.value);
          if (el.value === 'ملغي') { o.cancelledAt = statusAt; }
          var history = [];
          try { history = JSON.parse(o.timelineJson || '[]'); } catch (error) { history = []; }
          if (!Array.isArray(history)) { history = []; }
          history.push({ status: statusCode(el.value), at: statusAt, by: 'الإدارة' });
          o.timelineJson = JSON.stringify(history.slice(-50));
          changedStatus = o;
        });
        write(ORDERS_KEY, orders); notify('تم تحديث حالة الطلب');
        if (changedStatus && el.value === 'ملغي') { cancelPlatformShipment(changedStatus); }
        if (global.StoreBackend && global.StoreBackend.adminUpdateOrder) {
          var patch = { status: el.value, statusCode: statusCode(el.value), skipTimeline: true };
          if (changedStatus) {
            patch.timelineJson = changedStatus.timelineJson;
            if (changedStatus.cancelledAt) { patch.cancelledAt = changedStatus.cancelledAt; }
          }
          global.StoreBackend.adminUpdateOrder(id, patch).catch(function () {});
        }
      }
    });

    refs.panel.addEventListener('input', function (event) {
      var el = event.target;
      if (!el.classList) { return; }
      if (el.id === 'adNewDescription') {
        var preview = refs.panel.querySelector('#adDescriptionPreview');
        if (preview && global.ProductDescription) { global.ProductDescription.renderInto(preview, el.value); }
        return;
      }
      if (el.classList.contains('ad-spec-label-inline')) {
        var key = el.getAttribute('data-spec-label-key');
        var keyInput = refs.panel.querySelector('#adSpecDefinitionBody .ad-spec-key[value="' + key + '"]');
        var row = keyInput && keyInput.closest('tr');
        var rowLabel = row && row.querySelector('.ad-spec-label');
        if (rowLabel) { rowLabel.value = el.value; }
      } else if (el.classList.contains('ad-spec-label')) {
        var parentRow = el.closest('tr');
        var rowKey = parentRow && parentRow.querySelector('.ad-spec-key');
        var inline = rowKey && refs.panel.querySelector('.ad-spec-label-inline[data-spec-label-key="' + rowKey.value + '"]');
        if (inline) { inline.value = el.value; }
      }
    });

    refs.panel.addEventListener('focusin', function (event) {
      if (event.target.matches && event.target.matches('.ad-imgpick input[type=text]')) {
        activeImageInput = event.target;
      }
    });

    // Drag & drop: highlight the hovered picker, then store its image.
    refs.panel.addEventListener('dragover', function (event) {
      if (!event.dataTransfer) { return; }
      event.preventDefault();
      var zone = event.target.closest && event.target.closest('[data-dropzone]');
      Array.prototype.forEach.call(refs.panel.querySelectorAll('[data-dropzone].is-drag'), function (el) {
        if (el !== zone) { el.classList.remove('is-drag'); }
      });
      if (zone) { zone.classList.add('is-drag'); }
    });

    refs.panel.addEventListener('dragleave', function (event) {
      var zone = event.target.closest && event.target.closest('[data-dropzone]');
      if (zone && (!event.relatedTarget || !zone.contains(event.relatedTarget))) {
        zone.classList.remove('is-drag');
      }
    });

    refs.panel.addEventListener('drop', function (event) {
      if (!event.dataTransfer) { return; }
      event.preventDefault();
      var zone = event.target.closest && event.target.closest('[data-dropzone]');
      if (zone) { zone.classList.remove('is-drag'); }
      var file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (zone && file) { acceptDroppedFile(file, zone); }
    });

    doc.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (!refs.chat.hidden) { closeAdminChat(); return; }
      if (!refs.backdrop.hidden) { refs.backdrop.hidden = true; unlockScroll(); }
      else if (!refs.panel.hidden) { closePanel(); }
    });
  }

  function init() {
    build();
    // Keep admin inside panel after refresh.
    try {
      if (isAuthed() && global.sessionStorage.getItem('app_admin_panel_open') === '1') { openPanel(); }
    } catch (e) {}
    // Paint the last saved snapshot immediately when we have one, so prices,
    // images and admin products never wait for the network. The fresh Firebase
    // snapshot re-applies a moment later and corrects anything that changed.
    if (global.STORE_HAS_CACHE) {
      applySite();
      doc.documentElement.classList.remove('admin-pending');
    }
    // Wait for the first Firebase snapshot (or for 'no backend' to be
    // confirmed) before painting anything admin-controlled, then reveal the
    // page. This is what replaced the old DOMContentLoaded-based reveal that
    // raced the network and could leave stale prices/images on screen.
    (global.STORE_READY || Promise.resolve()).then(function () {
      applySite();
      doc.documentElement.classList.remove('admin-pending');
    });
    watchChats();

    // Another tab edited the store? Show it here immediately, no refresh.
    global.addEventListener('storage', function (event) {
      if (!event.key || event.key.indexOf('app_admin_') !== 0) { return; }
      // Orders/receipts changes don't repaint storefront products; skipping
      // the full applySite rebuild keeps deletes feeling instant.
      if (event.key !== 'app_admin_orders' && event.key !== 'app_admin_receipts') { applySite(); }
      // Our own optimistic delete already removed the row; don't rebuild
      // the whole pane again for the write we just made.
      var ownFresh = event.key === ownWriteGuard.key && (Date.now() - ownWriteGuard.at) < 2500;
      if (!ownFresh && !refs.panel.hidden && ['overview', 'orders', 'comments', 'messages', 'analytics', 'receipts', 'visitors'].indexOf(activeTab) !== -1) {
        renderActive();
      }
    });
    global.addEventListener('comments:changed', function () {
      if (!refs.panel.hidden && activeTab === 'comments') { renderActive(); }
    });
    // Firebase snapshot applied (orders/receipts/state) — refresh visible admin tab.
    document.addEventListener('admin:applied', function () {
      applySite();
      scheduleAdminRender(80);
    });
    // Order updated from checkout (platformShipmentId received) — refresh orders tab.
    window.addEventListener('order:updated', function (e) {
      if (e && e.detail && e.detail.orderRef) {
        scheduleAdminRender(50);
      }
    });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})(window, document);
