// Verified order tracking, local purchase history, timelines, and realtime order chat.
/* Verified order tracking, local purchase history, timelines, and realtime order chat. */
document.addEventListener('DOMContentLoaded', function () {
    var listEl = document.getElementById('myOrdersList');
    var trackForm = document.getElementById('trackForm');
    if (!listEl && !trackForm) { return; }

    var emptyEl = document.getElementById('myOrdersEmpty');
    var chatOrder = null;
    var trackedRef = '';

    var STATUS = {
        NEW: { label: 'جديد', cls: 'is-flow' },
        OPENED: { label: 'تمت الموافقة', cls: 'is-on' },
        APPROVED: { label: 'تمت الموافقة', cls: 'is-on' },
        CONTACTED: { label: 'تم التواصل', cls: 'is-on' },
        RESERVED: { label: 'تم الحجز', cls: 'is-on' },
        PACKING: { label: 'قيد التجهيز', cls: 'is-warn' },
        OUT_FOR_DELIVERY: { label: 'تم الشحن', cls: 'is-warn' },
        PAID: { label: 'تم التحصيل', cls: 'is-paid' },
        DELIVERED: { label: 'مكتمل', cls: 'is-paid' },
        REJECTED: { label: 'مرفوض', cls: 'is-cancel' },
        CANCELLED: { label: 'ملغي', cls: 'is-cancel' }
    }

    function el(id) { return document.getElementById(id); }
    function money(value) { return window.formatMoney ? window.formatMoney(value) : String(value); }
    function esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
    function statusInfo(code) { return STATUS[code] || STATUS.NEW; }
    // حالات الشحن القادمة من منصة الشحن (وصلة)
    var SHIPMENT_STATUS = {
      pending: { label: 'جديدة', cls: 'is-new' },
      created: { label: 'تم الإنشاء', cls: 'is-created' },
      'in-transit': { label: 'في الطريق', cls: 'is-transit' },
      'out-for-delivery': { label: 'خارج للتسليم', cls: 'is-out' },
      delivered: { label: 'تم التسليم', cls: 'is-done' },
      failed: { label: 'فشل التسليم', cls: 'is-error' },
      returned: { label: 'مرتجعة', cls: 'is-returned' },
      cancelled: { label: 'ملغي', cls: 'is-cancelled' }
    };
    function shipmentInfo(status, label) {
      var key = String(status || '').toLowerCase();
      var base = SHIPMENT_STATUS[key] || null;
      return { label: label || (base && base.label) || '', cls: (base && base.cls) || 'is-new' };
    }
    function statusCode(value) {
        var map = {
            'طلب جديد': 'NEW', 'جديد': 'NEW', 'تم استلام الطلب': 'OPENED', 'تم التواصل': 'CONTACTED',
            'تم الحجز': 'RESERVED', 'جاري التجهيز': 'PACKING', 'مع المندوب': 'OUT_FOR_DELIVERY',
            'تم التحصيل': 'PAID', 'تم التسليم': 'DELIVERED', 'مرفوض': 'REJECTED', 'ملغي': 'CANCELLED',
            'تمت الموافقة': 'OPENED', 'قيد التجهيز': 'PACKING', 'تم الشحن': 'OUT_FOR_DELIVERY', 'مكتمل': 'DELIVERED'
        };
        var code = String(value || '');
        return STATUS[code] ? code : (map[code] || 'NEW');
    }
    function readLocal(key, fallback) {
        if (window.StoreState && window.StoreState.get) { return window.StoreState.get(key, fallback); }
        try { var raw = localStorage.getItem(key); if (raw == null) return fallback; return JSON.parse(raw); } catch (e) { return fallback; }
    }
    function writeLocal(key, value) {
        if (window.StoreState && window.StoreState.set) { window.StoreState.set(key, value); return; }
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    }
    function digits(value) {
      return String(value || '')
        .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
        .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
        .replace(/\D/g, '');
    }
    // Exact phone match (last 10 digits, so a +20 prefix still matches).
    // The old substring check meant typing "0" matched almost every number.
    function phoneMatches(stored, wanted) {
        var a = digits(stored);
        var b = digits(wanted);
        if (!b) { return true; }
        if (!a) { return false; }
        if (a === b) { return true; }
        return b.length >= 10 && a.slice(-10) === b.slice(-10);
    }
    function parseData(text) {
        try { return JSON.parse(text || '{}') || {}; } catch (error) { return {}; }
    }
    function waLink(order) {
        var settings = readLocal('app_admin_settings', {}) || {};
        var number = String(settings.whatsapp || '201131327167').replace(/\D/g, '') || '201131327167';
        var text = 'مرحباً الهاشمي، أستفسر عن طلبي رقم ' + (order.orderRef || '') + '.';
        return 'https://wa.me/' + number + '?text=' + encodeURIComponent(text);
    }
    function normalizeLocal(order) {
        return {
            orderRef: order.orderRef || order.id || '',
            customerName: order.customer || '',
            phone: order.phone || '',
            address: order.address || '',
            note: order.note || '',
            locationUrl: order.locationUrl || '',
            itemsSummary: order.itemsSummary || order.product || '',
            total: order.total || 0,
            status: statusCode(order.statusCode || order.status),
            statusAt: order.createdAt || '',
            channel: order.channel || '',
            createdAt: order.createdAt || '',
            timelineJson: order.timelineJson || '',
            shipmentStatus: order.shipmentStatus || '',
            shipmentStatusLabel: order.shipmentStatusLabel || '',
            carrierTrackingNumber: order.carrierTrackingNumber || order.trackingNumber || '',
            trackingNumber: order.trackingNumber || '',
            trackingUrl: order.trackingUrl || '',
            shippingCost: order.shippingCost || 0,
            platformShipmentId: order.platformShipmentId || '',
            paid: order.paid === true,
            distanceEstimatedKm: order.distanceEstimatedKm || 0,
            deliveryFeeFinal: order.deliveryFeeFinal || 0,
            deliveryFeeEstimated: order.deliveryFeeEstimated || 0
        };
    }
    function timelineNode(order) {
        var timeline = document.createElement('div');
        timeline.className = 'timeline';
        var rows = [];
        try { rows = JSON.parse(order.timelineJson || '[]'); } catch (error) { rows = []; }
        if (!rows.length) {
            rows = [{ status: order.status || 'NEW', at: order.statusAt || '', by: '' }];
        }
        rows.forEach(function (row) {
            var item = document.createElement('span');
            item.className = 'timeline-step is-done';
            var icon = document.createElement('i'); icon.className = 'fa-solid fa-circle-check';
            var label = document.createElement('span');
            var _shipLabel = row.shipmentStatusLabel || (SHIPMENT_STATUS[String(row.status || '').toLowerCase()] || {}).label || '';
            label.textContent = (_shipLabel || (STATUS[row.status] ? STATUS[row.status].label : row.status)) + (row.at ? ' • ' + String(row.at).slice(0, 16).replace('T', ' ') : '');
            item.appendChild(icon); item.appendChild(label); timeline.appendChild(item);
        });
        return timeline;
    }
    function card(record) {
        var data = record.data || {};
        var node = document.createElement('article');
        node.className = 'order-item';
        var head = document.createElement('div'); head.className = 'order-item-head';
        var ref = document.createElement('span'); ref.className = 'order-ref'; ref.textContent = data.orderRef || record.key || '';
        var date = document.createElement('span'); date.className = 'order-date'; date.textContent = record.created_at || data.statusAt || '';
        var total = document.createElement('span'); total.className = 'order-total'; total.textContent = money(data.total);
        head.appendChild(ref); head.appendChild(date); head.appendChild(total);

        var chips = document.createElement('div'); chips.className = 'status-chips';
        // One clear stage chip: the shipping stage from the platform wins
        // over the static order status (which stays "جديد" forever), so the
        // customer always sees the current stage in its distinct color.
        // A customer/admin-cancelled order keeps its own ملغي chip.
        var _effCode = String(data.statusCode || data.status || '').toUpperCase();
        var orderCancelled = _effCode === 'CANCELLED' || data.status === 'ملغي';
        var shipInfo = shipmentInfo(data.shipmentStatus, data.shipmentStatusLabel);
        var shipActive = data.shipmentStatus && data.shipmentStatus !== 'pending' && shipInfo.label && !orderCancelled;
        if (shipActive) {
            var shipChip = document.createElement('span');
            shipChip.className = 'status-chip ' + shipInfo.cls;
            shipChip.textContent = shipInfo.label;
            chips.appendChild(shipChip);
        } else {
            var info = statusInfo(statusCode(data.statusCode || data.status));
            var chip = document.createElement('span'); chip.className = 'status-chip ' + info.cls; chip.textContent = info.label;
            chips.appendChild(chip);
        }
        if (data.paid === true) {
            var paid = document.createElement('span'); paid.className = 'status-chip is-paid'; paid.textContent = 'مدفوع'; chips.appendChild(paid);
        }

        var items = document.createElement('div'); items.className = 'order-items'; items.textContent = data.itemsSummary || '';
        node.appendChild(head); node.appendChild(chips); node.appendChild(items);

        if (data.phone || data.address || data.note || data.locationUrl || data.carrierTrackingNumber) {
            var deliveryInfo = document.createElement('div'); deliveryInfo.className = 'order-meta';
            function metaRow(iconClass, text, link) {
                var line = document.createElement('div'); line.className = 'row';
                var icon = document.createElement('i'); icon.className = 'fa-solid ' + iconClass;
                var href = link ? String(data.locationUrl || '').trim() : '';
                // Only real web links become anchors: a javascript: URL from an
                // order record must never execute on click.
                if (link && !/^https?:\/\//i.test(href)) { href = ''; }
                var value = href ? document.createElement('a') : document.createElement('span');
                value.textContent = text;
                if (href) { value.href = href; value.target = '_blank'; value.rel = 'noopener'; }
                line.appendChild(icon); line.appendChild(value); return line;
            }
            if (data.phone) { deliveryInfo.appendChild(metaRow('fa-phone', 'الهاتف: ' + data.phone)); }
            if (data.address) { deliveryInfo.appendChild(metaRow('fa-location-dot', 'العنوان: ' + data.address)); }
            if (data.locationUrl) { deliveryInfo.appendChild(metaRow('fa-route', 'رابط الموقع على الخريطة', true)); }
            if (data.note) { deliveryInfo.appendChild(metaRow('fa-comment-dots', 'ملاحظة: ' + data.note)); }
            // رقم تتبع الشحنة (بييجي من منصة الشحن بعد ما تشحن الطلب)
            if (data.carrierTrackingNumber) {
                var trackRow = metaRow('fa-truck-fast', 'رقم تتبع الشحنة: ' + data.carrierTrackingNumber);
                var trackLink = trackRow.querySelector('span');
                if (trackLink) { trackLink.setAttribute('dir', 'ltr'); }
                if (data.trackingUrl && /^https?:\/\//i.test(String(data.trackingUrl).trim())) {
                    var link = document.createElement('a');
                    link.href = String(data.trackingUrl).trim(); link.target = '_blank'; link.rel = 'noopener';
                    link.setAttribute('dir', 'ltr');
                    link.textContent = 'تتبع الشحنة ↗';
                    var linkRow = document.createElement('div'); linkRow.className = 'row';
                    var linkIcon = document.createElement('i'); linkIcon.className = 'fa-solid fa-location-dot';
                    linkRow.appendChild(linkIcon); linkRow.appendChild(link);
                    deliveryInfo.appendChild(linkRow);
                }
                deliveryInfo.appendChild(trackRow);
            }
            if (data.shippingCost) {
                deliveryInfo.appendChild(metaRow('fa-truck', 'قيمة الشحن: ' + money(data.shippingCost)));
            }
            node.appendChild(deliveryInfo);
        }

        if (Number(data.distanceEstimatedKm) > 0) {
            var delivery = document.createElement('div'); delivery.className = 'order-meta';
            var line = document.createElement('div'); line.className = 'row';
            var icon = document.createElement('i'); icon.className = 'fa-solid fa-route';
            var text = document.createElement('span');
            text.textContent = 'المسافة التقديرية ' + Number(data.distanceEstimatedKm).toFixed(2) + ' كم • التوصيل ' + money(data.deliveryFeeFinal || data.deliveryFeeEstimated || 0);
            line.appendChild(icon); line.appendChild(text); delivery.appendChild(line); node.appendChild(delivery);
        }
        node.appendChild(timelineNode(data));

        var actions = document.createElement('div'); actions.className = 'order-actions-row';
        var chat = document.createElement('button'); chat.type = 'button'; chat.className = 'btn btn-honey btn-sm'; chat.innerHTML = '<i class="fa-regular fa-comment-dots"></i> محادثة الطلب';
        chat.addEventListener('click', function () { openChat(record); });
        var whatsapp = document.createElement('a'); whatsapp.className = 'btn btn-olive btn-sm'; whatsapp.href = waLink(data); whatsapp.target = '_blank'; whatsapp.rel = 'noopener'; whatsapp.innerHTML = '<i class="fa-brands fa-whatsapp"></i> واتساب برقم الطلب';
        var hide = document.createElement('button'); hide.type = 'button'; hide.className = 'btn btn-outline btn-sm'; hide.innerHTML = '<i class="fa-solid fa-eye-slash"></i> إخفاء من هذا الجهاز';
        hide.addEventListener('click', function () {
            var keys = readLocal('app_my_orders', []);
            if (!Array.isArray(keys)) { keys = []; }
            keys = Array.from(new Set(keys.map(String)));
            keys = keys.filter(function (key) { return key !== record.key; });
            writeLocal('app_my_orders', keys);
            try {
              var hidden = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]');
              if (!Array.isArray(hidden)) hidden = [];
              if (hidden.indexOf(String(record.key)) === -1) hidden.push(String(record.key));
              localStorage.setItem('app_my_orders_hidden', JSON.stringify(hidden.slice(-200)));
            } catch (e) {}
            // Disappear now. (The old code referenced undefined records/render
            // and threw, leaving the card until a later refresh cycle.)
            if (node && node.parentNode) { node.parentNode.removeChild(node); }
            lastLocalSignature = ''; lastMergedSignature = '';
            loadRows();
        });
        actions.appendChild(chat); actions.appendChild(whatsapp);
        var _statusCode = String(data.statusCode || '').toUpperCase();
        var _statusText = String(data.status || '');
        var _canCancel = (!_statusCode || _statusCode === 'NEW' || _statusCode === 'OPENED' || _statusText === 'جديد' || _statusText === 'تم الاستلام');
        var _blocked = /OUT_FOR_DELIVERY|APPROVED|DELIVERED|CANCELLED|REJECTED|SHIPPING|مع المندوب|تم التسليم|ملغي|مرفوض|خرج/.test(_statusCode + ' ' + _statusText);
        if (_canCancel && !_blocked) {
            var cancel = document.createElement('button');
            cancel.type = 'button'; cancel.className = 'btn btn-outline btn-sm';
            cancel.innerHTML = '<i class="fa-solid fa-xmark"></i> إلغاء الطلب';
            cancel.addEventListener('click', function () {
                if (!window.confirm('هل تريد إلغاء هذا الطلب؟ لا يمكن التراجع عن الإلغاء.')) { return; }
                var online = !!(window.StoreBackend && window.StoreBackend.enabled());
                var stored = online ? [] : readLocal('app_admin_orders', []);
                if (!Array.isArray(stored)) { stored = []; }
                var at = new Date().toISOString();
                var ref = String(data.orderRef || record.key || '');
                var matched = false;
                stored.forEach(function (order) {
                    if (String(order.orderRef || order.id) !== ref) { return; }
                    matched = true;
                    order.status = 'ملغي';
                    order.statusCode = 'CANCELLED';
                    order.cancelledAt = at;
                    var history = [];
                    try { history = JSON.parse(order.timelineJson || '[]'); } catch (error) { history = []; }
                    if (!Array.isArray(history)) { history = []; }
                    history.push({ status: 'CANCELLED', at: at, by: 'العميل' });
                    order.timelineJson = JSON.stringify(history);
                    if (window.StoreBackend && window.StoreBackend.enabled() && window.StoreBackend.cancelOwnOrder) {
                        // Verify with the customer's own saved phone, not the
                        // fetched order's phone (which made the check a no-op).
                        var cancelContact = '';
                        try { cancelContact = localStorage.getItem('app_customer_phone') || ''; } catch (e) {}
                        window.StoreBackend.cancelOwnOrder(ref, cancelContact || data.phone || '')
                            .catch(function () { /* local state still keeps the cancellation */ });
                    } else if (window.DataSystem && window.DataSystem.set) {
                        window.DataSystem.set('orders', ref, order);
                    }
                });
                // A tracked order may only exist on the server. Cancel it there too.
                if (!matched && ref && window.StoreBackend && window.StoreBackend.enabled() && window.StoreBackend.cancelOwnOrder) {
                    window.StoreBackend.cancelOwnOrder(ref, data.phone || '')
                        .catch(function () { /* keep the UI responsive */ });
                }
                if (!online) { writeLocal('app_admin_orders', stored); }
                try {
                  var localCache2 = JSON.parse(localStorage.getItem('app_my_orders_local') || sessionStorage.getItem('app_my_orders_local') || '[]');
                  if (!Array.isArray(localCache2)) localCache2 = [];
                  localCache2.forEach(function(o){ if (String(o.orderRef || o.id) === ref) { o.status = 'ملغي'; o.statusCode = 'CANCELLED'; o.cancelledAt = at; } });
                  localStorage.setItem('app_my_orders_local', JSON.stringify(localCache2.slice(0, 30)));
                  try { sessionStorage.setItem('app_my_orders_local', JSON.stringify(localCache2.slice(0, 30))); } catch(e){}
                } catch(e) {}
                loadRows();
                refreshTracked();
                if (window.showToast) { window.showToast('تم إلغاء الطلب'); }
            });
            actions.appendChild(cancel);
        }
        actions.appendChild(hide); node.appendChild(actions);
        return node;
    }
    function showTrackAlert(message, isError) {
        var node = el('trackAlert');
        node.textContent = message || '';
        node.classList.toggle('is-hidden', !message);
        node.classList.toggle('is-error', !!isError);
        node.classList.toggle('is-success', !isError);
    }
    // Normalized identity used to dedupe the same order across the tracked
    // panel and the saved-orders list (case/space tolerant).
    function refKey(value) { return String(value || '').trim().toLowerCase(); }
    // Refs currently rendered in the "طلباتي" list. Used so the tracked panel
    // never shows a second copy of an order that is already listed below.
    var shownRefs = {};
    function renderTracked(order) {
        var wrap = el('trackResult');
        if (!wrap) { return; }
        var ref = refKey(order && (order.orderRef || order.id || order.key));
        if (ref && shownRefs[ref]) { wrap.innerHTML = ''; return; }
        wrap.innerHTML = '';
        wrap.appendChild(card({ key: order.key, created_at: order.createdAt || '', data: order }));
    }
    // Tracking by reference is an allowed session action: remember the order so
    // its chat messages are readable on this device.
    function rememberOrder(ref, contact) {
        try {
            var hidden = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]');
            if (Array.isArray(hidden) && hidden.map(String).indexOf(String(ref)) !== -1) return;
        } catch (e) {}
        var refs = readLocal('app_my_orders', []);
        if (!Array.isArray(refs)) { refs = []; }
        refs = refs.map(String).filter(function (key) { return key !== String(ref); });
        refs.unshift(String(ref));
        writeLocal('app_my_orders', refs.slice(0, 100));
        if (contact) { writeLocal('app_customer_phone', contact); }
    }
    function findLocalOrder(ref, contact) {
        var hidden = [];
        try { hidden = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]'); } catch (e) { hidden = []; }
        if (Array.isArray(hidden) && hidden.map(String).indexOf(String(ref || '')) !== -1) { return null; }
        return findOrderInSources(ref, contact, false);
    }

    // Find order in admin/local sources, optionally including hidden orders
    function findOrderInSources(ref, contact, includeHidden) {
        if (!includeHidden) {
            var hidden = [];
            try { hidden = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]'); } catch (e) { hidden = []; }
            if (Array.isArray(hidden) && hidden.map(String).indexOf(String(ref || '')) !== -1) { return null; }
        }
        var orders = readLocal('app_admin_orders', []);
        var wantedRef = String(ref || '').trim().toLowerCase();
        var wantedContact = digits(contact);
        if (!Array.isArray(orders)) { orders = []; }
        for (var i = 0; i < orders.length; i++) {
            var order = orders[i];
            var sameRef = String(order.orderRef || order.id || '').toLowerCase() === wantedRef;
            var sameContact = phoneMatches(order.phone, wantedContact);
            if (sameRef && sameContact) { return order; }
        }
        var localCache = [];
        try { localCache = JSON.parse(localStorage.getItem('app_my_orders_local') || sessionStorage.getItem('app_my_orders_local') || '[]'); } catch (e) { localCache = []; }
        if (!Array.isArray(localCache)) { localCache = []; }
        for (var j = 0; j < localCache.length; j++) {
            var cached = localCache[j];
            var sameRef2 = String(cached.orderRef || cached.id || '').toLowerCase() === wantedRef;
            var sameContact2 = phoneMatches(cached.phone, wantedContact);
            if (sameRef2 && sameContact2) { return cached; }
        }
        return null;
    }

    function findLocalOrder(ref, contact) {
        return findOrderInSources(ref, contact, false);
    }

    if (trackForm) {
        trackForm.addEventListener('submit', function (event) {
            event.preventDefault();
            var ref = el('trackRef').value.trim();
            var contact = el('trackContact').value.trim();
            if (!ref || !contact) { showTrackAlert('اكتب رقم الطلب ورقم الهاتف أو البريد المستخدم.', true); return; }
            trackedRef = ref;
            var localOrder = findLocalOrder(ref, contact);
            if (localOrder) {
                showTrackAlert('تم التحقق من الطلب.', false);
                rememberOrder(ref, contact);
                var tracked = normalizeLocal(localOrder);
                tracked.key = tracked.orderRef;
                var trackedSig = rowsSignature([tracked]);
                if (trackedSig !== lastTrackedSignature) {
                    renderTracked(tracked);
                    lastTrackedSignature = trackedSig;
                }
                return;
            }
            var button = el('trackBtn'); button.disabled = true;
            showTrackAlert('جاري البحث عن طلبك…', false);
            var trackCall = window.ServerFunction.call('track_order', { ref: ref, contact: contact });
            var trackTimeout = new Promise(function (resolve) {
                setTimeout(function () { resolve({ found: false, timedOut: true }); }, 10000);
            });
            Promise.race([trackCall, trackTimeout]).then(function (result) {
                button.disabled = false;
                if (result.timedOut) {
                    showTrackAlert('تعذّر البحث الآن — تحقق من الاتصال وحاول مرة أخرى.', true);
                    el('trackResult').innerHTML = '';
                    return;
                }
                if (!result.found) {
                    showTrackAlert('لم نجد طلبًا مطابقًا لهذه البيانات.', true);
                    el('trackResult').innerHTML = '';
                    return;
                }
                showTrackAlert('تم التحقق من الطلب.', false);
                rememberOrder(ref, contact);
                result.order.chatContact = contact;
                renderTracked(result.order);
            }).catch(function () {
                button.disabled = false;
                showTrackAlert('تعذّر البحث الآن، حاول مرة أخرى.', true);
            });
        });
    }

    function messageNode(message, mine) {
        var node = document.createElement('article');
        node.className = 'chat-message' + (mine ? ' is-me' : '');
        node.setAttribute('data-message-id', message.key || message.id || '');
        var sender = document.createElement('strong'); sender.textContent = message.senderName || (mine ? 'أنت' : 'خدمة العملاء');
        var body = document.createElement('p'); body.textContent = message.body || '';
        var time = document.createElement('time'); time.textContent = message.createdAt || message.created_at || '';
        node.appendChild(sender); node.appendChild(body); node.appendChild(time);
        return node;
    }
    function fetchMessages() {
        var rows = [];
        function page(number) {
            return window.DataSystem.list('order_messages', { page: number, limit: 50 }).then(function (result) {
                if (!result || !result.success) { return rows; }
                (result.keys || []).forEach(function (row) {
                    var data = parseData(row.data_json);
                    if (chatOrder && data.orderKey === chatOrder.key) { rows.push({ key: row.key_txt, created_at: row.created_at || '', data: data }); }
                });
                if (result.pagination && result.pagination.pagesLeft > 0) { return page(number + 1); }
                return rows;
            });
        }
        return page(1);
    }
    function loadChat() {
        var wrap = el('customerChatMessages');
        return fetchMessages().then(function (rows) {
            wrap.innerHTML = '';
            rows.sort(function (a, b) { return String(a.data.createdAt || a.created_at).localeCompare(String(b.data.createdAt || b.created_at)); });
            rows.forEach(function (row) { wrap.appendChild(messageNode(Object.assign({ key: row.key }, row.data), row.data.senderType === 'customer')); });
            wrap.scrollTop = wrap.scrollHeight;
        });
    }
    function openChat(record) {
        chatOrder = record;
        el('customerChatTitle').textContent = 'محادثة الطلب ' +
            (record.data.orderRef || record.key || '');
        el('customerOrderChat').classList.add('is-open');
        loadChat();
        window.setTimeout(function () { el('customerChatInput').focus(); }, 80);
    }
    function closeChat() {
        chatOrder = null;
        el('customerOrderChat').classList.remove('is-open');
    }
    // Realtime Database snapshots (and the local test driver's BroadcastChannel) emit
    // this event, so admin replies appear in the open chat without a reload.
    document.addEventListener('admin:applied', function () {
        if (chatOrder) { loadChat(); }
    });
    el('customerChatClose').addEventListener('click', closeChat);
    el('customerOrderChat').addEventListener('click', function (event) { if (event.target === el('customerOrderChat')) { closeChat(); } });
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape') { closeChat(); } });

    el('customerChatForm').addEventListener('submit', function (event) {
        event.preventDefault();
        if (!chatOrder) { return; }
        var input = el('customerChatInput');
        var body = input.value.trim();
        if (!body) { return; }
        var key = window.DataSystem.generateKey ? window.DataSystem.generateKey('order_messages') : 'order-message-' + window.randomHex(12);
        var name = chatOrder.data.customerName || chatOrder.data.customer || 'العميل';
        var data = {
            orderKey: chatOrder.key,
            orderRef: chatOrder.data.orderRef || '',
            customerKey: chatOrder.data.customerKey || '',
            customerName: name,
            customer: name,
            phone: chatOrder.data.phone || '',
            senderType: 'customer',
            senderName: name,
            body: body,
            readByAdmin: false,
            readByCustomer: true,
            createdAt: new Date().toISOString()
        };
        var wrap = el('customerChatMessages');
        wrap.appendChild(messageNode(Object.assign({ key: key }, data), true));
        wrap.scrollTop = wrap.scrollHeight;
        input.value = '';
        function fail() {
            var failed = wrap.querySelector('[data-message-id="' + key + '"]');
            if (failed) { failed.remove(); }
            if (window.showToast) { window.showToast('تعذّر إرسال الرسالة، حاول مرة أخرى'); }
        }
        window.DataSystem.set('order_messages', key, data).then(function (result) {
            if (!result || result.success === false) { fail(); return; }
            loadChat();
        }).catch(fail);
    });

    var keys = readLocal('app_my_orders', []);

    // A small fingerprint of the rendered rows: when nothing changed we keep
    // the current DOM instead of rebuilding it (that was causing a flicker).
    var lastLocalSignature = '';
    var lastMergedSignature = '';
    var lastTrackedSignature = '';
    function rowsSignature(rows) {
        return (rows || []).map(function (r) {
            var d = (r && r.data) || {};
            return [r && r.key, d.status, d.statusCode, d.shipmentStatus,
                d.carrierTrackingNumber, d.total, d.shippingCost].join('|');
        }).join(';');
    }

    function localOrderRows() {
        keys = readLocal('app_my_orders', []);
        if (!Array.isArray(keys)) { keys = []; }
        // Normalize + dedupe the saved refs so a duplicated entry in storage can
        // never produce two cards (or two remote fetches) for the same order.
        keys = keys.map(String).filter(function (k) { return !!k; });
        var _seenKey = {};
        keys = keys.filter(function (k) { if (_seenKey[k]) { return false; } _seenKey[k] = true; return true; });
        var adminOrders = readLocal('app_admin_orders', []);
        if (!Array.isArray(adminOrders)) { adminOrders = []; }
        var localCache = [];
        try { localCache = JSON.parse(localStorage.getItem('app_my_orders_local') || sessionStorage.getItem('app_my_orders_local') || '[]'); } catch (e) { localCache = []; }
        if (!Array.isArray(localCache)) { localCache = []; }
        try {
            localCache.forEach(function(o){ var r = String((o && (o.orderRef||o.id)) || ''); if (r && keys.indexOf(r) === -1) keys.push(r); });
            var lastReceipt = JSON.parse(localStorage.getItem('hashemi_last_receipt') || 'null');
            if (lastReceipt && lastReceipt.orderRef && keys.indexOf(String(lastReceipt.orderRef)) === -1) keys.push(String(lastReceipt.orderRef));
        } catch (e) {}
        return keys.map(function (key) {
            var order = null;
            for (var i = 0; i < adminOrders.length; i++) {
                if (String(adminOrders[i].orderRef || adminOrders[i].id) === String(key)) { order = adminOrders[i]; break; }
            }
            if (!order) {
                for (var j = 0; j < localCache.length; j++) {
                    if (String(localCache[j].orderRef || localCache[j].id) === String(key)) { order = localCache[j]; break; }
                }
            }
            if (!order) { return { key: String(key), created_at: '', data: { orderRef: String(key), status: 'NEW', statusAt: '', itemsSummary: '', total: 0 } }; }
            var data = normalizeLocal(order);
            data.key = String(key);
            return { key: String(key), created_at: order.date || order.createdAt || '', data: data };
        }).filter(Boolean);
    }

    function renderRows(rows) {
        var seen = {};
        var hidden = [];
        try { hidden = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]'); } catch (e) { hidden = []; }
        if (!Array.isArray(hidden)) { hidden = []; }
        hidden = hidden.map(String);
        var valid = rows.filter(Boolean).filter(function (record) {
            var rawRef = String((record.data && (record.data.orderRef || record.data.id)) || record.key || '');
            var ref = refKey(rawRef);
            if (!ref) return false;
            if (hidden.indexOf(rawRef) !== -1 || hidden.indexOf(String(record.key || '')) !== -1) return false;
            if (seen[ref]) { return false; }
            seen[ref] = true;
            return true;
        });
        listEl.innerHTML = '';
        shownRefs = {};
        valid.forEach(function (record) {
            var rawRef = String((record.data && (record.data.orderRef || record.data.id)) || record.key || '');
            if (rawRef) { shownRefs[refKey(rawRef)] = true; }
            if (record.key) { shownRefs[refKey(record.key)] = true; }
            listEl.appendChild(card(record));
        });
        // Render hidden orders section (collapsible)
        renderHiddenOrdersSection(hidden);
        emptyEl.hidden = valid.length !== 0;
    }

    function renderHiddenOrdersSection(hidden) {
        var existing = document.getElementById('hiddenOrdersSection');
        if (existing) { existing.remove(); }
        if (!hidden || !hidden.length) { return; }
        var section = document.createElement('div');
        section.id = 'hiddenOrdersSection';
        section.style.marginTop = '1.5rem';
        section.style.borderTop = '1px solid var(--border-color, #e7dcc8)';
        section.style.paddingTop = '1rem';
        section.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-bottom:.75rem">' +
            '<h4 style="margin:0;font-size:.95rem;color:var(--text-muted,#7c6a4f)">الطلبات المخفية (' + hidden.length + ')</h4>' +
            '<button type="button" id="toggleHiddenOrders" class="btn btn-sm" style="background:transparent;color:var(--text-color);border:1px solid var(--border-color);padding:.35rem .75rem">إظهار</button>' +
            '</div>' +
            '<div id="hiddenOrdersList" style="display:none;flex-direction:column;gap:.5rem"></div>';
        listEl.parentNode.insertBefore(section, listEl.nextSibling);

        var toggleBtn = section.querySelector('#toggleHiddenOrders');
        var list = section.querySelector('#hiddenOrdersList');
        var expanded = false;
        toggleBtn.addEventListener('click', function () {
            expanded = !expanded;
            list.style.display = expanded ? 'flex' : 'none';
            toggleBtn.textContent = expanded ? 'إخفاء' : 'إظهار';
            if (expanded && !list.innerHTML) {
                list.innerHTML = '';
                hidden.forEach(function (ref) {
                    var order = findOrderInSources(ref, '', true);
                    var data = order ? normalizeLocal(order) : { orderRef: ref, customer: '', phone: '' };
                    var item = document.createElement('div');
                    item.style.display = 'flex';
                    item.style.alignItems = 'center';
                    item.style.justifyContent = 'space-between';
                    item.style.gap = '.75rem';
                    item.style.padding = '.6rem .75rem';
                    item.style.background = '#faf3e8';
                    item.style.border = '1px solid var(--border-color,#e7dcc8)';
                    item.style.borderRadius = '10px';
                    item.innerHTML = '<div style="flex:1;min-width:0">' +
                        '<div style="font-weight:700;color:var(--mocha-dark)">' + esc(data.orderRef || ref) + '</div>' +
                        (data.customer || data.phone ? '<div style="font-size:.8rem;color:var(--text-muted)">' + esc(data.customer || '') + (data.customer && data.phone ? ' • ' : '') + esc(data.phone || '') + '</div>' : '') +
                        '</div>' +
                        '<button type="button" class="btn btn-honey btn-sm" data-restore="' + esc(ref) + '">استعادة</button>';
                    list.appendChild(item);
                });
                list.querySelectorAll('button[data-restore]').forEach(function (btn) {
                    btn.addEventListener('click', function () {
                        var ref = this.getAttribute('data-restore');
                        restoreHiddenOrder(ref);
                    });
                });
            }
        });
    }

    function restoreHiddenOrder(ref) {
        var hidden = [];
        try { hidden = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]'); } catch (e) { hidden = []; }
        if (!Array.isArray(hidden)) { hidden = []; }
        hidden = hidden.map(String).filter(function (r) { return r !== ref; });
        localStorage.setItem('app_my_orders_hidden', JSON.stringify(hidden));
        lastLocalSignature = ''; lastMergedSignature = '';
        loadRows();
        if (window.showToast) { window.showToast('تم استعادة الطلب'); }
    }

    function refreshTracked() {
        if (!trackedRef || !el('trackResult')) { return; }
        var _hiddenR = [];
        try { _hiddenR = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]'); } catch (e) { _hiddenR = []; }
        if (Array.isArray(_hiddenR) && _hiddenR.map(String).indexOf(String(trackedRef)) !== -1) { el('trackResult').innerHTML = ''; return; }
        var order = findLocalOrder(trackedRef, '');
        if (!order) { return; }
        var tracked = normalizeLocal(order);
        tracked.key = tracked.orderRef;
        var trackedSig = rowsSignature([tracked]);
        if (trackedSig !== lastTrackedSignature) {
            renderTracked(tracked);
            lastTrackedSignature = trackedSig;
        }
    }

    function loadRows() {
        var localRows = localOrderRows();
        var localSig = rowsSignature(localRows);
        if (localSig !== lastLocalSignature) {
            renderRows(localRows);
            lastLocalSignature = localSig;
        }
        if (!keys.length) { return; }
        if (!window.DataSystem || typeof window.DataSystem.get !== 'function') { return; }
        Promise.all(keys.map(function (key) {
            return window.DataSystem.get('orders', key).then(function (result) {
                if (!result || !result.exists || !result.data_json) { return null; }
                return { key: key, created_at: result.created_at || '', data: parseData(result.data_json) };
            }).catch(function () { return null; });
        })).then(function (rows) {
            var remote = (rows || []).filter(Boolean);
            if (remote.length) {
              var merged = [];
              var map = {};
              localRows.forEach(function(r){ var ref=String((r.data&& (r.data.orderRef||r.data.id))||r.key||''); if(!ref) return; map[ref]=r; });
              remote.forEach(function(r){
                var ref=String((r.data&& (r.data.orderRef||r.data.id))||r.key||'');
                var local = map[ref];
                if (local && String(local.data && local.data.statusCode || '').toUpperCase() === 'CANCELLED') { merged.push(local); }
                else { merged.push(r); }
                if (ref) delete map[ref];
              });
              Object.keys(map).forEach(function(ref){ merged.push(map[ref]); });
              var mergedSig = rowsSignature(merged);
              if (mergedSig !== lastMergedSignature) {
                  renderRows(merged);
                  lastMergedSignature = mergedSig;
              }
              refreshTracked();
            } else {
              refreshTracked();
            }
        });
    }

    function bootOrders() {
        // Auto-track after checkout redirect (?ref=...&receipt=...).
        try {
            var params = new URLSearchParams(window.location.search);
            var urlRef = params.get('ref') || params.get('order') || '';
            if (urlRef) {
                var _phone = (window.StoreState && window.StoreState.get && window.StoreState.get('app_customer_phone','')) || (el('trackContact') ? el('trackContact').value : '') || '';
                var _hidden = [];
                try { _hidden = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]'); } catch (e) { _hidden = []; }
                var _isHidden = Array.isArray(_hidden) && _hidden.map(String).indexOf(String(urlRef)) !== -1;
                if (!_isHidden) { rememberOrder(urlRef, _phone); }
                keys = readLocal('app_my_orders', []);
                if (el('trackRef')) el('trackRef').value = urlRef;
                if (el('trackContact') && _phone) el('trackContact').value = _phone;
                trackedRef = _isHidden ? '' : urlRef;
            }
            loadRows();
            refreshTracked();
            if (urlRef && el('trackRef')) {
                var phone = (window.StoreState && window.StoreState.get && window.StoreState.get('app_customer_phone', '')) || (el('trackContact') ? el('trackContact').value : '') || '';
                var localOrder = findLocalOrder(urlRef, phone);
                if (localOrder) {
                    var warn = '';
                    try { if (sessionStorage.getItem('hashemi_last_ship_warning') === '1') { sessionStorage.removeItem('hashemi_last_ship_warning'); warn = ' (تم حفظ الطلب، وسيتم شحنه من لوحة الأدمن إذا لم يصل للشحن تلقائياً)'; } } catch (e) {}
                    showTrackAlert('تم العثور على الطلب.' + warn, false);
                    var tracked = normalizeLocal(localOrder);
                    tracked.key = tracked.orderRef;
                    var trackedSig = rowsSignature([tracked]);
                    if (trackedSig !== lastTrackedSignature) {
                        renderTracked(tracked);
                        lastTrackedSignature = trackedSig;
                    }
                } else if (window.ServerFunction && window.ServerFunction.call) {
                    window.ServerFunction.call('track_order', { ref: urlRef, contact: phone }).then(function (result) {
                        if (result && result.found) {
                            showTrackAlert('تم العثور على الطلب.', false);
                            result.order.chatContact = phone;
                            renderTracked(result.order);
                        }
                    }).catch(function () {});
                }
                try {
                  if (sessionStorage.getItem('hashemi_last_ship_warning') === '1') {
                    sessionStorage.removeItem('hashemi_last_ship_warning');
                    showTrackAlert('تم تسجيل الطلب. لو لم يظهر في الشحن، يمكن شحنه من لوحة الأدمن.', false);
                  }
                } catch (e) {}
            }
        } catch (e) { loadRows(); refreshTracked(); }
    }

    function startBoot() {
        bootOrders();
        // تحديث حالة الشحنة من منصة الشحن كل 5 ثوانٍ (المصة بتبعت الحالة لحظياً)
        setInterval(function () {
            if (document.hidden) { return; }
            loadRows();
        }, 5000);
    }

    // Show local/cached order immediately (don't wait for Firebase).
    try {
        var _params = new URLSearchParams(window.location.search);
        var _urlRef = _params.get('ref') || _params.get('order') || '';
        if (_urlRef) {
            var _hidden2 = [];
            try { _hidden2 = JSON.parse(localStorage.getItem('app_my_orders_hidden') || '[]'); } catch (e) { _hidden2 = []; }
            var _hiddenRef = Array.isArray(_hidden2) && _hidden2.map(String).indexOf(String(_urlRef)) !== -1;
            trackedRef = _hiddenRef ? '' : _urlRef;
            if (el('trackRef')) el('trackRef').value = _urlRef;
            keys = readLocal('app_my_orders', []);
            if (!_hiddenRef && keys.indexOf(String(_urlRef)) === -1) { keys.unshift(String(_urlRef)); }
        }
        loadRows();
        refreshTracked();
    } catch (e) {}

    if (window.STORE_READY && typeof window.STORE_READY.then === 'function') {
        window.STORE_READY.then(startBoot, startBoot);
    } else {
        startBoot();
    }

    // The admin panel writes the approval on this device; refresh the customer
    // view in other open tabs immediately instead of waiting for a reload.
    window.addEventListener('storage', function (event) {
        if (event.key === 'app_admin_order_chats' && chatOrder) { loadChat(); }
        if (event.key !== 'app_admin_orders' && event.key !== 'app_my_orders') { return; }
        loadRows();
        refreshTracked();
    });
    document.addEventListener('admin:applied', function () {
        loadRows();
        refreshTracked();
        if (chatOrder) { loadChat(); }
    });
    // تحديث فوري عند استلام platformShipmentId من منصة الشحن
    window.addEventListener('order:updated', function (e) {
      if (e && e.detail && e.detail.orderRef) {
        loadRows();
        refreshTracked();
      }
    });
});