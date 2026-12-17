/* Receipts: list, view, print, and save as image. */
(function () {
  'use strict';

  var RECEIPTS_KEY = 'app_admin_receipts';

  function read(key, fallback) {
    if (window.StoreState) return window.StoreState.get(key, fallback);
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function money(v) { return (window.formatMoney ? window.formatMoney(v) : (Number(v) || 0) + ' ج.م'); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
  function fmtDate(v) {
    try { var d = new Date(v); if (isNaN(d.getTime())) return String(v || ''); return d.toLocaleString('ar-EG'); } catch (e) { return String(v || ''); }
  }
  function statusLabel(s) {
    var map = { NEW:'تم الاستلام', OPENED:'تم فتح الطلب', CONTACTED:'تم التواصل', RESERVED:'محجوز', READY:'جاهز للشحن', OUT_FOR_DELIVERY:'خرج للشحن', APPROVED:'تم التأكيد', DELIVERED:'تم التسليم', REJECTED:'مرفوض', CANCELLED:'ملغي' };
    return map[String(s || '').toUpperCase()] || String(s || 'تم الاستلام');
  }

  function myVisitorId() {
    return (window.VisitorProfile && window.VisitorProfile.getId) ? window.VisitorProfile.getId() : (localStorage.getItem('hashemi_visitor_id') || '');
  }

  var HIDDEN_RECEIPTS_KEY = 'hashemi_hidden_receipts';
  function hiddenIds() {
    try { var v = JSON.parse(localStorage.getItem(HIDDEN_RECEIPTS_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function isHiddenReceipt(r) {
    var id = r && (r.id || r.receiptId || r.orderRef);
    return !!id && hiddenIds().indexOf(String(id)) !== -1;
  }
  function hideReceipt(r) {
    var id = r && (r.id || r.receiptId || r.orderRef);
    if (!id) return;
    if (!confirm('هل تريد حذف البوليصة من حسابك؟ (ستظل محفوظة في إدارة الموقع)')) return;
    var ids = hiddenIds();
    if (ids.indexOf(String(id)) === -1) ids.push(String(id));
    try { localStorage.setItem(HIDDEN_RECEIPTS_KEY, JSON.stringify(ids)); } catch (e) {}
    closeModal();
    renderList();
    if (window.showToast) window.showToast('تم إخفاء البوليصة من حسابك');
  }

  function readLocalList(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }

  function myReceipts(includeHidden) {
    var shared = read(RECEIPTS_KEY, []);
    var local = readLocalList('hashemi_my_receipts');
    var last = null;
    try { last = JSON.parse(localStorage.getItem('hashemi_last_receipt') || 'null'); } catch (e) { last = null; }
    var list = [].concat(Array.isArray(local) ? local : [], Array.isArray(shared) ? shared : []);
    if (last) list.unshift(last);
    var vid = myVisitorId();
    var seen = {};
    return list.filter(function (r) {
      if (!r) return false;
      var id = String(r.id || r.receiptId || r.orderRef || '');
      if (!id || seen[id]) return false;
      seen[id] = true;
      var mine = !vid || !r.visitorId || r.visitorId === vid || r.customerId === vid;
      if (!mine) return false;
      if (!includeHidden && isHiddenReceipt(r)) return false;
      return true;
    }).sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
  }

  function receiptHtml(r) {
    var items = Array.isArray(r.items) ? r.items : [];
    var rows = items.map(function (it, i) {
      var qty = Number(it.qty) || 1;
      var price = Number(it.price) || 0;
      return '<tr>' +
        '<td style="padding:10px 8px;border-bottom:1px solid #eee;text-align:center">' + (i + 1) + '</td>' +
        '<td style="padding:10px 8px;border-bottom:1px solid #eee">' + esc(it.name || 'منتج') + (it.variant ? '<div style="color:#777;font-size:12px">' + esc(it.variant) + '</div>' : '') + '</td>' +
        '<td style="padding:10px 8px;border-bottom:1px solid #eee;text-align:center">' + qty + '</td>' +
        '<td style="padding:10px 8px;border-bottom:1px solid #eee;text-align:center">' + esc(money(price)) + '</td>' +
        '<td style="padding:10px 8px;border-bottom:1px solid #eee;text-align:center;font-weight:700">' + esc(money(price * qty)) + '</td>' +
      '</tr>';
    }).join('');
    if (!rows) {
      rows = '<tr><td colspan="5" style="padding:12px 8px;border-bottom:1px solid #eee">' + esc(r.itemsSummary || '—') + '</td></tr>';
    }

    var total = Number(r.total) || 0;
    return '' +
      '<div id="receiptPaper" style="background:#fff;color:#2a2118;max-width:820px;margin:0 auto;padding:28px 24px;border:1px solid #eadfcb;border-radius:18px;font-family:Tahoma,Arial,sans-serif;line-height:1.7;direction:rtl">' +
        '<div style="display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap;border-bottom:2px solid #d8b06a;padding-bottom:16px;margin-bottom:16px">' +
          '<div style="display:flex;gap:12px;align-items:center">' +
            '<img src="assets/images/logo/logo-800.avif" alt="الهاشمي" style="width:64px;height:64px;object-fit:contain;border-radius:14px;background:#fff">' +
            '<div>' +
              '<div style="font-size:24px;font-weight:800;color:#5a3a22">الهاشمي للعسل الجبلي</div>' +
              '<div style="color:#7a6a58;font-size:13px">بوليصة طلب / إيصال تأكيد</div>' +
            '</div>' +
          '</div>' +
          '<div style="text-align:left;min-width:220px">' +
            '<div style="font-size:13px;color:#7a6a58">رقم البوليصة</div>' +
            '<div style="font-size:18px;font-weight:800;color:#8a5a22">' + esc(r.receiptId || r.id || '') + '</div>' +
            '<div style="font-size:13px;color:#7a6a58;margin-top:6px">رقم الطلب: <span style="color:#2a2118;font-weight:700">' + esc(r.orderRef || '') + '</span></div>' +
            '<div style="font-size:13px;color:#7a6a58">التاريخ: <span style="color:#2a2118">' + esc(fmtDate(r.createdAt)) + '</span></div>' +
          '</div>' +
        '</div>' +

        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:18px">' +
          infoBox('العميل', r.customerName || '—') +
          infoBox('رقم الهاتف', r.phone || '—') +
          infoBox('معرّف العميل (ID)', r.visitorId || r.customerId || '—') +
          infoBox('حالة الطلب', statusLabel(r.status)) +
        '</div>' +

        (r.address ? '<div style="margin:0 0 16px;padding:12px 14px;background:#fbf7f1;border:1px solid #efe3cc;border-radius:12px"><strong>العنوان:</strong> ' + esc(r.address) + '</div>' : '') +

        '<div style="overflow:auto;margin-bottom:16px">' +
          '<table style="width:100%;border-collapse:collapse;min-width:560px;font-size:14px">' +
            '<thead><tr style="background:#faf3e8;color:#5a3a22">' +
              '<th style="padding:10px 8px;text-align:center;border-bottom:1px solid #eadfcb">#</th>' +
              '<th style="padding:10px 8px;text-align:right;border-bottom:1px solid #eadfcb">المنتج</th>' +
              '<th style="padding:10px 8px;text-align:center;border-bottom:1px solid #eadfcb">الكمية</th>' +
              '<th style="padding:10px 8px;text-align:center;border-bottom:1px solid #eadfcb">السعر</th>' +
              '<th style="padding:10px 8px;text-align:center;border-bottom:1px solid #eadfcb">الإجمالي</th>' +
            '</tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table>' +
        '</div>' +

        '<div style="display:flex;justify-content:flex-end;margin-bottom:16px">' +
          '<div style="min-width:280px;background:#faf7f1;border:1px solid #efe3cc;border-radius:14px;padding:14px 16px">' +
            ((r.shippingCost !== null && r.shippingCost !== undefined)
              ? rowLine('المنتجات', money(r.subtotal !== null && r.subtotal !== undefined ? r.subtotal : total)) + rowLine('الشحن', money(r.shippingCost))
              : '') +
            rowLine('طريقة الدفع', r.paymentMethod || 'الدفع عند الاستلام') +
            '<div style="display:flex;justify-content:space-between;gap:12px;font-size:20px;font-weight:800;color:#8a5a22;margin-top:8px;padding-top:10px;border-top:1px dashed #dccaa8"><span>الإجمالي النهائي</span><span>' + esc(money(total)) + '</span></div>' +
          '</div>' +
        '</div>' +

        (r.note ? '<div style="margin:0 0 14px;padding:12px 14px;background:#fffaf2;border:1px solid #efe3cc;border-radius:12px"><strong>ملاحظة:</strong> ' + esc(r.note) + '</div>' : '') +

        '<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:14px;border-top:1px solid #eee;color:#7a6a58;font-size:12px">' +
          '<div>واتساب المتجر: 01131327167</div>' +
          '<div>احتفظ بالبوليصة لمتابعة طلبك.</div>' +
        '</div>' +
      '</div>';
  }

  function infoBox(label, value) {
    return '<div style="padding:12px 14px;background:#fbf7f1;border:1px solid #efe3cc;border-radius:12px">' +
      '<div style="font-size:12px;color:#7a6a58;margin-bottom:4px">' + esc(label) + '</div>' +
      '<div style="font-weight:700;word-break:break-word">' + esc(value) + '</div>' +
    '</div>';
  }
  function rowLine(label, value) {
    return '<div style="display:flex;justify-content:space-between;gap:12px;margin:4px 0"><span style="color:#7a6a58">' + esc(label) + '</span><span style="font-weight:700">' + esc(value) + '</span></div>';
  }

  var currentReceipt = null;

  function openModal(receipt) {
    currentReceipt = receipt;
    var modal = document.getElementById('receiptModal');
    var area = document.getElementById('receiptRenderArea');
    if (!modal || !area) return;
    area.innerHTML = receiptHtml(receipt);
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    var modal = document.getElementById('receiptModal');
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function printReceipt() {
    var area = document.getElementById('receiptRenderArea');
    if (!area) return;
    var win = window.open('', '_blank', 'width=900,height=900');
    if (!win) { window.print(); return; }
    win.document.write('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>بوليصة طلب</title>' +
      '<style>body{margin:0;padding:20px;background:#f6f1e8;font-family:Tahoma,Arial,sans-serif} .no-print{display:none!important} @page{margin:12mm}</style></head><body>' +
      area.innerHTML + '<script>window.onload=function(){window.print(); setTimeout(function(){window.close();},300);};<\/script></body></html>');
    win.document.close();
  }

  function saveReceiptImage() {
    var paper = document.getElementById('receiptPaper');
    if (!paper) return;
    var rect = paper.getBoundingClientRect();
    var width = Math.ceil(Math.max(rect.width, 800));
    var height = Math.ceil(Math.max(paper.scrollHeight, rect.height, 900));
    var clone = paper.cloneNode(true);
    clone.style.margin = '0';
    clone.style.width = width + 'px';
    clone.style.boxSizing = 'border-box';

    // Inline absolute logo URL for export when possible.
    var imgs = clone.querySelectorAll('img');
    imgs.forEach(function (img) {
      var src = img.getAttribute('src') || '';
      if (src && !/^https?:|data:/i.test(src)) {
        img.setAttribute('src', new URL(src, location.href).href);
      }
    });

    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
      '<foreignObject x="0" y="0" width="100%" height="100%">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;background:#f6f1e8;width:' + width + 'px;height:' + height + 'px;">' +
      clone.outerHTML +
      '</div></foreignObject></svg>';

    var blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var image = new Image();
    image.onload = function () {
      try {
        var canvas = document.createElement('canvas');
        var scale = 2;
        canvas.width = width * scale;
        canvas.height = height * scale;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#f6f1e8';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.drawImage(image, 0, 0);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (pngBlob) {
          if (!pngBlob) { fallbackPrint(); return; }
          var a = document.createElement('a');
          var name = (currentReceipt && (currentReceipt.receiptId || currentReceipt.orderRef)) || 'receipt';
          a.download = name + '.png';
          a.href = URL.createObjectURL(pngBlob);
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
          if (window.showToast) window.showToast('تم حفظ البوليصة كصورة');
        }, 'image/png');
      } catch (e) {
        URL.revokeObjectURL(url);
        fallbackPrint();
      }
    };
    image.onerror = function () { URL.revokeObjectURL(url); fallbackPrint(); };
    image.src = url;
  }

  function fallbackPrint() {
    var msg = 'تعذّر حفظ الصورة على هذا المتصفح. يمكنك استخدام الطباعة ثم حفظها كـ PDF/صورة.';
    if (window.showToast) { window.showToast(msg, 'error'); }
    else { alert(msg); }
    printReceipt();
  }

  function renderList() {
    var listEl = document.getElementById('receiptsList');
    var emptyEl = document.getElementById('receiptsEmpty');
    if (!listEl) return;
    var items = myReceipts();
    listEl.innerHTML = '';
    if (!items.length) {
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    items.forEach(function (r) {
      var card = document.createElement('article');
      card.className = 'order-item receipt-card';
      card.innerHTML =
        '<div class="order-item-head">' +
          '<span class="order-ref">' + esc(r.receiptId || r.orderRef || '') + '</span>' +
          '<span class="order-date">' + esc(fmtDate(r.createdAt)) + '</span>' +
          '<span class="order-total">' + esc(money(r.total)) + '</span>' +
        '</div>' +
        '<div class="status-chips"><span class="status-chip is-flow">بوليصة محفوظة</span><span class="status-chip">' + esc(statusLabel(r.status)) + '</span></div>' +
        '<div class="order-items">' + esc(r.itemsSummary || (Array.isArray(r.items) ? r.items.map(function(i){return i.name;}).filter(Boolean).join(' • ') : '')) + '</div>' +
        '<div class="order-actions" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">' +
          '<button type="button" class="btn btn-honey btn-sm" data-receipt-open="' + esc(r.id || r.receiptId || r.orderRef) + '"><i class="fa-solid fa-file-invoice"></i> عرض البوليصة</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-receipt-save="' + esc(r.id || r.receiptId || r.orderRef) + '"><i class="fa-solid fa-image"></i> حفظ الصورة في الجهاز</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-receipt-hide="' + esc(r.id || r.receiptId || r.orderRef) + '" title="إخفاء من حسابك"><i class="fa-solid fa-xmark"></i> حذف</button>' +
        '</div>';
      listEl.appendChild(card);
    });

    listEl.onclick = function (e) {
      var btn = e.target.closest('[data-receipt-open],[data-receipt-print],[data-receipt-save],[data-receipt-hide]');
      if (!btn) return;
      var id = btn.getAttribute('data-receipt-open') || btn.getAttribute('data-receipt-print') || btn.getAttribute('data-receipt-save') || btn.getAttribute('data-receipt-hide');
      var receipt = myReceipts(true).find(function (r) { return (r.id || r.receiptId || r.orderRef) === id; }) || myReceipts().find(function (r) { return (r.id || r.receiptId || r.orderRef) === id; });
      if (!receipt) return;
      if (btn.hasAttribute('data-receipt-hide')) { hideReceipt(receipt); return; }
      openModal(receipt);
      if (btn.hasAttribute('data-receipt-save')) setTimeout(saveReceiptImage, 350);
    };
  }

  function wireModal() {
    var close = document.getElementById('receiptCloseBtn');
    var backdrop = document.getElementById('receiptModalBackdrop');
    var saveBtn = document.getElementById('receiptSaveBtn');
    var hideBtn = document.getElementById('receiptHideBtn');
    if (close) close.addEventListener('click', closeModal);
    if (backdrop) backdrop.addEventListener('click', closeModal);
    if (saveBtn) saveBtn.addEventListener('click', saveReceiptImage);
    if (hideBtn) hideBtn.addEventListener('click', function(){ if (currentReceipt) hideReceipt(currentReceipt); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });
  }

  var didAutoOpen = false;
  function autoOpenFromUrl() {
    if (didAutoOpen) return;
    try {
      var params = new URLSearchParams(location.search);
      var wanted = params.get('receipt');
      if (!wanted) return;
      var items = myReceipts();
      var receipt = items.find(function (r) { return (r.id || r.receiptId || r.orderRef) === wanted || r.orderRef === wanted; });
      if (!receipt) {
        try { receipt = JSON.parse(localStorage.getItem('hashemi_last_receipt') || 'null'); } catch (e) { receipt = null; }
      }
      if (receipt) {
        didAutoOpen = true;
        openModal(receipt);
        try {
          var url = new URL(location.href);
          url.searchParams.delete('receipt');
          history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
        } catch (e) {}
      }
    } catch (e) {}
  }

  function wireTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-myorders-tab]'));
    if (!tabs.length) return;
    function activate(which) {
      tabs.forEach(function (t) { t.classList.toggle('is-active', t.getAttribute('data-myorders-tab') === which); });
    }
    tabs.forEach(function (t) {
      t.addEventListener('click', function () {
        var which = t.getAttribute('data-myorders-tab');
        activate(which);
        if (which === 'receipts') {
          var block = document.getElementById('receiptsBlock');
          if (block) block.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
    if (location.hash === '#receiptsBlock' || new URLSearchParams(location.search).get('tab') === 'receipts') {
      activate('receipts');
      setTimeout(function(){ var b=document.getElementById('receiptsBlock'); if(b) b.scrollIntoView({behavior:'smooth',block:'start'}); }, 250);
    }
  }

  function boot() {
    wireModal();
    wireTabs();
    function renderAll() { renderList(); autoOpenFromUrl(); }
    renderAll();
    if (window.STORE_READY && typeof window.STORE_READY.then === 'function') {
      window.STORE_READY.then(function(){ renderAll(); }, function(){ renderAll(); });
    }
    document.addEventListener('admin:applied', function(){ renderAll(); });
    window.addEventListener('orders:cleaned', renderList);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();