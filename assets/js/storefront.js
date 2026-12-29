/*
 * Storefront upgrades (no backend required):
 *  - smart search suggestions in the header
 *  - cart side drawer with quantity controls and instant WhatsApp checkout
 *  - keeps working with hidden/admin-edited products and idb:/data: images
 */
(function (global, doc) {
  'use strict';

  var SEARCH_LIMIT = 6;

  function settings() {
    return (global.StoreState && global.StoreState.get('app_admin_settings', {})) || {};
  }
  function waNumber() {
    var value = String(settings().whatsapp || '201131327167').replace(/\D/g, '');
    return value || '201131327167';
  }
  function money(n) {
    return String(global.formatMoney ? global.formatMoney(Number(n) || 0) : (Number(n) || 0)).replace(/\.00\b/, '');
  }
  function lineTotal(item) { return (Number(item.price) || 0) * (Number(item.qty) || 0); }
  function cleanRef(ref) { return String(ref || '').replace(/^(?:\.\.\/|\.\/)+/, ''); }
  // Store data uses root-relative paths, so product pages need ../ prefixed.
  function resolve(ref) {
    ref = cleanRef(ref);
    if (!ref || /^(?:https?:|mailto:|tel:|#|idb:|data:|\.\.\/)/i.test(ref)) { return ref; }
    return /(?:^|\/)shop\//.test(global.location.pathname) ? '../' + ref : ref;
  }
  function isCustom(ref) {
    return global.adminIsUploadedRef
      ? global.adminIsUploadedRef(ref)
      : /^(?:idb:|data:)/i.test(String(ref || ''));
  }

  function productImage(ref, img) {
    ref = resolve(ref);
    // Empty refs and the 1x1 placeholder must never be painted as the final
    // image; callers pass resolveItemImage(item) so basket rows fall back to
    // the product photo when a package has none of its own.
    if (!ref || ref === 'data:image/gif;base64,R0lGODlhAQABAAAAACw=') { img.removeAttribute('src'); return; }
    if (isCustom(ref)) {
      img.removeAttribute('srcset');
      img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    }
    if (global.adminImageResolver) {
      global.adminImageResolver(ref, function (url) { if (url) { img.src = url; } });
    } else {
      if (!isCustom(ref)) { img.removeAttribute('srcset'); }
      img.src = ref;
    }
  }

  /* ---------- Smart search ---------- */
  function initSearch() {
    var form = doc.querySelector('.header-search-form');
    var input = form && form.querySelector('input[type="search"], input[name="app_q"]');
    if (!form || !input) { return; }

    var list = doc.createElement('div');
    list.className = 'search-suggest';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    form.appendChild(list);

    function matches() {
      var term = input.value.trim().toLowerCase();
      var products = global.adminAllProducts
        ? global.adminAllProducts()
        : ((global.STORE_DATA && global.STORE_DATA.products) || []);
      if (!term || !products.length) { return []; }
      return products.filter(function (p) {
        if (p.hidden) { return false; }
        return String(p.name || '').toLowerCase().indexOf(term) !== -1 ||
          String(p.category || '').toLowerCase().indexOf(term) !== -1;
      }).slice(0, SEARCH_LIMIT);
    }

    function close() { list.hidden = true; list.innerHTML = ''; }

    function open() {
      var items = matches();
      if (!items.length) { close(); return; }
      list.innerHTML = items.map(function (p) {
        var name = String(p.name || '').replace(/[&<>"']/g, function (c) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
        var image = resolve(p.image || '');
        return '<a class="search-suggest-item" role="option" href="' + String(resolve(p.url || '')).replace(/"/g, '%22') + '" ' +
          'data-image="' + image.replace(/"/g, '%22') + '">' +
          '<span class="search-suggest-thumb"><img alt="" loading="lazy"></span>' +
          '<span class="search-suggest-name">' + name + '</span>' +
          '<i class="fa-solid fa-arrow-left"></i></a>';
      }).join('');
      Array.prototype.forEach.call(list.querySelectorAll('.search-suggest-item'), function (a) {
        var img = a.querySelector('img');
        productImage(a.getAttribute('data-image'), img);
      });
      list.hidden = false;
    }

    input.addEventListener('input', open);
    input.addEventListener('focus', open);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { close(); }
    });
    form.addEventListener('submit', close);
    doc.addEventListener('click', function (e) {
      if (!form.contains(e.target)) { close(); }
    });
  }

  /* ---------- Cart drawer ---------- */
  function initCartDrawer() {
    if (doc.getElementById('cartDrawer')) { return; }

    var overlay = doc.createElement('div');
    overlay.className = 'cart-drawer-overlay';
    overlay.id = 'cartDrawerOverlay';
    overlay.hidden = true;

    var drawer = doc.createElement('aside');
    drawer.className = 'cart-drawer';
    drawer.id = 'cartDrawer';
    drawer.setAttribute('aria-label', 'سلة التسوق');
    drawer.setAttribute('aria-hidden', 'true');
    drawer.innerHTML =
      '<div class="cart-drawer-head"><h2>سلة التسوق <span id="cdCount">(0)</span></h2>' +
      '<button type="button" class="icon-btn" id="cdClose" aria-label="إغلاق السلة"><i class="fa-solid fa-xmark"></i></button></div>' +
      '<div class="cart-drawer-items" id="cdItems"></div>' +
      '<div class="cart-drawer-foot" id="cdFoot" hidden>' +
      '<div class="cart-drawer-total"><span>الإجمالي</span><strong id="cdTotal">0</strong></div>' +
      '<button type="button" class="btn btn-olive btn-lg btn-block" id="cdCheckout"><i class="fa-solid fa-paper-plane"></i> إتمام الطلب</button>' +
      '<button type="button" class="btn btn-outline btn-block" id="cdClear"><i class="fa-solid fa-trash-can"></i> إفراغ السلة</button>' +
      '<p class="cart-drawer-note">ستنتقل إلى صفحة إتمام الطلب لتكتب بياناتك وتختار المنصة أو واتساب. الدفع عند الاستلام.</p>' +
      '</div>';

    doc.body.appendChild(overlay);
    doc.body.appendChild(drawer);

    var itemsEl = drawer.querySelector('#cdItems');
    var footEl = drawer.querySelector('#cdFoot');
    var countEl = drawer.querySelector('#cdCount');
    var totalEl = drawer.querySelector('#cdTotal');

    function open() {
      render();
      drawer.classList.add('is-open');
      overlay.hidden = false;
      drawer.setAttribute('aria-hidden', 'false');
      doc.body.style.overflow = 'hidden';
    }
    function close() {
      drawer.classList.remove('is-open');
      overlay.hidden = true;
      drawer.setAttribute('aria-hidden', 'true');
      doc.body.style.overflow = '';
    }
    global.openCartDrawer = open;
    global.closeCartDrawer = close;

    function render() {
      var cart = global.readCart ? global.readCart() : [];
      itemsEl.innerHTML = '';
      var count = 0;
      var total = 0;
      cart.forEach(function (item, index) {
        var qty = Number(item.qty) || 1;
        count += qty;
        total += lineTotal(item);
        var row = doc.createElement('div');
        row.className = 'cd-row';
        row.innerHTML =
          '<div class="cd-media"><img alt="" loading="lazy"></div>' +
          '<div class="cd-info">' +
          '<strong class="cd-name"></strong>' +
          '<span class="cd-unit"></span>' +
          '<div class="cd-controls">' +
          '<span class="qty-stepper">' +
          '<button type="button" class="qty-btn cd-minus" aria-label="تقليل الكمية">−</button>' +
          '<span class="qty-val">' + qty + '</span>' +
          '<button type="button" class="qty-btn cd-plus" aria-label="زيادة الكمية">+</button>' +
          '</span>' +
          '<strong class="cd-line">' + money(lineTotal(item)) + '</strong>' +
          '<button type="button" class="cd-remove" aria-label="إزالة"><i class="fa-solid fa-trash-can"></i></button>' +
          '</div></div>';
        row.querySelector('.cd-name').textContent = item.name || 'منتج';
        row.querySelector('.cd-unit').textContent = money(item.price) + ' للوحدة';
        productImage(global.resolveItemImage ? global.resolveItemImage(item) : item.image, row.querySelector('.cd-media img'));
        row.querySelector('.cd-minus').addEventListener('click', function () { changeQty(index, -1); });
        row.querySelector('.cd-plus').addEventListener('click', function () { changeQty(index, 1); });
        row.querySelector('.cd-remove').addEventListener('click', function () { remove(index); });
        itemsEl.appendChild(row);
      });
      countEl.textContent = '(' + count + ')';
      totalEl.textContent = money(total);
      if (global.updateCartBadge) { global.updateCartBadge(); }
      if (!cart.length) {
        itemsEl.innerHTML = '<div class="cd-empty"><i class="fa-solid fa-basket-shopping"></i>' +
          '<h3>سلتك فارغة</h3><p>أضف منتجاتك المفضلة من المتجر.</p>' +
          '<a href="shop.html" class="btn btn-honey btn-sm">تصفّح المتجر</a></div>';
      }
      footEl.hidden = !cart.length;
    }

    function changeQty(index, delta) {
      var cart = global.readCart();
      if (!cart[index]) { return; }
      var qty = (Number(cart[index].qty) || 1) + delta;
      if (qty < 1) { cart.splice(index, 1); }
      else { cart[index].qty = Math.min(99, qty); }
      global.writeCart(cart);
      render();
    }
    function remove(index) {
      var cart = global.readCart();
      cart.splice(index, 1);
      global.writeCart(cart);
      render();
    }

    doc.addEventListener('click', function (e) {
      var toggle = e.target.closest('[data-cart-toggle]');
      var link = e.target.closest('a[href="cart.html"], a[href="../cart.html"]');
      // Only the header/cart buttons open the drawer. "إتمام الطلب" links must
      // still navigate to the full checkout page.
      var isCheckoutLink = link && /إتمام|واتساب|checkout/i.test(link.textContent + ' ' + link.className);
      if (toggle && !e.target.closest('.cart-drawer')) {
        e.preventDefault();
        open();
      } else if (link && !isCheckoutLink && !e.target.closest('.cart-drawer')) {
        e.preventDefault();
        open();
      }
    });
    drawer.querySelector('#cdClose').addEventListener('click', close);
    overlay.addEventListener('click', close);
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { close(); }
    });

    drawer.querySelector('#cdClear').addEventListener('click', function () {
      global.writeCart([]);
      render();
      if (global.showToast) { global.showToast('تم إفراغ السلة'); }
    });

    // Realtime Database can deliver the basket after the drawer has already opened.
    // Repaint on cart changes so it never stays stuck on "سلتك فارغة".
    window.addEventListener('storage', function (event) {
      if (!event || event.key === 'app_cart' || event.key === null) { render(); }
    });
    if (global.StoreBackend && typeof global.StoreBackend.realtimeSubscribe === 'function') {
      global.StoreBackend.realtimeSubscribe(function () { render(); });
    }

    drawer.querySelector('#cdCheckout').addEventListener('click', function () {
      var cart = global.readCart();
      if (!cart.length) { return; }
      close();
      goCheckout();
    });
  }

  // Wait for Realtime Database writes before leaving the page. Navigating immediately
  // used to open checkout.html with an empty cart and hide the order form.
  function goPage(target) {
    if (global.StoreBackend && global.StoreBackend.handoffUrl) {
      target = global.StoreBackend.handoffUrl(target);
    }
    // Cart is local-first; navigate immediately.
    try {
      if (global.StoreBackend && global.StoreBackend.enabled() && global.StoreBackend.flush) {
        global.StoreBackend.flush().catch(function(){});
      }
    } catch (e) {}
    global.location.href = target;
  }

  function goCheckout() { goPage(resolve('checkout.html')); }

  // Any "إتمام الطلب" link waits for the basket write as well. This covers the
  // cart page button, the drawer/header links and the footer link.
  function initCheckoutLinks() {
    doc.addEventListener('click', function (event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) { return; }
      var link = event.target.closest && event.target.closest('a[href]');
      if (!link) { return; }
      var href = String(link.getAttribute('href') || '');
      var isCheckout = /(?:^|\/)checkout\.html$/i.test(href);
      var isCart = /(?:^|\/)cart\.html$/i.test(href);
      if (!isCheckout && !isCart) { return; }
      if (link.target && link.target !== '_self') { return; }
      event.preventDefault();
      if (isCart) { goPage(resolve('cart.html')); } else { goCheckout(); }
    });
  }

  // Static WhatsApp links follow the admin setting and update live on edits.
  function refreshWhatsappLinks() {
    var href = 'https://wa.me/' + waNumber();
    Array.prototype.forEach.call(doc.querySelectorAll('a[href^="https://wa.me/"]'), function (a) {
      a.href = href;
    });
  }

  /* ---------- Buyer guidance window ----------
   * Shown once at the three steps that matter: product, cart and checkout.
   * A small button reopens it whenever the customer needs it.
   */
  var GUIDES = {
    product: {
      title: 'دليل اختيار المنتج',
      intro: 'قبل إضافة المنتج إلى السلة:',
      steps: [
        'تصفّح الصور واقرأ الوصف والمواصفات جيداً.',
        'اختر العبوة والسعر المناسبين من «العبوات والأسعار».',
        'اضغط «أضف إلى السلة»، ثم انتقل إلى «إتمام الطلب».'
      ],
      note: 'الأسعار بالجنيه المصري، والدفع عند الاستلام.'
    },
    cart: {
      title: 'دليل مراجعة السلة',
      intro: 'قبل ما تكمل الطلب:',
      steps: [
        'راجع الأصناف والكميات وعدّل أي كمية من السلة.',
        'احذف أي صنف غير مطلوب قبل الانتقال.',
        'اضغط «إتمام الطلب» لإدخال بيانات التوصيل.'
      ],
      note: 'المفضلة محفوظة على جهازك، والسلة تبقى كما تركتها.'
    },
    checkout: {
      title: 'دليل إتمام الطلب',
      intro: 'الخطوات المهمة قبل الإرسال:',
      steps: [
        'اكتب الاسم ورقم الهاتف بدقة ليتواصل معك المندوب.',
        'اكتب العنوان بالتفصيل: اسم الشارع، رقم الشقة، وعلامة مميزة قريبة.',
        'أضف أي ملاحظة مهمة للتوصيل، وراجع الإجمالي.',
        'اختار «متابعة الطلب على الموقع» أو «إرسال على واتساب»، وسترى حالة الطلب بعد موافقة الإدارة.'
      ],
      note: 'الدفع عند الاستلام؛ لا توجد بوابة دفع إلكتروني حالياً.'
    }
  };

  function currentGuide() {
    var path = String(global.location.pathname || '').toLowerCase();
    if (/(^|\/)shop\//.test(path)) { return 'product'; }
    if (/cart\.html$/.test(path)) { return 'cart'; }
    if (/checkout\.html$/.test(path)) { return 'checkout'; }
    return '';
  }

  function initBuyerGuide() {
    var step = currentGuide();
    if (!step || !GUIDES[step]) { return; }
    var guide = GUIDES[step];
    var flag = 'app_guide_' + step;

    var modal = doc.createElement('div');
    modal.className = 'buy-guide';
    modal.id = 'buyGuide';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'buyGuideTitle');
    modal.hidden = true;
    modal.innerHTML =
      '<div class="buy-guide-card">' +
      '<button class="buy-guide-close" type="button" aria-label="إغلاق دليل الشراء"><i class="fa-solid fa-xmark"></i></button>' +
      '<span class="buy-guide-kicker"><i class="fa-solid fa-circle-info"></i> إرشادات الشراء</span>' +
      '<h2 id="buyGuideTitle">' + guide.title + '</h2>' +
      '<p class="buy-guide-intro">' + guide.intro + '</p>' +
      '<ol class="buy-guide-steps">' + guide.steps.map(function (text) {
        return '<li><i class="fa-solid fa-check"></i><span>' + text + '</span></li>';
      }).join('') + '</ol>' +
      '<p class="buy-guide-note">' + guide.note + '</p>' +
      '<button class="btn btn-honey buy-guide-ok" type="button">فهمت، متابعة</button>' +
      '</div>';

    var fab = doc.createElement('button');
    fab.className = 'buy-guide-fab';
    fab.type = 'button';
    fab.innerHTML = '<i class="fa-solid fa-circle-info"></i><span>دليل الشراء</span>';

    function close() {
      modal.hidden = true;
      doc.body.classList.remove('buy-guide-open');
      if (global.StoreState) { global.StoreState.set(flag, '1'); }
    }
    function open() {
      modal.hidden = false;
      doc.body.classList.add('buy-guide-open');
    }

    modal.querySelector('.buy-guide-close').addEventListener('click', close);
    modal.querySelector('.buy-guide-ok').addEventListener('click', close);
    modal.addEventListener('click', function (event) { if (event.target === modal) { close(); } });
    doc.addEventListener('keydown', function (event) { if (event.key === 'Escape' && !modal.hidden) { close(); } });
    fab.addEventListener('click', open);

    doc.body.appendChild(fab);
    doc.body.appendChild(modal);

    var seen = false;
    seen = !!(global.StoreState && global.StoreState.get(flag, ''));
    // Auto-open once per shopping session: if the customer already saw any
    // step's guide (product/cart/checkout), don't pop up again on the next page.
    var seenAny = ['product', 'cart', 'checkout'].some(function (name) {
      return !!(global.StoreState && global.StoreState.get('app_guide_' + name, ''));
    });
    if (!seen && !seenAny) { global.setTimeout(open, 1100); }
  }

  function init() {
    initSearch();
    initCartDrawer();
    initCheckoutLinks();
    refreshWhatsappLinks();
    initBuyerGuide();
    doc.addEventListener('admin:applied', refreshWhatsappLinks);
    doc.addEventListener('storage', refreshWhatsappLinks);
  }
  if (doc.readyState === 'loading') { doc.addEventListener('DOMContentLoaded', init); }
  else { init(); }
})(window, document);
