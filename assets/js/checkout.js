/*
 * Checkout form (front-end only):
 *  - saves the customer's details as a ready-to-send draft in sessionStorage
 *  - attaches the current GPS location as a Google Maps link
 *  - records the order in the same key the admin "الطلبات" tab reads
 *  - sends either to local order tracking or WhatsApp with the full details
 */
(function () {
  'use strict';

  window.checkoutLegacyMode = false;

  var DRAFT_KEY = 'app_checkout_draft';
  var ORDERS_KEY = 'app_admin_orders';
  var MY_ORDERS_KEY = 'app_my_orders';
  var SETTINGS_KEY = 'app_admin_settings';
  var CART_KEY = 'app_cart';

  // منصة الشحن على Railway — الرابط الدائم ومفتاح ويب هوك المتجر (إنشاء بوليصات فقط؛
  // عمليات الشحن والإلغاء محمية بتوكن لوحة المنصة غير الموجود هنا)
  var SHIPPING_API = 'https://shipblu-platform.shipblu-worker.workers.dev';
  var DEFAULT_STORE_KEY = 'store_03534d7844becd4ed6e9511ba24407f7721f8b5ec0c8f966';

  function bootCheckout(){
    var form = document.getElementById('checkoutForm');
    if (!form) { return; }

    var fields = {
      name: document.getElementById('coName'),
      phone: document.getElementById('coPhone'),
      city: document.getElementById('coCity'),
      zone: document.getElementById('coZone'),
      building: document.getElementById('coBuilding'),
      address: document.getElementById('coAddress'),
      note: document.getElementById('coNote'),
      locationUrl: document.getElementById('coLocationUrl'),
      lat: document.getElementById('coLat'),
      lng: document.getElementById('coLng')
    };
    var locateBtn = document.getElementById('coLocate');
    var locationStatus = document.getElementById('coLocationStatus');
    var mapLink = document.getElementById('coMapLink');
    var errorEl = document.getElementById('checkoutError');

    function read(key, fallback) {
      if (window.StoreState) { return window.StoreState.get(key, fallback); }
      return fallback;
    }

    function write(key, value) {
      if (!window.StoreState) { return false; }
      window.StoreState.set(key, value);
      return true;
    }

    function money(value) {
      return String(window.formatMoney ? window.formatMoney(Number(value) || 0) : (Number(value) || 0));
    }

    function digits(value) {
      return String(value || '')
        .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
        .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
        .replace(/\D/g, '');
    }

    function collect() {
      var cityCode = fields.city ? fields.city.value.trim() : '';
      var cityName = '';
      if (fields.city && fields.city.selectedIndex > 0) {
        cityName = String(fields.city.options[fields.city.selectedIndex].text || '').trim();
      }
      var firstLine = fields.address ? fields.address.value.trim() : '';
      var zone = fields.zone ? fields.zone.value.trim() : '';
      var buildingNumber = fields.building ? fields.building.value.trim() : '';
      // Composed address stays for WhatsApp/admin display and older records.
      var composed = [firstLine, buildingNumber ? ('عمارة ' + buildingNumber) : '', zone, cityName]
        .filter(function (part) { return !!part; }).join('، ');
      return {
        name: fields.name ? (fields.name.value.trim() || (window.CustomerProfile ? window.CustomerProfile.get() : '')) : (window.CustomerProfile ? window.CustomerProfile.get() : ''),
        phone: fields.phone ? fields.phone.value.trim() : '',
        city: cityCode,
        cityName: cityName,
        zone: zone,
        firstLine: firstLine,
        buildingNumber: buildingNumber,
        address: composed || firstLine,
        note: fields.note ? fields.note.value.trim() : '',
        locationUrl: fields.locationUrl ? fields.locationUrl.value.trim() : '',
        lat: fields.lat ? fields.lat.value.trim() : '',
        lng: fields.lng ? fields.lng.value.trim() : ''
      };
    }

    function saveDraft(extra) {
      var draft = collect();
      draft.updatedAt = new Date().toISOString();
      if (extra) {
        Object.keys(extra).forEach(function (key) { draft[key] = extra[key]; });
      }
      write(DRAFT_KEY, draft);
      return draft;
    }

    function showMap() {
      var url = fields.locationUrl ? fields.locationUrl.value.trim() : '';
      if (!mapLink) { return; }
      if (url) {
        mapLink.href = url;
        mapLink.hidden = false;
      } else {
        mapLink.removeAttribute('href');
        mapLink.hidden = true;
      }
    }

    function loadDraft() {
      var draft = read(DRAFT_KEY, null);
      var savedName = window.CustomerProfile ? window.CustomerProfile.get() : '';
      // Every order starts blank except the customer name: phone,
      // governorate, zone, address and the saved location are never
      // pre-filled from a previous visit.
      if (fields.name) { fields.name.value = (draft && draft.name) || savedName || ''; }
      if (fields.phone) { fields.phone.value = ''; }
      if (fields.city) { fields.city.value = ''; }
      if (fields.zone) { fields.zone.value = ''; }
      if (fields.building) { fields.building.value = ''; }
      if (fields.address) { fields.address.value = ''; }
      if (fields.note) { fields.note.value = ''; }
      if (fields.locationUrl) { fields.locationUrl.value = ''; }
      if (fields.lat) { fields.lat.value = ''; }
      if (fields.lng) { fields.lng.value = ''; }
      showMap();
    }

    Array.prototype.forEach.call(form.querySelectorAll('input, textarea, select'), function (input) {
      input.addEventListener('input', function () { saveDraft(); scheduleQuote(); });
      input.addEventListener('change', function () { saveDraft(); scheduleQuote(); });
    });

    // Custom governorate picker: native <select> popups do not open reliably
    // inside in-app webviews, so mirror the native select with a button +
    // listbox that stays in sync with it (quote/draft logic unchanged).
    function enhanceCitySelect() {
      var select = fields.city;
      if (!select || select.dataset.customEnhanced || !select.options || select.options.length < 2) { return; }
      select.dataset.customEnhanced = '1';
      select.removeAttribute('required');
      select.tabIndex = -1;
      select.setAttribute('aria-hidden', 'true');

      var wrap = document.createElement('div');
      wrap.className = 'city-select-wrap';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'city-select-btn';
      btn.setAttribute('aria-haspopup', 'listbox');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', 'المحافظة');
      var list = document.createElement('ul');
      list.className = 'city-select-list';
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', 'المحافظة');
      list.hidden = true;

      var items = [];
      Array.prototype.forEach.call(select.options, function (opt, idx) {
        var li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.tabIndex = -1;
        li.textContent = opt.textContent.trim();
        function choose() {
          select.selectedIndex = idx;
          syncLabel();
          closeList();
          btn.focus();
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        li.addEventListener('click', choose);
        // Keyboard: Enter/Space picks the focused option.
        li.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choose(); }
          else if (ev.key === 'ArrowDown') { ev.preventDefault(); focusItem(idx + 1); }
          else if (ev.key === 'ArrowUp') { ev.preventDefault(); focusItem(idx - 1); }
          else if (ev.key === 'Escape') { ev.preventDefault(); closeList(); btn.focus(); }
        });
        list.appendChild(li);
        items.push(li);
      });

      function focusItem(idx) {
        if (!items.length) { return; }
        var i = Math.max(0, Math.min(items.length - 1, idx));
        items[i].focus();
      }
      btn.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (list.hidden) { openList(); }
          var sel = select.selectedIndex;
          focusItem(ev.key === 'ArrowDown' ? (sel > 0 ? sel : 0) : (sel > 0 ? sel : items.length - 1));
        } else if ((ev.key === 'Enter' || ev.key === ' ') && !list.hidden) {
          ev.preventDefault();
          focusItem(select.selectedIndex > 0 ? select.selectedIndex : 0);
        }
      });
      list.addEventListener('keydown', function (ev) {
        if (ev.key === 'Tab') { closeList(); }
      });

      function syncLabel() {
        var idx = select.selectedIndex;
        var opt = select.options[idx];
        btn.textContent = (opt && select.value) ? opt.textContent.trim() : 'اختر محافظتك';
        items.forEach(function (li, i) {
          li.classList.toggle('is-selected', i === idx);
          li.setAttribute('aria-selected', i === idx ? 'true' : 'false');
        });
      }
      function openList() {
        list.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        var sel = list.querySelector('.is-selected');
        if (sel) { sel.scrollIntoView({ block: 'nearest' }); }
      }
      function closeList() {
        list.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
      }
      btn.addEventListener('click', function () {
        if (list.hidden) { openList(); } else { closeList(); }
      });
      document.addEventListener('click', function (ev) {
        if (!wrap.contains(ev.target)) { closeList(); }
      });
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && !list.hidden) { closeList(); btn.focus(); }
      });
      select.addEventListener('change', syncLabel);

      wrap.appendChild(btn);
      select._customBtn = btn;
      wrap.appendChild(list);
      // Move the picker (and the hidden native select) OUT of the <label>:
      // clicks inside a label are forwarded to its control, which reopened
      // the native popup every time the custom list was used.
      var label = select.closest ? select.closest('label') : null;
      if (label && label.parentNode) {
        label.parentNode.insertBefore(wrap, label.nextSibling);
        label.parentNode.insertBefore(select, wrap);
      } else {
        select.parentNode.insertBefore(wrap, select.nextSibling);
      }
      select.classList.add('city-select-native-hidden');
      syncLabel();
    }

    // Area/zone field: options come from the shipping platform (Mylerz zone
    // list for the selected governorate), shown as a filterable suggestion
    // list; the customer can still type an area that is not listed.
    function areaNorm(v) {
      return String(v == null ? '' : v).toLowerCase()
        .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
        .replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim();
    }
    var setZoneOptions = (function setupZonePicker() {
      var input = fields.zone;
      if (!input) { return function () {}; }
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-expanded', 'false');
      var list = document.createElement('ul');
      list.className = 'city-select-list zone-select-list';
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', 'المنطقة');
      list.hidden = true;
      var host = (input.closest && input.closest('label')) || input.parentNode;
      host.parentNode.insertBefore(list, host.nextSibling);
      var options = [];
      var filtered = [];
      function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }
      function paint() {
        var q = areaNorm(input.value);
        filtered = options.filter(function (z) {
          return !q || areaNorm(z.name).indexOf(q) !== -1 || areaNorm(z.code).indexOf(q) !== -1;
        }).slice(0, 60);
        list.innerHTML = '';
        if (!filtered.length) { close(); return; }
        filtered.forEach(function (z, i) {
          var li = document.createElement('li');
          li.setAttribute('role', 'option');
          li.tabIndex = -1;
          li.textContent = z.name;
          li.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
          li.addEventListener('click', function () { choose(i); });
          li.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choose(i); }
            else if (ev.key === 'ArrowDown') { ev.preventDefault(); if (list.children[i + 1]) { list.children[i + 1].focus(); } }
            else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (i > 0) { list.children[i - 1].focus(); } else { input.focus(); } }
            else if (ev.key === 'Escape') { ev.preventDefault(); close(); input.focus(); }
          });
          list.appendChild(li);
        });
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
      }
      function choose(i) {
        var z = filtered[i];
        if (!z) { return; }
        input.value = z.name;
        input.dataset.zoneCode = z.code;
        close();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      input.addEventListener('input', function () { delete input.dataset.zoneCode; paint(); });
      input.addEventListener('focus', paint);
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          if (list.hidden) { paint(); }
          if (!list.hidden && list.children[0]) { list.children[0].focus(); }
        } else if (ev.key === 'Escape') { close(); }
      });
      document.addEventListener('click', function (ev) {
        if (!list.hidden && ev.target !== input && !list.contains(ev.target)) { close(); }
      });
      return function (zones) {
        options = Array.isArray(zones) ? zones : [];
        if (document.activeElement === input) { paint(); }
      };
    })();

    // Mylerz's zone list is incomplete for many governorates, so the local
    // fallback names (assets/data/areas-fallback.js) are merged after it:
    // API entries win, duplicates are dropped. If the API fails entirely the
    // fallback list is still offered, and typing is always allowed.
    function fallbackAreas(gov) {
      var map = window.AREAS_FALLBACK || {};
      var list = map[gov];
      return Array.isArray(list) ? list : [];
    }
    function mergeAreas(apiZones, gov) {
      var merged = [];
      var seen = {};
      (Array.isArray(apiZones) ? apiZones : []).forEach(function (z) {
        var name = String((z && z.name) || '').trim();
        if (!name) { return; }
        var k = areaNorm(name);
        if (seen[k]) { return; }
        seen[k] = 1;
        merged.push({ code: String((z && z.code) || ''), name: name });
      });
      fallbackAreas(gov).forEach(function (name) {
        var k = areaNorm(name);
        if (!k || seen[k]) { return; }
        seen[k] = 1;
        merged.push({ code: '', name: String(name) });
      });
      return merged;
    }
    function loadZonesForGovernorate(gov) {
      if (!gov) { setZoneOptions([]); return; }
      fetch(SHIPPING_API + '/api/locations/zones?city=' + encodeURIComponent(gov))
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var apiZones = (j && j.success && j.data && Array.isArray(j.data.zones)) ? j.data.zones : [];
          setZoneOptions(mergeAreas(apiZones, gov));
        })
        .catch(function () { setZoneOptions(mergeAreas([], gov)); });
    }
    if (fields.city) {
      fields.city.addEventListener('change', function () {
        if (fields.zone) { fields.zone.value = ''; delete fields.zone.dataset.zoneCode; }
        loadZonesForGovernorate(fields.city.value);
      });
    }

    function setLocationError(message) {
      if (locationStatus) { locationStatus.textContent = message; }
    }

    function locate() {
      if (!navigator.geolocation) {
        setLocationError('المتصفح لا يدعم تحديد الموقع. اكتب العنوان بالتفصيل في الحقل التالي.');
        return;
      }
      if (locateBtn) { locateBtn.disabled = true; }
      setLocationError('جاري تحديد موقعك، اسمح للمتصفح إذا ظهر طلب إذن...');
      navigator.geolocation.getCurrentPosition(function (position) {
        var lat = Number(position.coords.latitude).toFixed(6);
        var lng = Number(position.coords.longitude).toFixed(6);
        var url = 'https://www.google.com/maps?q=' + lat + ',' + lng;
        if (fields.lat) { fields.lat.value = lat; }
        if (fields.lng) { fields.lng.value = lng; }
        if (fields.locationUrl) { fields.locationUrl.value = url; }
        showMap();
        saveDraft();
        if (locateBtn) { locateBtn.disabled = false; }
        setLocationError('تمت إضافة موقعك إلى الطلب. رابط الخريطة جاهز وسيرسل مع بياناتك.');
      }, function () {
        if (locateBtn) { locateBtn.disabled = false; }
        setLocationError('تعذّر تحديد الموقع. تأكد من السماح للمتصفح، أو اكتب العنوان بالتفصيل بنفسك.');
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    }

    if (locateBtn) { locateBtn.addEventListener('click', locate); }

    function showError(message, focusEl) {
      if (!errorEl) { return; }
      errorEl.textContent = message;
      errorEl.hidden = false;
      var target = (focusEl === fields.city && focusEl._customBtn) ? focusEl._customBtn : focusEl;
      if (target) { target.focus(); }
    }

    function cleanPhone(value) {
      var p = digits(value);
      if (p.length >= 12 && p.indexOf('20') === 0) { p = '0' + p.slice(2); }
      return p;
    }

    function validate() {
      var name = fields.name ? fields.name.value.trim() : '';
      var phone = cleanPhone(fields.phone ? fields.phone.value : '');
      var city = fields.city ? fields.city.value.trim() : '';
      var zone = fields.zone ? fields.zone.value.trim() : '';
      var firstLine = fields.address ? fields.address.value.trim() : '';
      if (!name) { showError('اكتب الاسم الكامل أولاً.', fields.name); return false; }
      if (name.split(/\s+/).filter(Boolean).length < 2) { showError('اكتب الاسم الأول واسم العائلة على الأقل (مثال: أحمد محمد).', fields.name); return false; }
      if (!/^01[0125][0-9]{8}$/.test(phone)) { showError('اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01).', fields.phone); return false; }
      if (!city) { showError('اختر محافظتك أولاً.', fields.city); return false; }
      if (zone.length < 2) { showError('اكتب المنطقة أو الحي (مثال: الدقي، مدينة نصر).', fields.zone); return false; }
      if (quotePending) { showError('جاري حساب الشحن للمحافظة المختارة… انتظر لحظة ثم أرسل الطلب.', fields.city); return false; }
      if (quoteState.deliverable === false) { showError('الشحن غير متاح لمحافظتك حالياً. اختر محافظة أخرى أو تواصل معنا.', fields.city); return false; }
      if (firstLine.length < 10) { showError('اكتب العنوان بالتفصيل: اسم الشارع، رقم الشقة، وعلامة مميزة قريبة.', fields.address); return false; }
      if (!window.readCart || !window.readCart().length) { showError('سلتك فارغة. أضف منتجات أولاً.', null); return false; }
      if (errorEl) { errorEl.hidden = true; }
      return true;
    }

    function orderRef() {
      return 'HS-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    }

    function cartLines(cart) {
      return cart.map(function (item) {
        var suffix = (item.size ? ' — ' + item.size : '') + (item.packaging ? ' ' + item.packaging : '');
        var base = String(item.name || 'منتج').trim();
        if (suffix && base.endsWith(suffix)) { base = base.slice(0, -suffix.length).trim(); }
        return '• ' + base + suffix +
          ' × ' + (Number(item.qty) || 1) +
          ' — ' + money((Number(item.price) || 0) * (Number(item.qty) || 0));
      });
    }

    function buildOrder(channel) {
      if (!validate()) { return null; }
      var data = collect();
      var cart = window.readCart();
      var lines = cartLines(cart);
      var total = cart.reduce(function (sum, item) {
        return sum + (Number(item.price) || 0) * (Number(item.qty) || 0);
      }, 0);
      var qty = cart.reduce(function (sum, item) { return sum + (Number(item.qty) || 0); }, 0);
      var shippingCost = quoteState.shippingCost;
      var finalTotal = quoteState.totalDue !== null && quoteState.totalDue !== undefined ? quoteState.totalDue : total;
      // منع تكرار orderRef: نضيف جزء عشوائي صغير + timestamp دقيق
      var ref = orderRef() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
      var now = new Date();
      var visitor = window.VisitorProfile ? window.VisitorProfile.register(data.name, data.phone) : null;
      var visitorId = visitor && (visitor.id || visitor.visitorId) ? (visitor.id || visitor.visitorId) : (window.VisitorProfile ? window.VisitorProfile.getId() : '');
      var receiptId = 'EH-R-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2,6).toUpperCase();
      return {
        id: ref,
        orderRef: ref,
        receiptId: receiptId,
        visitorId: visitorId,
        customerId: visitorId,
        customer: data.name,
        phone: data.phone,
        city: data.city,
        cityName: data.cityName,
        zone: data.zone,
        firstLine: data.firstLine,
        buildingNumber: data.buildingNumber,
        address: data.address,
        note: data.note,
        locationUrl: data.locationUrl,
        lat: data.lat,
        lng: data.lng,
        items: cart.slice(),
        itemsSummary: lines.join('\n'),
        product: cart.map(function (item) { return item.name || 'منتج'; }).join('، '),
        qty: qty,
        subtotal: total,
        shippingCost: shippingCost,
        total: finalTotal,
        status: 'جديد',
        statusCode: 'NEW',
        channel: channel,
        date: now.toLocaleString('ar-EG'),
        createdAt: now.toISOString(),
        timelineJson: JSON.stringify([{ status: 'NEW', at: now.toISOString(), by: 'العميل' }])
      };
    }

    function persistOrder(order) {
      var online = !!(window.StoreBackend && window.StoreBackend.enabled());
      // Orders are never written to browser storage. With the backend enabled
      // they go straight to Realtime Database; that copy is also what admin reads.
      if (!online) {
        var orders = read(ORDERS_KEY, []);
        if (!Array.isArray(orders)) { orders = []; }
        orders.unshift(order);
        write(ORDERS_KEY, orders.slice(0, 200));
      }

      var refs = read(MY_ORDERS_KEY, []);
      if (!Array.isArray(refs)) { refs = []; }
      refs = [order.orderRef].concat(refs.filter(function (ref) { return String(ref) !== order.orderRef; }));
      write(MY_ORDERS_KEY, refs.slice(0, 100));
      // Local copy for instant tracking page display.
      try {
        var localOrders = JSON.parse(sessionStorage.getItem('app_my_orders_local') || '[]');
        if (!Array.isArray(localOrders)) { localOrders = []; }
        localOrders = [order].concat(localOrders.filter(function (o) { return String(o.orderRef || o.id) !== String(order.orderRef); }));
        sessionStorage.setItem('app_my_orders_local', JSON.stringify(localOrders.slice(0, 30)));
        localStorage.setItem('app_my_orders_local', JSON.stringify(localOrders.slice(0, 30)));
      } catch (e) {}
      // Save receipt (for customer receipts tab + admin)
      try {
        var receipt = {
          id: order.receiptId || ('EH-R-' + Date.now().toString(36).toUpperCase()),
          receiptId: order.receiptId || order.orderRef,
          orderRef: order.orderRef,
          visitorId: order.visitorId || (window.VisitorProfile ? window.VisitorProfile.getId() : ''),
          customerId: order.customerId || order.visitorId || '',
          customerName: order.customer || '',
          phone: order.phone || '',
          city: order.city || '',
          cityName: order.cityName || '',
          zone: order.zone || '',
          firstLine: order.firstLine || '',
          buildingNumber: order.buildingNumber || '',
          address: order.address || '',
          note: order.note || '',
          items: (order.items || []).map(function (it) { return { name: it.name || '', qty: it.qty || 1, price: it.price || 0, image: (window.resolveItemImage ? window.resolveItemImage(it) : it.image) || '', variant: it.variant || it.size || '' }; }),
          itemsSummary: order.itemsSummary || order.product || '',
          subtotal: order.subtotal || 0,
          shippingCost: (order.shippingCost !== undefined && order.shippingCost !== null) ? order.shippingCost : null,
          total: order.total || 0,
          paymentMethod: 'الدفع عند الاستلام',
          status: order.status || order.statusCode || 'NEW',
          createdAt: order.createdAt || new Date().toISOString(),
          storeName: 'الهاشمي للعسل الجبلي',
          storePhone: '01131327167'
        };
        // Dedupe by order reference: persistOrder runs twice for a successful
        // order (immediately + after the shipping webhook answers), and the
        // same receipt must never be stored twice.
        var receiptRef = String(receipt.orderRef || receipt.receiptId || '');
        var receipts = read('app_admin_receipts', []);
        if (!Array.isArray(receipts)) { receipts = []; }
        receipts = receipts.filter(function (r) { return String((r && (r.orderRef || r.receiptId)) || '') !== receiptRef; });
        receipts.unshift(receipt);
        write('app_admin_receipts', receipts.slice(0, 500));
        try {
          var myReceipts = JSON.parse(localStorage.getItem('hashemi_my_receipts') || '[]');
          if (!Array.isArray(myReceipts)) { myReceipts = []; }
          myReceipts = myReceipts.filter(function (r) { return String((r && (r.orderRef || r.receiptId)) || '') !== receiptRef; });
          myReceipts.unshift(receipt);
          localStorage.setItem('hashemi_my_receipts', JSON.stringify(myReceipts.slice(0, 100)));
          localStorage.setItem('hashemi_last_receipt', JSON.stringify(receipt));
        } catch (e) {}
      } catch (e) { /* never block order */ }


      write('app_customer_name', order.customer);
      if (window.CustomerProfile) { window.CustomerProfile.set(order.customer); }
      write('app_customer_phone', order.phone);

      if (window.DataSystem && typeof window.DataSystem.set === 'function') {
        try {
          var result = window.DataSystem.set('orders', order.orderRef, order);
          if (result && typeof result.catch === 'function') { return result.catch(function () {}); }
        } catch (error) { /* offline demo only */ }
      }
      return Promise.resolve();
    }

    function settings() {
      return read(SETTINGS_KEY, {}) || {};
    }

    function waMessage(order) {
      var config = settings();
      var custom = String(config.whatsappMessage || '').trim();
      var parts = [];
      if (custom) { parts.push(custom); }
      parts.push('مرحباً الهاشمي، أرغب في تأكيد الطلب رقم ' + order.orderRef + ':');
      parts.push(order.itemsSummary);
      parts.push('الاسم: ' + order.customer + '\nالهاتف: ' + order.phone);
      var structured = [
        order.cityName ? ('المحافظة: ' + order.cityName) : '',
        order.zone ? ('الحي/المنطقة: ' + order.zone) : '',
        order.firstLine ? ('الشارع: ' + order.firstLine) : '',
        order.buildingNumber ? ('عمارة: ' + order.buildingNumber) : ''
      ].filter(function (line) { return !!line; }).join('\n');
      parts.push(structured ? ('بيانات الشحن:\n' + structured) : ('العنوان بالتفصيل: ' + order.address));
      parts.push('رابط الموقع: ' + (order.locationUrl || 'لم يُرفق'));
      if (order.note) { parts.push('ملاحظة: ' + order.note); }
      if (order.shippingCost !== null && order.shippingCost !== undefined) {
        parts.push('المنتجات: ' + money(order.subtotal) + '\nالشحن: ' + money(order.shippingCost) + '\nالإجمالي النهائي: ' + money(order.total) + '\nالدفع عند الاستلام.');
      } else {
        parts.push('الإجمالي: ' + money(order.total) + '\nالدفع عند الاستلام.');
      }
      return parts.join('\n\n');
    }

    function openWhatsapp(order) {
      var number = String(settings().whatsapp || '201131327167').replace(/\D/g, '') || '201131327167';
      var url = 'https://wa.me/' + number + '?text=' + encodeURIComponent(waMessage(order));
      window.open(url, '_blank', 'noopener');
      return url;
    }

    function itemWeightKg(item) {
      if (!item) { return 0; }
      if (Number(item.weightKg) > 0) { return Number(item.weightKg); }
      if (Number(item.weight) > 0) { var w0 = Number(item.weight); return w0 > 10 ? w0 / 1000 : w0; }
      var text = String(item.size || item.variant || '') + ' ' + String(item.packaging || '') + ' ' + String(item.name || '');
      if (/نصف كيلو|نص كيلو/.test(text)) { return 0.5; }
      if (/ربع كيلو/.test(text)) { return 0.25; }
      var kilo = text.match(/([0-9]+(?:[.,][0-9]+)?)\s*(كجم|كيلو|kg)/i);
      if (kilo) { return parseFloat(kilo[1].replace(',', '.')); }
      var gram = text.match(/([0-9]+(?:[.,][0-9]+)?)\s*(جم|جرام|g\b)/i);
      if (gram) { return parseFloat(gram[1].replace(',', '.')) / 1000; }
      var lone = text.match(/([0-9]+(?:[.,][0-9]+)?)/);
      if (lone) { var n = parseFloat(lone[1].replace(',', '.')); return n >= 100 ? n / 1000 : (n > 0 ? n : 0.5); }
      return 0.5;
    }

    function platformItems(cart) {
      return (cart || []).map(function (item) {
        var suffix = (item.size ? ' — ' + item.size : '') + (item.packaging ? ' ' + item.packaging : '');
        var base = String(item.name || 'منتج').trim();
        if (suffix && base.endsWith(suffix)) { base = base.slice(0, -suffix.length).trim(); }
        return {
          name: (base + suffix).trim(),
          quantity: Number(item.qty) || 1,
          weight: itemWeightKg(item)
        };
      });
    }

    function cartSubtotal(cart) {
      return (cart || []).reduce(function (sum, item) {
        return sum + (Number(item.price) || 0) * (Number(item.qty) || 0);
      }, 0);
    }

    // حساب الشحن الحي من منصة الشحن حسب المحافظة وأوزان السلة
    var quoteState = { shippingCost: null, totalDue: null, zoneLabel: '', deliverable: null, gov: '' };
    var quoteTimer = null;
    var quoteSeq = 0;
    var quotePending = false;

    function selectedCityName() {
      if (fields.city && fields.city.selectedIndex > 0) {
        return String(fields.city.options[fields.city.selectedIndex].text || '').trim();
      }
      return '';
    }

    function updateQuote() {
      var gov = fields.city ? fields.city.value : '';
      var shipEl = document.getElementById('cartShipping');
      var rowEl = document.getElementById('shippingRow');
      var totEl = document.getElementById('cartTotal');
      var cart = window.readCart ? window.readCart() : [];
      // Every request gets a sequence number: only the answer for the latest
      // governorate/cart may update the total (a slow reply for city A must
      // never overwrite city B's quote).
      var seq = ++quoteSeq;
      if (!gov || !cart.length) {
        quoteState = { shippingCost: null, totalDue: null, zoneLabel: '', deliverable: null, gov: '' };
        quotePending = false;
        if (rowEl) { rowEl.hidden = true; }
        if (totEl) { totEl.textContent = money(cartSubtotal(cart)); }
        return;
      }
      // Drop the previous governorate's quote while this one is computed, so a
      // failed request can never leave another city's shipping in the order.
      // The last good quote for the SAME governorate is kept on failure.
      if (quoteState.gov && quoteState.gov !== gov) {
        quoteState.shippingCost = null; quoteState.totalDue = null; quoteState.deliverable = null; quoteState.zoneLabel = '';
      }
      quoteState.gov = gov;
      quotePending = true;
      if (shipEl) { shipEl.textContent = 'جاري الحساب…'; }
      var quoteOptions = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: gov,
          governorate: gov,
          cityName: selectedCityName(),
          zone: fields.zone ? fields.zone.value.trim() : '',
          items: platformItems(cart),
          cod: cartSubtotal(cart)
        })
      };
      // A hung platform request must not lock the submit button forever.
      try {
        if (typeof AbortController === 'function') {
          var quoteAbort = new AbortController();
          quoteOptions.signal = quoteAbort.signal;
          setTimeout(function () { try { quoteAbort.abort(); } catch (e) {} }, 8000);
        }
      } catch (e) { /* send without the timeout guard */ }
      fetch(SHIPPING_API + '/api/pricing/quote', quoteOptions).then(function (r) { return r.json(); }).then(function (j) {
        if (seq !== quoteSeq) { return; }
        quotePending = false;
        if (j && j.success && j.data) {
          quoteState.shippingCost = j.data.shippingCost;
          quoteState.totalDue = j.data.totalDue;
          quoteState.zoneLabel = j.data.zoneLabel || '';
          quoteState.governorate = j.data.governorate || '';
          quoteState.deliverable = j.data.deliverable !== false;
          quoteState.gov = gov;
          if (shipEl) { shipEl.textContent = money(j.data.shippingCost); }
          if (rowEl) { rowEl.hidden = false; }
          if (totEl) { totEl.textContent = money(j.data.totalDue); }
          if (!quoteState.deliverable && shipEl) {
            shipEl.textContent = 'غير متاح حالياً';
          }
        }
      }).catch(function () {
        if (seq !== quoteSeq) { return; }
        quotePending = false;
        // فشل الاتصال بالمنصة: آخر سعر صحيح لنفس المحافظة (إن وُجد) يبقى،
        // وإلا الإجمالي يفضل من غير شحن لحد ما يتواصل السيرفر
        if (shipEl && (quoteState.shippingCost === null || quoteState.shippingCost === undefined)) { shipEl.textContent = 'تعذر حساب الشحن'; }
      });
    }

    function scheduleQuote() {
      if (quoteTimer) { clearTimeout(quoteTimer); }
      quoteTimer = setTimeout(updateQuote, 350);
    }

    window.addEventListener('cart:rendered', scheduleQuote);

    // Hand the order to the shipping platform (Bosta gateway) in the exact
    // payload shape it expects. Runs by default against the local gateway;
    // the admin can point it at the deployed gateway URL in store settings.
    // A slow/unreachable gateway must never block or fail the order.
    function shippingWebhookUrl() {
      var config = settings() || {};
      var url = String(config.shipbluWebhookUrl || config.bostaWebhookUrl || '').trim();
      // روابط trycloudflare مؤقتة ومنتهية — نرجع دايمًا للرابط الدائم للمنصة
      // وروابط الدومين القديم (ShipBlu / نسخة Vercel القديمة) بقت مش شغالة
      if (!url || /trycloudflare\.com/i.test(url) || /ShipBlu-shipping-platform/i.test(url) || /bosta-shipping-platform\.vercel\.app/i.test(url)) {
        url = SHIPPING_API + '/api/webhooks/store';
      }
      return url;
    }

    function sendShippingWebhook(order) {
      var config = settings();
      var url = shippingWebhookUrl();
      if (typeof fetch !== 'function') { return Promise.resolve(null); }
      var key = String(config.shipbluWebhookKey || config.bostaWebhookKey || '').trim() || DEFAULT_STORE_KEY;
      var payload = {
        externalRef: order.orderRef,
        customerName: order.customer || '',
        phone: cleanPhone(order.phone),
        address: {
          firstLine: order.firstLine || order.address || '',
          buildingNumber: order.buildingNumber || '',
          city: order.city || order.cityName || '',
          cityName: order.cityName || order.city || '',
          zone: order.zone || ''
        },
        cod: Number(order.subtotal !== undefined && order.subtotal !== null ? order.subtotal : order.total) || 0,
        notes: [order.note, order.locationUrl ? 'الموقع: ' + order.locationUrl : ''].filter(Boolean).join(' — '),
        items: platformItems(order.items || [])
      };
      if (key) { payload.apiKey = key; }
      function post(target, headers, body) {
        var options = { method: 'POST', headers: headers, body: body, keepalive: true };
        try {
          if (typeof AbortController === 'function') {
            var controller = new AbortController();
            options.signal = controller.signal;
            setTimeout(function () { try { controller.abort(); } catch (e) {} }, 4000);
          }
        } catch (e) { /* send without the timeout guard */ }
        return fetch(target, options);
      }
      function readJson(response) {
        return response && response.ok && typeof response.json === 'function'
          ? response.json().catch(function () { return null; })
          : null;
      }
      // 1) Standard JSON call with the x-api-key header (used when the
      //    gateway answers CORS preflight, or is same-origin).
      var headers = { 'Content-Type': 'application/json' };
      if (key) { headers['x-api-key'] = key; }
      function applyResponse(j) {
        if (j && j.success && j.data) {
          if (j.shippingCost !== undefined) { order.shippingCost = j.shippingCost; }
          else if (j.data.shippingCost !== undefined) { order.shippingCost = j.data.shippingCost; }
          if (j.totalDue !== undefined) { order.total = j.totalDue; }
          else if (j.data.totalDue !== undefined) { order.total = j.data.totalDue; }
          order.platformShipmentId = j.data.id;
          order.platformShipmentAt = new Date().toISOString();
          order.platformShipmentOk = true;
          // إخطار لوحة الأدمن (إن كانت مفتوحة) لتحديث الطلب فورًا
          try { window.dispatchEvent(new CustomEvent('order:updated', { detail: { orderRef: order.orderRef, platformShipmentId: j.data.id } })); } catch (e) {}
        }
        return j;
      }
      return post(url, headers, JSON.stringify(payload))
        .then(function (response) {
          if (!response || !response.ok) { throw new Error('shipping gateway ' + (response ? response.status : 'network')); }
          return readJson(response);
        })
        .catch(function () {
          var fallbackUrl = url + (url.indexOf('?') === -1 ? '?' : '&') + (key ? ('x-api-key=' + encodeURIComponent(key)) : '');
          return post(fallbackUrl, { 'Content-Type': 'text/plain;charset=UTF-8' }, JSON.stringify(payload))
            .then(function (response) {
              if (!response || !response.ok) { throw new Error('shipping gateway ' + (response ? response.status : 'network')); }
              return readJson(response);
            });
        })
        .then(applyResponse)
        .then(function (j) { return { ok: !!(j && j.success), response: j || null }; })
        .catch(function (err) { console.warn('Shipping webhook failed', err); return { ok: false, error: err && err.message ? err.message : String(err || 'network') }; });
    }

    try {
      if (typeof window.fbq === 'function' && window.readCart) {
        var icItems = window.readCart();
        if (icItems && icItems.length) {
          var icValue = 0;
          var icIds = [];
          for (var ici = 0; ici < icItems.length; ici++) {
            icValue += (Number(icItems[ici].price) || 0) * (Number(icItems[ici].qty) || 1);
            if (icItems[ici].key || icItems[ici].uid) { icIds.push(String(icItems[ici].key || icItems[ici].uid)); }
          }
          window.fbq('track', 'InitiateCheckout', {
            content_ids: icIds,
            content_type: 'product',
            num_items: icItems.length,
            value: icValue,
            currency: 'EGP'
          });
        }
      }
    } catch (e) {}

        var submitting = false;
    Array.prototype.forEach.call(form.querySelectorAll('[data-submit-channel]'), function (button) {
      button.addEventListener('click', function () {
        if (submitting) return;
        var channel = button.getAttribute('data-submit-channel') === 'whatsapp' ? 'whatsapp' : 'platform';
        var order = buildOrder(channel);
        if (!order) { return; }
        try {
          if (typeof window.fbq === 'function') {
            var pIds = [];
            var pItems = Array.isArray(order.items) ? order.items : [];
            for (var pi = 0; pi < pItems.length; pi++) {
              if (pItems[pi].key || pItems[pi].uid) { pIds.push(String(pItems[pi].key || pItems[pi].uid)); }
            }
            window.fbq('track', 'Purchase', {
              content_ids: pIds,
              content_type: 'product',
              num_items: pItems.length,
              value: Number(order.total) || 0,
              currency: 'EGP',
              order_id: String(order.orderRef || '')
            });
          }
        } catch (e) {}
        submitting = true;
        Array.prototype.forEach.call(form.querySelectorAll('[data-submit-channel]'), function (b) { b.disabled = true; b.setAttribute('aria-busy', 'true'); });
        if (button) {
          button.dataset.oldText = button.innerHTML;
          button.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> جاري تسجيل الطلب…';
        }
        var shipped = sendShippingWebhook(order);
        // Save the order locally immediately so tracking/receipt works even if network fails.
        var saved = persistOrder(order).catch(function () {});
        // If shipping webhook returns platform IDs/totals, persist the updated order too.
        shipped.then(function(shipResult){
          try {
            if (shipResult && shipResult.ok) {
              persistOrder(order).catch(function(){});
            }
          } catch(e) {}
        }).catch(function(){});
        saveDraft({ orderRef: order.orderRef, submittedAt: order.createdAt, channel: channel });
        var flushed = (window.StoreBackend && window.StoreBackend.enabled() && window.StoreBackend.flush)
          ? window.StoreBackend.flush().catch(function(){}) : Promise.resolve();
        if (window.showToast) { window.showToast('تم تسجيل الطلب ' + order.orderRef); }

        if (channel === 'whatsapp') { openWhatsapp(order); }

        var target = 'my-orders.html?ref=' + encodeURIComponent(order.orderRef) + '&receipt=' + encodeURIComponent(order.receiptId || '');
        if (window.StoreBackend && window.StoreBackend.handoffUrl) {
          target = window.StoreBackend.handoffUrl(target, order);
        }
        var done = false;
        function go(){
          if(done) return; done = true;
          if (window.writeCart) { window.writeCart([]); }
          window.location.href = target;
        }
        // The shipping webhook keeps running in the background (keepalive) and
        // the platform sync picks the order up from the database even if it is
        // slow: never make the customer wait for it. Navigate as soon as the
        // order itself is saved and flushed (short cap for slow networks).
        shipped.then(function (shipResult) {
          if (shipResult && shipResult.ok === false) {
            try { sessionStorage.setItem('hashemi_last_ship_warning', '1'); } catch (e) {}
          }
        }).catch(function () {});
        Promise.race([
          Promise.all([saved, flushed]).catch(function () {}),
          new Promise(function (resolve) { setTimeout(resolve, 2500); })
        ]).then(go);
        setTimeout(go, 3500);
      });
    });

    loadDraft();
    enhanceCitySelect();
    scheduleQuote();
    // تحديث النسخة المحلية للطلب عند استلام platformShipmentId
    window.addEventListener('order:updated', function (e) {
      if (e && e.detail && e.detail.orderRef) {
        try {
          var localOrders = JSON.parse(sessionStorage.getItem('app_my_orders_local') || '[]');
          var idx = localOrders.findIndex(function (o) { return String(o.orderRef) === String(e.detail.orderRef); });
          if (idx !== -1) {
            localOrders[idx].platformShipmentId = e.detail.platformShipmentId;
            localOrders[idx].platformShipmentAt = new Date().toISOString();
            localOrders[idx].platformShipmentOk = true;
            sessionStorage.setItem('app_my_orders_local', JSON.stringify(localOrders.slice(0, 30)));
            localStorage.setItem('app_my_orders_local', JSON.stringify(localOrders.slice(0, 30)));
          }
        } catch (err) { /* ignore */ }
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootCheckout); else bootCheckout();
})();
