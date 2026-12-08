// Cart page: render stored items, quantities and totals.
(function(){
  function boot(){
    var listEl = document.getElementById('cartList');
    if (!listEl) { return; }

    var emptyEl = document.getElementById('cartEmpty');
    var summaryEl = document.getElementById('cartSummary');
    var countEl = document.getElementById('cartItemsCount');
    var subEl = document.getElementById('cartSubtotal');
    var totEl = document.getElementById('cartTotal');
    var clearBtn = document.getElementById('cartClear');

    function money(n) { return window.formatMoney ? window.formatMoney(n) : String(n); }
    function unit(it) { return Number(it.price) || 0; }
    function lineTotal(it) { return unit(it) * (Number(it.qty) || 0); }

    function render() {
        var cart = [];
        try { cart = window.readCart ? window.readCart() : []; } catch(e) { cart = []; }
        if (!Array.isArray(cart) || cart.length === 0) {
          try { var l1 = JSON.parse(localStorage.getItem('app_cart_local')||'[]'); if (Array.isArray(l1) && l1.length) cart = l1; } catch(e) {}
        }
        if (!Array.isArray(cart) || cart.length === 0) {
          try { var l2 = JSON.parse(sessionStorage.getItem('app_cart_checkout_mirror')||'[]'); if (Array.isArray(l2) && l2.length) cart = l2; } catch(e) {}
        }
        if (!Array.isArray(cart)) cart = [];
        listEl.innerHTML = '';
        var subtotal = 0;
        var count = 0;

        cart.forEach(function (it, idx) {
            var line = lineTotal(it);
            subtotal += line;
            count += Number(it.qty) || 0;

            var row = document.createElement('div');
            row.className = 'cart-row';

            var media = document.createElement('div');
            media.className = 'cart-media';
            var img = document.createElement('img');
            img.alt = it.name || 'منتج';
            img.loading = 'lazy';
            // Uploaded admin images are stored as idb:/data: references.
            var cartImage = window.resolveItemImage ? window.resolveItemImage(it) : (it.image || '');
            if (cartImage && window.adminImageResolver) {
                window.adminImageResolver(cartImage, function (url) { if (url) { img.src = url; } });
            } else {
                img.src = cartImage || '';
            }
            media.appendChild(img);

            var info = document.createElement('div');
            info.className = 'cart-info';

            var title = document.createElement('h3');
            title.className = 'cart-title';
            title.textContent = it.name || '';

            var unitEl = document.createElement('span');
            unitEl.className = 'cart-unit';
            if (Number(it.oldPrice) > unit(it)) {
                unitEl.textContent = money(unit(it)) + ' للوحدة (بدلاً من ' + money(it.oldPrice) + ')';
            } else {
                unitEl.textContent = money(unit(it)) + ' للوحدة';
            }

            var controls = document.createElement('div');
            controls.className = 'cart-controls';

            var stepper = document.createElement('div');
            stepper.className = 'qty-stepper';
            var minus = document.createElement('button');
            minus.type = 'button'; minus.className = 'qty-btn'; minus.setAttribute('aria-label', 'تقليل الكمية');
            minus.textContent = '\u2212';
            var val = document.createElement('span');
            val.className = 'qty-val'; val.textContent = String(it.qty);
            var plus = document.createElement('button');
            plus.type = 'button'; plus.className = 'qty-btn'; plus.setAttribute('aria-label', 'زيادة الكمية');
            plus.textContent = '+';
            stepper.appendChild(minus); stepper.appendChild(val); stepper.appendChild(plus);

            var lineEl = document.createElement('span');
            lineEl.className = 'cart-line-total';
            lineEl.textContent = money(line);

            var remove = document.createElement('button');
            remove.type = 'button'; remove.className = 'cart-remove';
            remove.innerHTML = '<i class="fa-solid fa-trash-can"></i> إزالة';

            minus.addEventListener('click', function () { changeQty(idx, -1); });
            plus.addEventListener('click', function () { changeQty(idx, 1); });
            remove.addEventListener('click', function () { removeItem(idx); });

            controls.appendChild(stepper);
            controls.appendChild(lineEl);
            controls.appendChild(remove);

            info.appendChild(title);
            info.appendChild(unitEl);
            info.appendChild(controls);

            row.appendChild(media);
            row.appendChild(info);
            listEl.appendChild(row);
        });

        var has = cart.length > 0;
        var isCheckout = /(^|\/)(checkout)\.html$/i.test(String(window.location.pathname || ''));
        if (!has && isCheckout) {
          var loading = document.createElement('div');
          loading.className = 'cart-loading-note';
          loading.style.padding = '12px 0';
          loading.style.opacity = '.8';
var dbg='';
          try {
            var l1 = JSON.parse(localStorage.getItem('app_cart_local')||'[]');
            var l2 = JSON.parse(sessionStorage.getItem('app_cart_checkout_mirror')||'[]');
            var ss = (window.StoreState && window.StoreState.get) ? window.StoreState.get('app_cart',[]) : null;
            var rc = (window.readCart ? window.readCart() : null);
            dbg = ' [rc='+(Array.isArray(rc)?rc.length:'?')+' local=' + (Array.isArray(l1)?l1.length:'?') + ' mirror=' + (Array.isArray(l2)?l2.length:'?') + ' state=' + (Array.isArray(ss)?ss.length:(ss===null?'null':'?')) + ' wc=' + (typeof window.writeCart) + ']';
          } catch(e) { dbg=' [dbg-err:'+e.message+']'; }
          loading.textContent = 'جاري تحميل السلة...' + dbg;
          listEl.appendChild(loading);
        }

        if (countEl) { countEl.textContent = String(count); }
        if (subEl) { subEl.textContent = money(subtotal); }
        if (totEl) { totEl.textContent = money(subtotal); }
        // تنبيه صفحة إتمام الطلب لإعادة حساب الشحن حسب السلة الجديدة
        try { window.dispatchEvent(new CustomEvent('cart:rendered', { detail: { subtotal: subtotal, count: count } })); } catch (e) { /* متصفح قديم */ }

        if (emptyEl) { emptyEl.hidden = has || isCheckout; }
        if (summaryEl) { summaryEl.hidden = !has && !isCheckout; }
        if (window.updateCartBadge) { window.updateCartBadge(); }
    }

    function changeQty(idx, delta) {
        var cart = window.readCart();
        if (!cart[idx]) { return; }
        var q = (Number(cart[idx].qty) || 1) + delta;
        if (q < 1) { cart.splice(idx, 1); }
        else { cart[idx].qty = Math.min(99, q); }
        window.writeCart(cart);
        render();
    }

    function removeItem(idx) {
        var cart = window.readCart();
        cart.splice(idx, 1);
        window.writeCart(cart);
        render();
    }

    if (clearBtn) {
        clearBtn.addEventListener('click', function () {
            window.writeCart([]);
            render();
            if (window.showToast) { window.showToast('تم إفراغ السلة'); }
        });
    }

    // Debug/test helper: ?carttest=1 seeds a sample cart.
    try {
      if (/[?&]carttest=1/.test(location.search)) {
        const t=[{uid:'t1',key:'adprod-mxaulv37uwvbw',name:'عسل صدر مصري',price:260,qty:1,size:'250 جم',image:''}];
        if (window.writeCart) window.writeCart(t);
        else { localStorage.setItem('app_cart_local', JSON.stringify(t)); sessionStorage.setItem('app_cart_checkout_mirror', JSON.stringify(t)); }
      }
    } catch(e) {}
    // Render immediately (local cache / current memory). Never block checkout form.
    function safeRender() { render(); }
    safeRender();
    if (window.STORE_READY && typeof window.STORE_READY.then === 'function') {
      window.STORE_READY.then(function(){ render(); }, function(){ render(); });
    }
    // Retry briefly for late local/Firebase cart hydration.
    var _cartTries = 0;
    var _cartTimer = setInterval(function(){
      _cartTries++;
      try {
        render();
        var hasNow = (window.readCart() || []).length > 0;
        var isCheckout2 = /(^|\/)(checkout)\.html$/i.test(String(window.location.pathname || ''));
        if (hasNow) { clearInterval(_cartTimer); return; }
        if (isCheckout2 && _cartTries >= 20) {
          clearInterval(_cartTimer);
          var listEl2 = document.getElementById('cartList');
          if (listEl2 && !listEl2.querySelector('.cart-row')) {
            listEl2.innerHTML = '<div style="padding:12px 0;opacity:.85">لم يتم العثور على المنتج في السلة. ارجع اختر المنتج ثم اضغط "إتمام الشراء" مرة أخرى.</div>';
          }
        }
      } catch(e) {}
      if (_cartTries > 20) clearInterval(_cartTimer);
    }, 500);
    // Realtime updates
    window.addEventListener('storage', function (event) {
      if (!event || event.key === 'app_cart' || event.key === null) { render(); }
    });
    if (window.StoreBackend && typeof window.StoreBackend.realtimeSubscribe === 'function') {
      window.StoreBackend.realtimeSubscribe(function () { render(); });
    }
    document.addEventListener('admin:applied', function () { render(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();