/*
 * Local runtime for the storefront (front-end only).
 *
 * Prices/currency work fully offline.
 * DataSystem / ServerFunction / MessagesSystem / RealtimeSystem are PLACEHOLDERS:
 * they have no server behind them yet. When you build your own back end
 * (admin panel + API), implement these four objects against it and the
 * store pages (checkout, orders, comments, live product updates) will use it.
 */
(function (global) {
  'use strict';

  /* ---------- Currency (offline, working) ---------- */
  var cfg = global.APP_CURRENCIES || { currencies: {} };
  function baseCode() {
    var codes = Object.keys(cfg.currencies || {});
    for (var i = 0; i < codes.length; i++) { if (cfg.currencies[codes[i]].isDefault) { return codes[i]; } }
    return codes[0] || 'EGP';
  }
  var CurrencySystem = {
    isEnabled: function () { return false; },
    baseCode: baseCode,
    getSelected: baseCode,
    byCode: function (code) { return (cfg.currencies || {})[code] || null; },
    rate: function (code) { var c = CurrencySystem.byCode(code || baseCode()); return c ? (Number(c.rate) || 1) : 1; },
    convert: function (n, code) { return Number(n) * CurrencySystem.rate(code); },
    format: function (n, code) {
      var c = CurrencySystem.byCode(code || baseCode()) || {};
      var price = CurrencySystem.convert(n, code).toFixed(2);
      var out = c.symbolFirst ? (c.symbol || '') + price : price + ' ' + (c.symbol || '');
      // Keep display consistent across the store: integer prices render without a trailing ".00".
      return String(out).replace(/\.00\b/, '');
    },
    refreshPrices: function (root) {
      var nodes = (root || document).querySelectorAll('[data-mc-price]');
      Array.prototype.forEach.call(nodes, function (el) {
        var v = parseFloat(el.getAttribute('data-mc-price'));
        if (!isNaN(v)) { el.textContent = CurrencySystem.format(v); }
      });
    },
    change: function (code, cb) { CurrencySystem.refreshPrices(); if (typeof cb === 'function') { cb(code || baseCode()); } },
    onChange: function (cb) {
      global.addEventListener('currencychange', function (e) { cb(e && e.detail ? e.detail.code : null); });
    },
    init: function (root) { CurrencySystem.refreshPrices(root || document); return baseCode(); }
  };
  global.CurrencySystem = CurrencySystem;
  document.addEventListener('DOMContentLoaded', function () { CurrencySystem.init(document); });

  /* ---------- Firebase bridge ----------
   * firebase-backend.js loads before this file and provides the same API
   * over Realtime Database. All pages use it as the only source.
   */
  var OFFLINE_MSG = 'الخدمة غير متاحة حاليًا، حاول لاحقًا.';
  var backend = global.StoreBackend || null;
  var hasBackend = function () { return !!(backend && backend.enabled && backend.enabled()); };
  function offlineResult() { return Promise.resolve({ success: false, message: OFFLINE_MSG, keys: [] }); }

  global.DataSystem = {
    list: function (collection, params) {
      if (hasBackend()) { return backend.dataList(collection, params); }
      return offlineResult();
    },
    get: function (collection, key) {
      if (hasBackend()) { return backend.dataGet(collection, key); }
      return Promise.resolve({ exists: false });
    },
    set: function (collection, key, value) {
      if (hasBackend()) { return backend.dataSet(collection, key, value); }
      return offlineResult();
    },
    remove: function () { return offlineResult(); },
    generateKey: function (prefix) {
      return (prefix || 'k') + '-' + Math.random().toString(16).slice(2, 12) + Date.now().toString(16);
    }
  };

  global.ServerFunction = {
    call: function (name, payload) {
      if (hasBackend()) { return backend.serverCall(name, payload); }
      return Promise.reject(new Error(OFFLINE_MSG));
    }
  };

  global.MessagesSystem = {
    submit: function (fields, form) {
      if (hasBackend()) { return backend.messagesSubmit(fields, form); }
      return Promise.resolve({ success: false });
    }
  };

  global.RealtimeSystem = {
    connect: function () {
      if (hasBackend()) { return backend.realtimeConnect(); }
      return Promise.resolve(function () {});
    },
    publish: function () {
      if (hasBackend()) { return backend.publish(); }
      return Promise.resolve();
    },
    subscribe: function (fn) {
      if (hasBackend()) { return backend.realtimeSubscribe(fn); }
      return function () {};
    }
  };

  /* ---------- Comments (working, local) ---------- */
  // Customer reviews are saved in the same key the admin panel reads, so a
  // submitted comment shows immediately on the product page, the homepage
  // reviews section and the admin "التقييمات" tab without a back end.
  var COMMENTS_KEY = 'app_admin_comments';
  function readComments() {
    var value = global.StoreState ? global.StoreState.get(COMMENTS_KEY, []) : [];
    return Array.isArray(value) ? value : [];
  }
  function writeComments(list) {
    if (global.StoreState) { global.StoreState.set(COMMENTS_KEY, list.slice(0, 200)); }
    try { global.dispatchEvent(new CustomEvent('comments:changed')); } catch (error) { /* older browsers */ }
  }
  global.StoreComments = {
    key: COMMENTS_KEY,
    list: function () { return readComments(); },
    add: function (data) {
      var item = Object.assign({
        id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        date: new Date().toLocaleString('ar-EG'),
        approved: true
      }, data || {});
      var list = readComments();
      list.unshift(item);
      writeComments(list);
      if (hasBackend()) { backend.addComment(item).catch(function () {}); }
      return item;
    },
    update: function (id, patch) {
      var list = readComments();
      var found = false;
      list.forEach(function (c) {
        if (String(c.id) === String(id)) { Object.assign(c, patch || {}); found = true; }
      });
      if (found) {
        writeComments(list);
        if (hasBackend() && patch && (patch.reported !== undefined || patch.reportCount !== undefined)) {
          backend.reportComment(id, patch).catch(function () {});
        }
      }
      return found;
    },
    remove: function (id) {
      var list = readComments().filter(function (c) { return String(c.id) !== String(id); });
      writeComments(list);
      if (hasBackend()) { backend.updateComment(id, { deleted: true }).catch(function () {}); }
    }
  };

  /* ---------- Order retention + statistics archive (Cairo time) ----------
   * Live orders are removed 24 hours after they were placed so the admin
   * orders list stays light. A small anonymous copy is kept first, so the
   * analytics tab still counts every order after the live row is gone.
   */
  var ORDERS_KEY = 'app_admin_orders';
  var MY_ORDERS_KEY = 'app_my_orders';
  var ARCHIVE_KEY = 'app_admin_order_archive';
  var RETENTION_MS = 24 * 60 * 60 * 1000;

  function readJSON(key, fallback) {
    return global.StoreState ? global.StoreState.get(key, fallback) : fallback;
  }
  function writeJSON(key, value) {
    if (global.StoreState) { global.StoreState.set(key, value); }
  }
  function cairoStamp(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) { return null; }
    try {
      var parts = {};
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      }).formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
      return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
        Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
    } catch (error) { return d.getTime(); }
  }
  function orderIdentity(order) { return String(order.orderRef || order.id || ''); }

  function archiveOrder(order) {
    var list = readJSON(ARCHIVE_KEY, []);
    if (!Array.isArray(list)) { list = []; }
    var id = orderIdentity(order);
    if (!id || list.some(function (row) { return orderIdentity(row) === id; })) { return false; }
    list.push({
      id: order.id || id,
      orderRef: id,
      createdAt: order.createdAt || '',
      date: order.date || '',
      total: Number(order.total) || 0,
      status: order.status || '',
      statusCode: order.statusCode || '',
      channel: order.channel || ''
    });
    writeJSON(ARCHIVE_KEY, list.slice(-2000));
    return true;
  }

  function cleanupOrders() {
    // Firebase backend archives and deletes old orders every 10 minutes.
    if (global.StoreBackend && global.StoreBackend.enabled()) { return 0; }
    var orders = readJSON(ORDERS_KEY, []);
    if (!Array.isArray(orders)) { return 0; }
    var now = cairoStamp(new Date());
    var keep = [];
    var expired = [];
    orders.forEach(function (order) {
      var created = cairoStamp(order.createdAt || order.date);
      if (now != null && created != null && now - created > RETENTION_MS) { expired.push(order); }
      else { keep.push(order); }
    });
    if (!expired.length) { return 0; }
    expired.forEach(archiveOrder);
    writeJSON(ORDERS_KEY, keep);
    var liveRefs = keep.map(orderIdentity);
    var mine = readJSON(MY_ORDERS_KEY, []);
    if (Array.isArray(mine)) {
      var keptRefs = mine.filter(function (ref) { return liveRefs.indexOf(String(ref)) !== -1; });
      if (keptRefs.length !== mine.length) { writeJSON(MY_ORDERS_KEY, keptRefs); }
    }
    try { global.dispatchEvent(new CustomEvent('orders:cleaned')); } catch (error) { /* old browsers */ }
    return expired.length;
  }

  global.OrderRetention = {
    key: ARCHIVE_KEY,
    archive: archiveOrder,
    cleanup: cleanupOrders,
    cairoStamp: cairoStamp
  };
  cleanupOrders();
  global.setInterval(cleanupOrders, 60 * 1000);
})(window);
