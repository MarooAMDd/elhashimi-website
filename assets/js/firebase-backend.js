/*
 * Firebase bridge for the Hashemi store — backend-first data layer.
 *
 * Realtime Database (the databaseURL from firebase-config.js) is the ONLY
 * source of store data. This file keeps the same public API as the old PHP
 * bridge (window.StoreState / window.StoreBackend), so all existing pages keep
 * working while reads and writes now go to Firebase.
 *
 * Data lives in these Realtime Database paths:
 *   store_state   { key, value }   — settings, products, comments, cart, ...
 *   orders        { id, orderRef, phoneDigits, createdAtMs, data }
 *   order_archive — same shape, orders older than 24 hours
 *   messages      { key, value, createdAt }
 *   order_messages { key, orderRef, senderType, body, createdAt } — order chats
 *   service/cleanup { lastMs }     — 24-hour retention marker
 * Uploaded photos are kept as compressed data URLs inside the product/settings
 * records in store_state, so no Firebase Storage (or billing account) is needed.
 *
 * Only session identity is kept in sessionStorage (admin token, phone, order
 * refs and buyer-guide flags). No store data is written to browser storage.
 */
(function (global, doc) {
  'use strict';

  var CONFIG = global.FIREBASE_CONFIG || {};
  var USE_TEST_DRIVER = !!global.FIREBASE_USE_TEST_DRIVER;
  var TOKEN_KEY = 'app_backend_token';
  var SESSION_ID_KEY = 'app_session_id';
  var CID_COOKIE = 'hashemi_cid';
  var PUSH_KEYS = [
    'app_admin_settings', 'app_admin_products', 'app_admin_categories',
    'app_admin_variants', 'app_admin_galleries', 'app_admin_comments',
    'app_admin_product_fields'
  ];
  var SESSION_KEYS = [
    TOKEN_KEY, 'app_admin_auth', SESSION_ID_KEY,
    'app_customer_phone', 'app_my_orders', 'app_checkout_draft',
    'app_guide_product', 'app_guide_cart', 'app_guide_checkout'
  ];

  var cache = {};
  var knownStateKeys = [];
  // A key that vanished from one snapshot is not deleted immediately: the
  // deletion is confirmed after a short delay, so a transient null/partial
  // snapshot can never wipe the catalog. Real deletions persist and still apply.
  var pendingDeletes = {};
  var seenRemote = {};
  var latestApplied = {};
  var DELETE_CONFIRM_MS = 20000;
  var fullState = {};
  var fullComments = [];
  var fullOrders = [];
  var fullArchive = [];
  var fullMessages = [];
  var fullChats = [];
  var applying = false;
  var booted = false;
  global.STORE_BOOTED = false;
  var subscribers = [];
  var version = 0;
  var db = null;
  var driver = null;
  var lastSnap = null;
  var readyResolvers = [];
  var pendingWrites = [];

  /* ---------------- instant local snapshot ----------------
   * The first Firebase snapshot needs a network round-trip (often 1-3s).
   * Keeping the last admin-managed state in localStorage lets every page paint
   * products, prices, flags and settings immediately, then update silently when
   * the fresh snapshot arrives. Only public store data is cached here: no
   * orders, chats or customer records.
   */
  // v3: the v2 lite fallback stripped base64 photos out of the cached
  // products, leaving cards painted with empty images on the next visit.
  var CACHE_KEY = 'hashemi_store_cache_v3';
  var CACHE_KEYS = [
    'app_admin_settings', 'app_admin_products', 'app_admin_categories',
    'app_admin_variants', 'app_admin_galleries', 'app_admin_comments',
    'app_admin_product_fields', 'app_cart'
  ];
  // A save is written to localStorage before Firebase confirms it. If the next
  // page loads during that round-trip, the older server snapshot must not
  // delete the fresh save. Keep locally written values for this short window
  // (or until the server echoes them back).
  var WRITE_GRACE_MS = 12000;
  var localWriteAt = {};

  function cacheableKey(key) { return CACHE_KEYS.indexOf(String(key)) !== -1; }
  function recentLocalWrite(key) {
    var at = localWriteAt[key];
    return !!at && (Date.now() - at) < WRITE_GRACE_MS;
  }

  function readStateCache() {
    var saved = null;
    try { saved = JSON.parse(global.localStorage.getItem(CACHE_KEY) || 'null'); }
    catch (error) { return false; }
    if (!saved || !saved.state || typeof saved.state !== 'object') { return false; }
    var keys = [];
    Object.keys(saved.state).forEach(function (key) {
      if (!cacheableKey(key) || typeof saved.state[key] !== 'string') { return; }
      cache[key] = saved.state[key];
      keys.push(key);
    });
    if (saved.writes && typeof saved.writes === 'object') {
      Object.keys(saved.writes).forEach(function (key) {
        var at = Number(saved.writes[key]) || 0;
        if (cacheableKey(key) && at && (Date.now() - at) < WRITE_GRACE_MS) { localWriteAt[key] = at; }
      });
    }
    // Treat cached keys as previously known so a product deleted on the server
    // is removed from the cache on the first fresh snapshot.
    if (keys.length) { knownStateKeys = keys; }
    return keys.length > 0;
  }

  function writeStateCache() {
    var payload = {};
    Object.keys(cache).forEach(function (key) {
      if (cacheableKey(key) && typeof cache[key] === 'string') { payload[key] = cache[key]; }
    });
    if (!Object.keys(payload).length) { return; }
    var writes = {};
    Object.keys(localWriteAt).forEach(function (key) {
      if (cacheableKey(key) && recentLocalWrite(key)) { writes[key] = localWriteAt[key]; }
    });
    try {
      global.localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), state: payload, writes: writes }));
      return;
    } catch (error) { /* quota exceeded: retry without the large product records */ }
    // Never strip photos out of cached products: the stripped copy paints
    // blank product images on the next visit. Dropping the key entirely is
    // safe because the live snapshot repaints it within a second or two.
    var lite = {};
    Object.keys(payload).forEach(function (key) {
      if (key === 'app_admin_products') { return; }
      lite[key] = payload[key].replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '');
    });
    try {
      global.localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), state: lite, writes: writes }));
    } catch (error) { /* localStorage unavailable: live data still works */ }
  }

  try { global.localStorage.removeItem('hashemi_store_cache_v2'); } catch (error) { /* ignore */ }
  var hasStateCache = readStateCache();
  global.STORE_HAS_CACHE = hasStateCache;

  function isSessionKey(key) { return SESSION_KEYS.indexOf(String(key)) !== -1; }

  // Anonymous customer id: a small first-party cookie so the cart survives a
  // tab or browser restart. It contains no personal or store data.
  function sessionId() {
    var id = '';
    var match = doc.cookie.match(/(?:^|\s|;)hashemi_cid=([a-z0-9]{8,40})/);
    if (match) { id = match[1]; }
    if (!id) {
      try { id = global.sessionStorage.getItem(SESSION_ID_KEY) || ''; } catch (error) { /* ignore */ }
    }
    if (!/^[a-z0-9]{8,40}$/.test(id)) {
      id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
    try { global.sessionStorage.setItem(SESSION_ID_KEY, id); } catch (error) { /* ignore */ }
    if (!match) {
      var secure = /^https:/i.test(global.location.protocol) ? '; Secure' : '';
      doc.cookie = CID_COOKIE + '=' + id + '; Max-Age=31536000; Path=/; SameSite=Lax' + secure;
    }
    return id;
  }

  function serialize(value) { return typeof value === 'string' ? value : JSON.stringify(value); }

  function emitStorage(key, text) {
    try {
      global.dispatchEvent(new global.StorageEvent('storage', {
        key: key, oldValue: null, newValue: text, storageArea: global.sessionStorage
      }));
    } catch (error) { /* old browsers */ }
  }

  function dispatchStorage(key, value) { emitStorage(key, serialize(value)); }

  function token() { return StoreState.get(TOKEN_KEY, '') || ''; }
  function setToken(value) { StoreState.set(TOKEN_KEY, value || ''); }
  function digits(value) { return String(value == null ? '' : value).replace(/\D/g, ''); }
  // Realtime Database keys cannot contain . # $ [ ] / or control characters.
  // The original key stays inside the stored `key` field, so applyRemote still
  // sees the exact name it needs.
  function docId(name) { return String(name).replace(/[^\w-]/g, '_').slice(0, 120) || '_'; }
  function clean(value) {
    try { return JSON.parse(JSON.stringify(value == null ? {} : value)); }
    catch (error) { return {}; }
  }

  // Keep track of in-flight Firebase writes so a button that navigates to
  // another page (for example "إتمام الطلب مباشرة") can wait until the cart or
  // the order is really saved. Without this the next page can load an empty
  // snapshot and hide the customer-details form.
  function trackWrite(promise) {
    var settled = Promise.resolve(promise).catch(function () { /* keep UI usable */ });
    pendingWrites.push(settled);
    settled.then(function () {
      var index = pendingWrites.indexOf(settled);
      if (index !== -1) { pendingWrites.splice(index, 1); }
    });
    return settled;
  }

  function flush() {
    if (!enabled() || !pendingWrites.length) { return Promise.resolve(); }
    var writes = Promise.all(pendingWrites.slice()).catch(function () { /* ignore */ });
    // A Firebase write can hang forever when the project is unreachable.
    // Navigation must never wait on it, or "إتمام الطلب" appears to do nothing.
    return new Promise(function (resolve) {
      var done = false;
      function finish() { if (!done) { done = true; resolve(); } }
      writes.then(finish);
      global.setTimeout(finish, 1500);
    });
  }

  function enabled() {
    // file:// and localhost are local test modes with an in-memory driver, so
    // the checkout flow works before Firebase rules are published. Real https
    // traffic still uses Firebase.
    if (localMode()) { return true; }
    return !!(db && global.firebase);
  }

  /* ---------------- drivers ---------------- */

  function createTestDriver() {
    var PERSIST_KEY = 'hashemi_local_test_store';
    var store = { store_state: {}, orders: {}, order_archive: {}, messages: {}, order_messages: {}, service: {} };
    var listeners = [];
    var channel = null;
    try { channel = new global.BroadcastChannel('hashemi_firebase_test'); } catch (error) { /* older browsers */ }
    // Local test mode only: keep the mock dataset in sessionStorage so an order
    // survives navigation to "طلباتي" and back. Production never uses this.
    function restore() {
      try {
        var raw = global.sessionStorage.getItem(PERSIST_KEY);
        if (!raw) { return; }
        var saved = JSON.parse(raw) || {};
        store = {
          store_state: saved.store_state || {},
          orders: saved.orders || {},
          order_archive: saved.order_archive || {},
          messages: saved.messages || {},
          order_messages: saved.order_messages || {},
          service: saved.service || {}
        };
      } catch (error) { /* keep the empty mock store */ }
    }
    function persist() {
      try { global.sessionStorage.setItem(PERSIST_KEY, JSON.stringify(store)); }
      catch (error) { /* private mode: in-memory only */ }
    }
    function applyStore(incoming) {
      store = {
        store_state: incoming.store_state || {},
        orders: incoming.orders || {},
        order_archive: incoming.order_archive || incoming.archive || {},
        messages: incoming.messages || {},
        order_messages: incoming.order_messages || {},
        service: incoming.service || {}
      };
      persist();
      notify();
    }
    restore();
    function notify() {
      var snap = {
        stateDocs: values(store.store_state), orderDocs: values(store.orders),
        archiveDocs: values(store.order_archive), messageDocs: values(store.messages),
        chatDocs: values(store.order_messages)
      };
      listeners.forEach(function (fn) { try { fn(snap); } catch (error) { /* ignore */ } });
    }
    function values(bucket) {
      return Object.keys(bucket || {}).map(function (id) { return { id: id, data: bucket[id] }; });
    }
    function broadcast() {
      if (channel) { channel.postMessage({ type: 'state', store: clean(store) }); }
    }
    if (channel) {
      channel.onmessage = function (event) {
        var data = event.data || {};
        if (data.type === 'hello') {
          channel.postMessage({ type: 'state', store: clean(store) });
          return;
        }
        if (data.type === 'state' && data.store) { applyStore(data.store); }
      };
    }
    return {
      init: function () {
        if (channel) { channel.postMessage({ type: 'hello' }); }
        notify();
      },
      watch: function (fn) { listeners.push(fn); notify(); },
      getMeta: function (id) { return Promise.resolve(store.service[id] || {}); },
      getDoc: function (coll, id) {
        return Promise.resolve(clean(store[coll] && store[coll][id] ? store[coll][id] : null));
      },
      setDoc: function (coll, id, data) {
        store[coll][id] = clean(data); persist(); notify(); broadcast();
        return Promise.resolve(true);
      },
      deleteDoc: function (coll, id) {
        delete store[coll][id]; persist(); notify(); broadcast(); return Promise.resolve(true);
      }
    };
  }

  function createFirebaseDriver() {
    function toDocs(snapshot) {
      var value = snapshot.val() || {};
      if (Array.isArray(value)) {
        return value.map(function (item, index) { return { id: String(index), data: item || {} }; });
      }
      return Object.keys(value).map(function (id) { return { id: id, data: value[id] || {} }; });
    }

    var stateWatch = null;

    // Only these store_state documents are read by the storefront. The old
    // code downloaded the whole store_state node, which included the 10 MB
    // admin archive copy and every visitor's 300 KB base64 cart.
    // Visitor analytics and customer receipts hold personal data: they are
    // attached only after an admin login (see adminSync below), never
    // downloaded by every visitor.
    var ADMIN_STATE_IDS = ['app_admin_visitors', 'app_admin_receipts'];
    function stateDocIds() {
      var ids = [
        'app_admin_settings', 'app_admin_products', 'app_admin_categories',
        'app_admin_variants', 'app_admin_galleries', 'app_admin_comments',
        'app_admin_product_fields'
      ];
      var sid = sessionId();
      ['app_cart', 'app_favorites', 'app_customer_name'].forEach(function (key) {
        ids.push(docId(key + '::' + sid));
      });
      return ids;
    }

    return {
      init: function () {
        if (!global.firebase || !global.firebase.database ||
            !CONFIG.apiKey || !CONFIG.projectId || !CONFIG.databaseURL) { return false; }
        if (!global.firebase.apps.length) { global.firebase.initializeApp(CONFIG); }
        db = global.firebase.database();
        return true;
      },
      watch: function (fn) {
        var snap = { stateDocs: [], orderDocs: [], archiveDocs: [], messageDocs: [], chatDocs: [] };
        var ready = {};
        snap.ready = ready;
        var stateMap = {};
        var stateIds = stateDocIds();
        var stateFirst = {};
        var pendingState = stateIds.length;
        var publishTimer = null;
        var stopped = false;
        var prefetchAbort = null;

        function publishState() {
          if (stopped || !ready.stateDocs) { return; }
          snap.stateDocs = Object.keys(stateMap).map(function (id) { return stateMap[id]; });
          fn(snap);
        }
        function scheduleState() {
          if (publishTimer) { return; }
          publishTimer = global.setTimeout(function () {
            publishTimer = null;
            publishState();
          }, 30);
        }
        function markStateReady(id) {
          if (ready.stateDocs || stateFirst[id]) { return; }
          stateFirst[id] = true;
          pendingState -= 1;
          if (pendingState <= 0) {
            ready.stateDocs = true;
            scheduleState();
          }
        }

        // Products/prices/settings paint as soon as the first state snapshot
        // arrives, without waiting for orders or the admin-only collections.
        var attachedStateIds = {};
        function attachStateId(id, counted) {
          if (attachedStateIds[id]) { return; }
          attachedStateIds[id] = true;
          db.ref('store_state/' + id).on('value', function (snapshot) {
            var value = snapshot.val();
            if (value && typeof value === 'object') { stateMap[id] = { id: id, data: value }; }
            else { delete stateMap[id]; }
            if (counted) { markStateReady(id); }
            if (ready.stateDocs) { scheduleState(); }
          }, function () { if (counted) { markStateReady(id); } });
        }
        stateIds.forEach(function (id) { attachStateId(id, true); });

        // Cold visits: paint from the site's edge-cached snapshot instead of
        // waiting for the Firebase websocket. The product record alone is ~1 MB
        // of base64 photos and can take minutes on a fresh connection. Repeat
        // visits paint from localStorage and skip this entirely; the live
        // listeners keep everything updated afterwards.
        if (!global.STORE_HAS_CACHE && typeof global.fetch === 'function') {
          var controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
          prefetchAbort = controller;
          global.setTimeout(function () {
            if (ready.stateDocs || stopped) { return; }
            var options = { cache: 'no-store' };
            if (controller) { options.signal = controller.signal; }
            // Anonymous visitors get the light snapshot (product photos as
            // cached image URLs); an admin session keeps the full data.
            global.fetch('api/store-snapshot' + (token() ? '' : '?images=url'), options)
              .then(function (response) { return response && response.ok ? response.json() : null; })
              .then(function (payload) {
                if (!payload || !payload.docs || stopped || ready.stateDocs) { return; }
                Object.keys(payload.docs).forEach(function (id) {
                  var data = payload.docs[id];
                  if (data && typeof data === 'object') {
                    stateMap[id] = { id: id, data: { key: data.key || id, value: data.value } };
                  }
                });
                // Never publish a snapshot without the catalog: it would look
                // like every product was deleted and wipe the cached grid.
                if (!stateMap.app_admin_products) { return; }
                ready.stateDocs = true;
                publishState();
              }).catch(function () { /* the live listeners still deliver */ });
          }, 200);
        }

        function watchCollection(path, bucket, adminOnly) {
          if (adminOnly && !token()) { return false; }
          if (ready[bucket]) { return true; }
          db.ref(path).on('value', function (snapshot) {
            snap[bucket] = toDocs(snapshot);
            ready[bucket] = true;
            if (ready.stateDocs) { fn(snap); }
          }, function () { /* keep the last good snapshot */ });
          return true;
        }

        // Orders (24h window) are needed for tracking; order chats are needed
        // for the customer chat. The archive and contact messages are admin
        // data and are only downloaded after a successful admin login.
        watchCollection('orders', 'orderDocs', false);
        watchCollection('order_messages', 'chatDocs', false);
        watchCollection('order_archive', 'archiveDocs', true);
        watchCollection('messages', 'messageDocs', true);

        function adminSync() {
          watchCollection('order_archive', 'archiveDocs', true);
          watchCollection('messages', 'messageDocs', true);
          ADMIN_STATE_IDS.forEach(function (id) { attachStateId(id, false); });
        }

        stateWatch = {
          stop: function () {
            stopped = true;
            if (prefetchAbort) { try { prefetchAbort.abort(); } catch (error) { /* ignore */ } }
          },
          adminSync: adminSync
        };
      },
      startAdminSync: function () { if (stateWatch && stateWatch.adminSync) { stateWatch.adminSync(); } },
      getMeta: function (id) {
        return db.ref('service/' + docId(id)).once('value').then(function (item) {
          return item.val() || {};
        });
      },
      getDoc: function (coll, id) {
        return db.ref(coll + '/' + docId(id)).once('value').then(function (item) {
          return item.val() || null;
        });
      },
      setDoc: function (coll, id, data) {
        return db.ref(coll + '/' + docId(id)).set(clean(data));
      },
      deleteDoc: function (coll, id) {
        return db.ref(coll + '/' + docId(id)).remove();
      }
    };
  }

  /* ---------------- snapshot → in-memory store ---------------- */

  function customerRefs() {
    var refs = StoreState.get('app_my_orders', []);
    if (!Array.isArray(refs)) { refs = []; }
    return refs.map(String).filter(function (ref) { return !!ref; }).slice(0, 100);
  }

  function isOwnOrder(order) {
    var refs = customerRefs();
    var ref = String(order.orderRef || order.id || '');
    if (refs.indexOf(ref) === -1) { return false; }
    var contact = digits(StoreState.get('app_customer_phone', ''));
    var phone = digits(order.phone || (order.data && order.data.phone) || '');
    return contact === '' || phone === '' || contact === phone;
  }

  function visibleComments(raw) {
    var comments = raw;
    try { comments = JSON.parse(raw); } catch (error) { comments = []; }
    if (!Array.isArray(comments)) { return '[]'; }
    return JSON.stringify(comments.filter(function (c) {
      if (!c || typeof c !== 'object') { return false; }
      var hidden = c.hidden === true || c.hidden === 1 || c.hidden === '1' || c.hidden === 'true';
      var approved = c.approved === undefined || !!c.approved;
      return approved && !hidden;
    }));
  }

  function applyRemote(snap) {
    lastSnap = snap;
    var raw = {};
    snap.stateDocs.forEach(function (item) {
      var key = item.data.key || item.id;
      if (typeof key === 'string' && typeof item.data.value === 'string') { raw[key] = item.data.value; }
    });

    var remoteState = {};
    Object.keys(raw).forEach(function (key) {
      if (/^app_admin_/.test(key)) { remoteState[key] = raw[key]; return; }
      var suffix = '::' + sessionId();
      if (key.indexOf(suffix) === key.length - suffix.length) {
        remoteState[key.slice(0, -suffix.length)] = raw[key];
      }
    });
    fullState = remoteState;
    fullComments = [];
    try {
      var parsedComments = JSON.parse(raw.app_admin_comments || '[]');
      if (Array.isArray(parsedComments)) { fullComments = parsedComments; }
    } catch (error) { /* keep the last good list */ }
    var readiness = snap.ready || null;
    // The in-memory test driver has no readiness map and delivers every path
    // at once. Firebase marks each path as it answers; until a path's flag is
    // true keep the last known data instead of treating the empty array as a
    // real, empty result.
    var ordersReady = readiness ? readiness.orderDocs === true : true;
    var archiveReady = readiness ? readiness.archiveDocs === true : true;
    var messagesReady = readiness ? readiness.messageDocs === true : true;
    var chatsReady = readiness ? readiness.chatDocs === true : true;
    if (ordersReady) {
      fullOrders = snap.orderDocs.map(function (item) { return item.data.data || item.data; });
    }
    if (archiveReady) {
      fullArchive = snap.archiveDocs.map(function (item) { return item.data.data || item.data; });
    }
    if (messagesReady) {
      fullMessages = snap.messageDocs.map(function (item) {
        var value = item.data.value || {};
        // The admin table reads flat fields, while the contact form stores a
        // nested record. Expose both shapes so either renderer works.
        return {
          key: item.data.key || item.id,
          createdAt: item.data.createdAt || '',
          name: value.name || '', phone: value.phone || '',
          messageType: value.messageType || '', orderRef: value.orderRef || '',
          body: value.body || value.message || '',
          value: value
        };
      });
    }
    if (chatsReady) {
      fullChats = (snap.chatDocs || []).map(function (item) {
        return Object.assign({ key: item.data.key || item.id }, item.data);
      });
    }
    var admin = !!token();
    var stateToApply = {};
    Object.keys(remoteState).forEach(function (key) {
      if (key === 'app_admin_comments' && !admin) { stateToApply[key] = visibleComments(remoteState[key]); }
      else { stateToApply[key] = remoteState[key]; }
    });
    var orders = admin ? fullOrders : fullOrders.filter(isOwnOrder);
    var chatsForClient = admin ? fullChats.slice() : fullChats.filter(function (message) {
      return customerRefs().indexOf(String(message.orderRef || message.orderKey || '')) !== -1;
    });

    var orderKeyReady = {
      app_admin_orders: ordersReady,
      app_admin_order_archive: archiveReady,
      app_admin_messages: messagesReady,
      app_admin_order_chats: chatsReady
    };

    applying = true;
    var stateChanged = false;
    try {
      knownStateKeys.forEach(function (key) {
        if (!Object.prototype.hasOwnProperty.call(stateToApply, key) && !Object.prototype.hasOwnProperty.call(cache, key)) { return; }
        if (!Object.prototype.hasOwnProperty.call(stateToApply, key)) {
          if (recentLocalWrite(key)) { return; }
          // Seen remotely at least once in this session: a missing snapshot is
          // only trusted after DELETE_CONFIRM_MS (a real deletion stays missing).
          if (seenRemote[key]) {
            if (!pendingDeletes[key]) {
              pendingDeletes[key] = global.setTimeout(function () {
                delete pendingDeletes[key];
                if (Object.prototype.hasOwnProperty.call(latestApplied, key)) { return; } // it came back
                if (recentLocalWrite(key)) { return; }
                delete cache[key]; delete localWriteAt[key]; emitStorage(key, null);
                writeStateCache();
              }, DELETE_CONFIRM_MS);
            }
            return;
          }
          delete cache[key]; delete localWriteAt[key]; stateChanged = true; emitStorage(key, null);
        } else if (pendingDeletes[key]) {
          global.clearTimeout(pendingDeletes[key]);
          delete pendingDeletes[key];
        }
      });
      Object.keys(stateToApply).forEach(function (key) {
        if (cache[key] === stateToApply[key]) { delete localWriteAt[key]; return; }
        // A save that has not reached the server yet wins for a few seconds,
        // so opening another page right after saving never shows the old data.
        if (recentLocalWrite(key) && Object.prototype.hasOwnProperty.call(cache, key)) { return; }
        cache[key] = stateToApply[key];
        delete localWriteAt[key];
        stateChanged = true;
        dispatchStorage(key, stateToApply[key]);
      });
      knownStateKeys = Object.keys(stateToApply);
      latestApplied = stateToApply;
      Object.keys(stateToApply).forEach(function (key) { seenRemote[key] = true; });
      if (stateChanged) { writeStateCache(); }
      ['app_admin_orders', 'app_admin_order_archive', 'app_admin_messages', 'app_admin_order_chats'].forEach(function (key) {
        if (!orderKeyReady[key]) { return; }
        var value = key === 'app_admin_orders' ? orders
          : key === 'app_admin_order_archive' ? (admin ? fullArchive : [])
          : key === 'app_admin_messages' ? (admin ? fullMessages : [])
          : (admin ? fullChats.slice() : []);
        var text = serialize(value);
        if (cache[key] !== text) { cache[key] = text; dispatchStorage(key, text); }
      });
    } finally {
      applying = false;
    }

    version = Date.now();
    if (!booted) { booted = true; global.STORE_BOOTED = true; }
    try { doc.dispatchEvent(new global.CustomEvent('admin:applied')); } catch (error) { /* old browsers */ }
    var payload = {
      state: stateToApply, orders: orders, archive: admin ? fullArchive : [],
      chats: chatsForClient, version: version
    };
    subscribers.forEach(function (fn) { try { fn(payload); } catch (error) { /* ignore */ } });
    readyResolvers.splice(0).forEach(function (resolve) { resolve(payload); });
    maybeCleanup();
  }

  /* ---------------- data writes ---------------- */

  function objectKeyCount(text) {
    try {
      var v = JSON.parse(text);
      if (v && typeof v === 'object' && !Array.isArray(v)) { return Object.keys(v).length; }
    } catch (error) { /* not an object */ }
    return -1;
  }

  function writeStateKey(key, value) {
    // On file:// Firebase is intentionally off; keep the in-memory cache usable
    // for local testing instead of calling an uninitialised Realtime Database driver.
    if (!enabled() || !driver) { return Promise.resolve(); }
    var text = serialize(value);
    // Final guard against catalog loss: a save built from not-yet-loaded data
    // (empty products) must never overwrite the real catalog in the database.
    if (key === 'app_admin_products') {
      var nextCount = objectKeyCount(text);
      var currentCount = cache[key] != null ? objectKeyCount(cache[key]) : 0;
      if (nextCount === 0 && currentCount > 0) {
        try { console.warn('blocked an empty products write over ' + currentCount + ' products'); } catch (error) { /* ignore */ }
        if (global.showToast) { global.showToast('لم يتم الحفظ: بيانات المنتجات لسه بتتحمل. استنى لحظة وحاول تاني.'); }
        return Promise.resolve({ blocked: true });
      }
    }
    var remoteKey = /^app_admin_/.test(key) ? key : key + '::' + sessionId();
    return trackWrite(driver.setDoc('store_state', docId(remoteKey), {
      key: remoteKey, value: text
    }));
  }

  function deleteStateKey(key) {
    if (!enabled() || !driver) { return Promise.resolve(); }
    // Shared admin data can only be removed from an authenticated admin panel.
    if (/^app_admin_/.test(String(key)) && !token()) { return; }
    var remoteKey = /^app_admin_/.test(key) ? key : key + '::' + sessionId();
    return trackWrite(driver.deleteDoc('store_state', docId(remoteKey)));
  }

  function pushState() {
    if (!enabled()) { return Promise.resolve({ skipped: true }); }
    PUSH_KEYS.forEach(function (key) {
      if (StoreState.raw(key) != null) { writeStateKey(key, StoreState.get(key)); }
    });
    return Promise.resolve({ success: true });
  }

  var StoreState = {
    get: function (key, fallback) {
      var raw;
      if (isSessionKey(key)) {
        try { raw = global.sessionStorage.getItem(key); } catch (error) { raw = null; }
      } else {
        raw = Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : null;
      }
      if (raw == null) { return fallback; }
      try { return JSON.parse(raw); } catch (error) { return raw; }
    },
    raw: function (key) {
      if (isSessionKey(key)) {
        try { return global.sessionStorage.getItem(key); } catch (error) { return null; }
      }
      return Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : null;
    },
    set: function (key, value) {
      var text = serialize(value);
      if (isSessionKey(key)) {
        try { global.sessionStorage.setItem(key, text); } catch (error) { /* private mode */ }
        emitStorage(key, text);
        return;
      }
      cache[key] = text;
      if (cacheableKey(key)) { localWriteAt[key] = Date.now(); }
      if (applying) { return; }
      if (cacheableKey(key)) { writeStateCache(); }
      emitStorage(key, text);
      // A visitor must never overwrite shared admin data (including the full
      // comment list with hidden reviews). Customer comment changes go through
      // StoreBackend.addComment/updateComment/reportComment instead.
      var publicAdminKeys = { 'app_admin_visitors':1, 'app_admin_receipts':1, 'app_admin_analytics':1, 'app_admin_page_views':1, 'app_admin_events':1, 'app_admin_products':1, 'app_admin_categories':1, 'app_admin_variants':1, 'app_admin_galleries':1, 'app_admin_newsletter':1 };
      if (/^app_admin_/.test(String(key)) && !token() && !publicAdminKeys[String(key)]) { return; }
      writeStateKey(key, value);
    },
    remove: function (key) {
      if (isSessionKey(key)) {
        try { global.sessionStorage.removeItem(key); } catch (error) { /* ignore */ }
        emitStorage(key, null);
        return;
      }
      delete cache[key];
      delete localWriteAt[key];
      if (!applying) { deleteStateKey(key); if (cacheableKey(key)) { writeStateCache(); } emitStorage(key, null); }
    },
    keys: function () { return Object.keys(cache); },
    hydrate: function (state) {
      Object.keys(state || {}).forEach(function (key) {
        if (state[key] == null) { delete cache[key]; } else { cache[key] = serialize(state[key]); }
      });
    },
    sessionId: sessionId
  };
  global.StoreState = StoreState;

  function findOrder(key) {
    var id = String(key || '');
    for (var i = 0; i < fullOrders.length; i += 1) {
      if (String(fullOrders[i].id) === id || String(fullOrders[i].orderRef) === id) { return fullOrders[i]; }
    }
    for (var j = 0; j < (fullArchive || []).length; j += 1) {
      if (String(fullArchive[j].id) === id || String(fullArchive[j].orderRef) === id) { return fullArchive[j]; }
    }
    return null;
  }

  function orderFromDoc(doc) {
    if (!doc) { return null; }
    return doc.data || doc;
  }

  // Visitors no longer download the whole order archive. When a customer tracks
  // or cancels an order that is not in the small live list, fetch that one
  // record directly instead.
  function findOrderRemote(ref) {
    if (!enabled() || !driver || !driver.getDoc) { return Promise.resolve(null); }
    var id = docId(ref);
    // Orders and archive in parallel (was sequential): a cache-miss lookup
    // for an archived order used to wait for two slow round-trips in series.
    return Promise.all([
      driver.getDoc('orders', id).then(orderFromDoc).catch(function () { return null; }),
      driver.getDoc('order_archive', id).then(orderFromDoc).catch(function () { return null; })
    ]).then(function (results) { return results[0] || results[1] || null; });
  }

  function orderDoc(order) {
    return clean({
      id: order.id || order.orderRef,
      orderRef: order.orderRef || order.id,
      phoneDigits: digits(order.phone),
      createdAtMs: order.createdAt ? new Date(order.createdAt).getTime() : Date.now(),
      data: order
    });
  }

  function saveOrder(order) {
    if (!enabled() || !order) { return Promise.resolve({ success: false }); }
    var write = driver.setDoc('orders', docId(order.id || order.orderRef), orderDoc(order));
    trackWrite(write);
    return write.then(function () { return { success: true, id: order.id }; })
      .catch(function () { return { success: false }; });
  }

  function trackOrder(ref, contact) {
    if (!enabled()) { return Promise.resolve({ found: false }); }
    var phone = digits(contact);
    function lookup(order) {
      if (!order || (phone !== '' && digits(order.phone) !== phone)) { return { found: false }; }
      return { found: true, order: order };
    }
    var loaded = findOrder(ref);
    if (loaded) { return Promise.resolve(lookup(loaded)); }
    return findOrderRemote(ref).then(lookup).catch(function () { return { found: false }; });
  }

  function cancelOwnOrder(ref, contact) {
    if (!enabled()) { return Promise.resolve({ success: false }); }
    var phone = digits(contact);
    // The phone must be known and match exactly: an empty contact used to
    // skip the check entirely, so knowing the reference was enough.
    if (!phone) { return Promise.resolve({ success: false, reason: 'phone-required' }); }
    var loaded = findOrder(ref);
    var lookup = loaded ? Promise.resolve(loaded) : findOrderRemote(ref);
    return lookup.then(function (order) {
      if (!order) { return { success: false }; }
      if (digits(order.phone) !== phone) { return { success: false }; }
      var currentStatus = String(order.statusCode || order.status || '').toLowerCase();
      if (/out|delivery|ship|delivered|done|complete|cancel|reject|closed|مع المندوب|خرج|تم التسليم|مكتمل|ملغ|مرفوض/.test(currentStatus)) {
        return { success: false, reason: 'not-cancellable' };
      }
      var at = new Date().toISOString();
      var updated = clean(order);
      updated.status = 'ملغي';
      updated.statusCode = 'CANCELLED';
      updated.cancelledAt = at;
      var history = [];
      try { history = JSON.parse(updated.timelineJson || '[]'); } catch (error) { /* ignore */ }
      if (!Array.isArray(history)) { history = []; }
      history.push({ status: 'CANCELLED', at: at, by: 'العميل' });
      updated.timelineJson = JSON.stringify(history);
      return driver.setDoc('orders', docId(order.id || order.orderRef), orderDoc(updated))
        .then(function () { return { success: true }; });
    }).catch(function () { return { success: false }; });
  }

  function adminUpdateOrder(id, patch) {
    if (!enabled() || !token()) { return Promise.resolve({ success: false }); }
    var order = findOrder(id);
    var loaded = order ? Promise.resolve(order)
      : driver.getDoc('orders', docId(id)).then(orderFromDoc).catch(function () { return null; });
    return loaded.then(function (found) {
      if (!found) { return { success: false }; }
      var updated = clean(found);
      Object.keys(patch || {}).forEach(function (key) { updated[key] = patch[key]; });
      return driver.setDoc('orders', docId(updated.id || updated.orderRef), orderDoc(updated))
        .then(function () { return { success: true, order: updated }; });
    });
  }

  function adminDeleteOrder(id) {
    if (!enabled() || !token()) { return Promise.resolve({ success: false }); }
    var order = findOrder(id);
    var loaded = order ? Promise.resolve(order)
      : driver.getDoc('orders', docId(id)).then(orderFromDoc).catch(function () { return null; });
    return loaded.then(function (found) {
      // Not in cache or remotely: the goal (order gone) is already met.
      if (!found) { return { success: true, alreadyGone: true }; }
      return driver.deleteDoc('orders', docId(found.id || found.orderRef))
        .then(function () { return { success: true }; });
    });
  }

  function adminArchiveOrder(order) {
    if (!enabled() || !token() || !order) { return Promise.resolve({ success: false }); }
    return driver.setDoc('order_archive', docId(order.id || order.orderRef), orderDoc(order))
      .then(function () { return { success: true }; })
      .catch(function () { return { success: false }; });
  }

  // Used by the admin "مسح بيانات اللوحة" action. Orders live in their own
  // collections, so removing store_state keys alone is not enough.
  function wipeAdmin() {
    if (!enabled() || !token()) { return Promise.resolve({ success: false }); }
    var snap = lastSnap || { stateDocs: [], orderDocs: [], archiveDocs: [], messageDocs: [] };
    var jobs = [];
    PUSH_KEYS.forEach(function (key) { jobs.push([ 'store_state', key ]); });
    snap.orderDocs.forEach(function (item) { jobs.push([ 'orders', item.id ]); });
    snap.archiveDocs.forEach(function (item) { jobs.push([ 'order_archive', item.id ]); });
    snap.messageDocs.forEach(function (item) { jobs.push([ 'messages', item.id ]); });
    var chain = Promise.resolve();
    jobs.forEach(function (job) {
      chain = chain.then(function () { return driver.deleteDoc(job[0], job[1]); });
    });
    return chain.then(function () { return { success: true }; })
      .catch(function () { return { success: false }; });
  }

  var commentsQueue = Promise.resolve();

  // Works on the FULL remote list, so a customer cannot accidentally delete
  // hidden/reported reviews that are filtered out of their in-memory cache.
  function updateComments(change) {
    if (!enabled()) { return Promise.resolve({ success: false }); }
    var operation = commentsQueue.then(function () {
      var comments = clean(fullComments);
      var next = change(comments);
      if (next === undefined) { next = comments; }
      if (!Array.isArray(next)) { next = []; }
      next = next.slice(0, 500);
      fullComments = clean(next);
      var text = serialize(next);
      var visible = token() ? text : visibleComments(text);
      if (cache.app_admin_comments !== visible) {
        cache.app_admin_comments = visible;
        emitStorage('app_admin_comments', visible);
      }
      return driver.setDoc('store_state', docId('app_admin_comments'), {
        key: 'app_admin_comments', value: text
      }).then(function () { return { success: true }; })
        .catch(function () { return { success: false }; });
    });
    commentsQueue = operation.catch(function () { /* keep the queue alive */ });
    return operation;
  }

  function addComment(comment) {
    if (!comment || !comment.id) { return Promise.resolve({ success: false }); }
    return updateComments(function (comments) {
      var exists = comments.some(function (c) { return c && String(c.id) === String(comment.id); });
      if (!exists) { comments.unshift(comment); }
      return comments;
    });
  }

  function updateComment(id, patch) {
    // Full comment edits (approve/hide/delete) are admin-only.
    if (!token()) { return Promise.resolve({ success: false }); }
    return updateComments(function (comments) {
      comments.forEach(function (c) {
        if (c && String(c.id) === String(id)) { Object.keys(patch || {}).forEach(function (k) { c[k] = patch[k]; }); }
      });
      return comments;
    });
  }

  function reportComment(id, patch) {
    // Visitors may only flag a comment: never rewrite its text, rating or
    // approval state through the report path.
    var safe = {};
    if (patch && patch.reported !== undefined) { safe.reported = !!patch.reported; }
    if (patch && patch.reportCount !== undefined) { safe.reportCount = Math.max(0, Number(patch.reportCount) || 0); }
    if (!Object.keys(safe).length) { return Promise.resolve({ success: false }); }
    return updateComments(function (comments) {
      comments.forEach(function (c) {
        if (c && String(c.id) === String(id)) { Object.keys(safe).forEach(function (k) { c[k] = safe[k]; }); }
      });
      return comments;
    });
  }

  function contactMessage(key, value) {
    if (!enabled()) { return Promise.resolve({ success: false }); }
    var write = driver.setDoc('messages', docId(key || 'msg-' + Date.now()), clean({
      key: key, value: value, createdAt: new Date().toISOString()
    }));
    trackWrite(write);
    return write.then(function () { return { success: true }; });
  }

  function adminDeleteMessage(key) {
    if (!enabled() || !token()) { return Promise.resolve({ success: false }); }
    return driver.deleteDoc('messages', docId(key))
      .then(function () { return { success: true }; })
      .catch(function () { return { success: false }; });
  }

  function adminDeleteChat(key) {
    if (!enabled() || !token()) { return Promise.resolve({ success: false }); }
    return driver.deleteDoc('order_messages', docId(key))
      .then(function () { return { success: true }; })
      .catch(function () { return { success: false }; });
  }

  function adminDeleteChatConversation(orderRef) {
    if (!enabled() || !token()) { return Promise.resolve({ success: false }); }
    var target = String(orderRef || '');
    var targets = fullChats.filter(function (m) {
      var mRef = String(m.orderRef || m.orderKey || '');
      var mName = String(m.customerName || m.customer || m.senderName || '');
      var mKey = mRef || mName;
      return mKey === target;
    });
    var chain = Promise.resolve();
    targets.forEach(function (m) {
      var key = String(m.key || m.id || '');
      if (!key) { return; }
      chain = chain.then(function () { return driver.deleteDoc('order_messages', docId(key)); });
    });
    return chain.then(function () { return { success: true, deleted: targets.length }; })
      .catch(function () { return { success: false }; });
  }

  function uploadDataUrl(dataUrl, name) {
    if (!enabled()) { return Promise.reject(new Error('Firebase غير مفعّل')); }
    // No Firebase Storage: that now needs a paid billing account on Spark.
    // admin.js already resizes the photo to a JPEG data URL, which the admin
    // saves inside app_admin_products/app_admin_settings in Realtime Database.
    // Returning it here makes every visitor receive the image on the next
    // live snapshot, exactly like any other store change.
    return Promise.resolve(dataUrl);
  }

  /* ---------------- retention ---------------- */

  var cleanupRunning = false;
  function maybeCleanup() {
    if (cleanupRunning || !booted || !fullOrders.length) { return; }
    cleanupRunning = true;
    driver.getMeta('cleanup').then(function (meta) {
      var now = Date.now();
      if ((meta.lastMs || 0) > now - 10 * 60 * 1000) { return null; }
      return driver.setDoc('service', 'cleanup', { lastMs: now }).then(function () {
        var cutoff = now - 24 * 60 * 60 * 1000;
        var chain = Promise.resolve();
        fullOrders.slice().forEach(function (order) {
          var ts = order.createdAt ? new Date(order.createdAt).getTime() : 0;
          if (!ts || ts > cutoff) { return; }
          // Do not archive/hide active orders (customer still needs tracking).
          var status = String(order.statusCode || order.status || '').toLowerCase();
          var isFinal = /cancel|delivered|done|complete|reject|closed|ملغ|تم التسليم|مكتمل|مرفوض/.test(status);
          if (!isFinal) { return; }
          var id = docId(order.id || order.orderRef);
          chain = chain.then(function () {
            return driver.setDoc('order_archive', id, orderDoc(order))
              .then(function () { return driver.deleteDoc('orders', id); });
          });
        });
        return chain;
      });
    }).catch(function () { /* keep the site usable */ })
      .then(function () { cleanupRunning = false; });
  }

  /* ---------------- adapters used by runtime.js ---------------- */

  function dataList(collection) {
    var rows = [];
    if (collection === 'order_messages') {
      var mine = customerRefs();
      fullChats.forEach(function (message) {
        if (!token() && mine.indexOf(String(message.orderRef || '')) === -1) { return; }
        var key = message.key || message.id || '';
        rows.push({ key_txt: key, unique_id_txt: key, data_json: JSON.stringify(message) });
      });
    }
    return Promise.resolve({ success: true, keys: rows, pagination: { pagesLeft: 0 } });
  }

  function dataGet(collection, key) {
    if (collection !== 'orders') { return Promise.resolve({ exists: false }); }
    return trackOrder(key, StoreState.get('app_customer_phone', '')).then(function (result) {
      return result.found ? { exists: true, data_json: JSON.stringify(result.order) } : { exists: false };
    });
  }

  function dataSet(collection, key, value) {
    if (collection === 'orders') { return saveOrder(value); }
    if (collection === 'messages') { return contactMessage(key, value); }
    if (collection === 'order_messages') {
      var chatWrite = driver.setDoc('order_messages', docId(key),
        clean(Object.assign({ key: key }, value)));
      return trackWrite(chatWrite).then(function () { return { success: true }; });
    }
    return Promise.resolve({ success: true });
  }

  function serverCall(name, payload) {
    if (name === 'track_order') {
      return trackOrder(payload && payload.ref, payload && payload.contact).then(function (result) {
        return { found: result.found, order: result.order || null };
      });
    }
    if (name === 'connect_chat') { return Promise.resolve({ success: true }); }
    return Promise.resolve({ success: true });
  }

  function bootstrap() {
    if (!enabled()) { return Promise.resolve(null); }
    if (booted) { return Promise.resolve({ state: fullState, orders: fullOrders, archive: fullArchive, version: version }); }
    return new Promise(function (resolve) {
      readyResolvers.push(resolve);
      // Don't block first paint for slow Firebase/network on new visitors.
      setTimeout(function () {
        if (booted) return;
        var payload = { state: fullState, orders: fullOrders, archive: fullArchive, version: version };
        var pending = readyResolvers.splice(0);
        pending.forEach(function (r) { try { r(payload); } catch (e) {} });
      }, 1200);
    });
  }

  function reapply() { if (lastSnap) { applyRemote(lastSnap); } }

  var ADMIN_HASH = 'b7f3b237ff3231ddcb4f983b576835b117a9ca7957137a29858a988273510781';
  function sha256Hex(text) {
    var value = String(text == null ? '' : text);
    if (global.crypto && global.crypto.subtle && global.TextEncoder) {
      var data = new global.TextEncoder().encode(value);
      return global.crypto.subtle.digest('SHA-256', data).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      });
    }
    // Very old browsers without Web Crypto cannot verify the password
    // securely, and the plain password must never live in client source.
    return Promise.resolve('');
  }
  function login(password) {
    return sha256Hex(password).then(function (hash) {
      if (hash !== ADMIN_HASH) { return { success: false, message: 'كلمة المرور غير صحيحة' }; }
      setToken('firebase-admin-' + Date.now().toString(36));
      // Attach the admin-only order archive / contact messages now, instead of
      // making every visitor download them before they log in.
      if (driver && typeof driver.startAdminSync === 'function') { driver.startAdminSync(); }
      reapply();
      return bootstrap().then(function () { return { success: true }; });
    });
  }

  function logout() { setToken(''); reapply(); }

  function realtimeSubscribe(fn) {
    if (typeof fn !== 'function') { return function () {}; }
    subscribers.push(fn);
    return function () {
      var index = subscribers.indexOf(fn);
      if (index !== -1) { subscribers.splice(index, 1); }
    };
  }

  function cleanupAccumulatedData() {
    try {
      var maxVisitors = 500;
      var maxReceipts = 500;
      var maxOrders = 300;
      var maxCarts = 40;

      function trimArrayKey(key, max) {
        var list = readStateKey(key, []);
        if (Array.isArray(list) && list.length > max) {
          StoreState.set(key, list.slice(0, max));
        }
      }
      trimArrayKey('app_admin_visitors', maxVisitors);
      trimArrayKey('app_admin_receipts', maxReceipts);

      // Clean abandoned session cart keys from remote/local state (keep current session cart).
      var sid = sessionId();
      var keys = Object.keys(cache || {});
      var cartKeys = keys.filter(function (k) { return /^app_cart__/.test(k) || /^app_cart::/.test(k); });
      var myCarts = {};
      myCarts['app_cart__' + sid] = true;
      myCarts['app_cart::' + sid] = true;
      myCarts['app_cart'] = true;
      var stale = cartKeys.filter(function (k) { return !myCarts[k]; });
      if (stale.length > maxCarts) {
        stale.sort();
        var toDelete = stale.slice(0, stale.length - maxCarts);
        toDelete.forEach(function (k) {
          try { delete cache[k]; deleteStateKey(k); } catch (e) {}
        });
        // Also remove from Firebase when possible (best effort).
        toDelete.slice(0, 25).forEach(function (k) {
          try { if (driver && driver.deleteDoc) driver.deleteDoc('store_state', docId(k)); } catch (e) {}
        });
        if (cacheableKey('app_cart')) { writeStateCache(); }
      }
    } catch (e) { /* cleanup must never break the site */ }
  }

  /* ---------------- boot ---------------- */

  function showNotice(message) {
    try {
      var note = doc.createElement('div');
      note.setAttribute('role', 'alert');
      note.style.cssText = 'position:fixed;inset-inline:0;bottom:0;z-index:99999;padding:.8rem;' +
        'background:#7a2e2e;color:#fff;text-align:center;font-size:.9rem;line-height:1.7';
      note.textContent = message;
      doc.body.appendChild(note);
    } catch (uiError) { /* keep the page usable */ }
  }

  restoreHandoff();
  // Connect before STORE_READY is created, otherwise enabled() sees an
  // uninitialised driver and pages stop waiting for the first snapshot.
  driver = localMode() ? createTestDriver() : createFirebaseDriver();
  if (driver.init() === false) {
    showNotice('تعذّر تهيئة Firebase. تأكد من إعدادات المشروع وتفعيل Realtime Database.');
  } else {
    driver.watch(applyRemote);
    // A reload keeps the admin session (token in sessionStorage): the
    // admin-only collections (archive, messages, visitors, receipts) must be
    // attached again, not only on a fresh login.
    try {
      if (token() && typeof driver.startAdminSync === 'function') { driver.startAdminSync(); }
    } catch (error) { /* admin data stays lazy until the next login */ }
  }
  if (pendingHandoffOrder) {
    try {
      driver.setDoc('orders', docId(pendingHandoffOrder.orderRef), orderDoc(pendingHandoffOrder));
    } catch (error) { /* the order already exists in the local mock store */ }
  }

  // The one true "is the first Firebase snapshot in yet?" signal.
  // product.js and admin.js both await this before painting anything
  // admin-controlled (prices, names, images, variants) instead of racing
  // the network and showing whatever was last baked into the HTML.
  global.STORE_READY = enabled() ? bootstrap() : Promise.resolve(null);
  global.STORE_READY.then(function(){ setTimeout(cleanupAccumulatedData, 4000); }).catch(function(){});

  var DataSystem = {
    get: function(collection, id){ return dataGet(collection, id).catch(function(){ return { exists:false }; }); },
    set: function(collection, id, value){ return dataSet(collection, id, value).catch(function(){ return { success:false }; }); },
    list: function(collection, options){ return dataList(collection, options).catch(function(){ return { success:false, keys:[], pagination:{pagesLeft:0} }; }); },
    generateKey: function(prefix){ return String(prefix||'key') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,10); }
  };
  var ServerFunction = {
    call: function(name, payload){ return serverCall(name, payload); }
  };
  global.DataSystem = DataSystem;
  global.ServerFunction = ServerFunction;

  global.StoreBackend = {
    enabled: enabled,
    request: function () { return Promise.resolve({ success: true }); },
    bootstrap: bootstrap,
    poll: function () { return Promise.resolve({ changed: false, version: version }); },
    pushState: pushState,
    flush: flush,
    handoffUrl: handoffUrl,
    login: login,
    logout: logout,
    saveOrder: saveOrder,
    trackOrder: trackOrder,
    cancelOwnOrder: cancelOwnOrder,
    adminUpdateOrder: adminUpdateOrder,
    adminDeleteOrder: adminDeleteOrder,
    adminArchiveOrder: adminArchiveOrder,
    wipeAdmin: wipeAdmin,
    addComment: addComment,
    updateComment: updateComment,
    reportComment: reportComment,
    uploadDataUrl: uploadDataUrl,
    contactMessage: contactMessage,
    adminDeleteMessage: adminDeleteMessage,
    adminDeleteChat: adminDeleteChat,
    adminDeleteChatConversation: adminDeleteChatConversation,
    dataList: dataList,
    dataGet: dataGet,
    dataSet: dataSet,
    serverCall: serverCall,
    messagesSubmit: function () { return Promise.resolve({ success: true }); },
    realtimeConnect: function () { return bootstrap().then(function () { return function () {}; }); },
    realtimeSubscribe: realtimeSubscribe,
    publish: pushState,
    get version() { return version; }
  };

  /* ---------------- local test handoff ----------------
   * file:// cannot reach Firebase, so it always uses the in-memory driver.
   * localhost uses the real Firebase project when it is configured, so a
   * product added from the admin panel during a local preview is really saved.
   * Only when Firebase is not configured (or the test driver is forced) does
   * localhost fall back to the in-memory driver with URL handoff.
   */
  function firebaseConfigured() {
    return !!(CONFIG.apiKey && CONFIG.projectId && CONFIG.databaseURL);
  }

  function localMode() {
    if (USE_TEST_DRIVER) { return true; }
    if (/^file:/i.test(global.location.protocol)) { return true; }
    if (firebaseConfigured()) { return false; }
    var host = String(global.location.hostname || '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' ||
      host === '::1' || host === '[::1]';
  }

  var pendingHandoffOrder = null;

  function handoffUrl(url, order) {
    if (!localMode()) { return url; }
    var target = String(url || '');
    var hash = '';
    var hashAt = target.indexOf('#');
    if (hashAt !== -1) { hash = target.slice(hashAt); target = target.slice(0, hashAt); }
    target = target.replace(/([?&])(cart|order|ref)=[^&]*/g, '$1').replace(/[?&]$/, '');
    var parts = [];
    var cart = StoreState.get('app_cart', []);
    if (Array.isArray(cart) && cart.length) {
      try { parts.push('cart=' + encodeURIComponent(JSON.stringify(cart))); }
      catch (error) { /* skip a very large basket */ }
    }
    if (order && order.orderRef) {
      try {
        parts.push('ref=' + encodeURIComponent(order.orderRef));
        parts.push('order=' + encodeURIComponent(JSON.stringify(order)));
      } catch (error) { /* skip an unserialisable order */ }
    }
    if (!parts.length) { return target + hash; }
    return target + (target.indexOf('?') === -1 ? '?' : '&') + parts.join('&') + hash;
  }

  function restoreHandoff() {
    if (!localMode()) { return; }
    var search = global.location.search || '';
    var match = search.match(/[?&]cart=([^&]*)/);
    if (match) {
      try {
        var cart = JSON.parse(decodeURIComponent(match[1].replace(/\+/g, ' ')));
        if (Array.isArray(cart)) { StoreState.set('app_cart', cart); }
      } catch (error) { /* keep the existing basket */ }
    }
    match = search.match(/[?&]order=([^&]*)/);
    if (match) {
      try {
        var order = JSON.parse(decodeURIComponent(match[1].replace(/\+/g, ' ')));
        if (order && order.orderRef) {
          pendingHandoffOrder = order;
          var refs = StoreState.get('app_my_orders', []);
          if (!Array.isArray(refs)) { refs = []; }
          if (refs.indexOf(order.orderRef) === -1) { refs.unshift(order.orderRef); }
          StoreState.set('app_my_orders', refs.slice(0, 100));
          if (order.phone) { StoreState.set('app_customer_phone', order.phone); }
        }
      } catch (error) { /* keep the local order list */ }
    }
    try {
      if (global.history && global.history.replaceState) {
        var clean = global.location.href.replace(/([?&])(cart|order)=[^&]*/g, '$1').replace(/[?&]$/, '');
        global.history.replaceState(null, '', clean);
      }
    } catch (error) { /* file:// may not allow history edits */ }
  }
})(window, document);
