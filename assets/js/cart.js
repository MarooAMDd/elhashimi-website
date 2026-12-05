// Cart page: render stored items, quantities and totals.
document.addEventListener('DOMContentLoaded', function () {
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
        var cart = window.readCart();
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
            if (it.image && window.adminImageResolver) {
                window.adminImageResolver(it.image, function (url) { if (url) { img.src = url; } });
            } else {
                img.src = it.image || '';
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

        if (countEl) { countEl.textContent = String(count); }
        if (subEl) { subEl.textContent = money(subtotal); }
        if (totEl) { totEl.textContent = money(subtotal); }

        var has = cart.length > 0;
        if (emptyEl) { emptyEl.hidden = has; }
        if (summaryEl) { summaryEl.hidden = !has; }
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

    // Wait for the first Firebase snapshot before deciding the cart is empty.
    // Otherwise checkout.html hides the form on first paint and users can't
    // enter their details even though the cart exists in the session.
    var renderedOnce = false;
    function safeRender() { renderedOnce = true; render(); }
    if (window.STORE_READY && typeof window.STORE_READY.then === 'function') {
      window.STORE_READY.then(safeRender, safeRender);
    } else {
      safeRender();
    }

    // Realtime Database snapshots can arrive after this first paint. Without a
    // listener, checkout.html keeps cartSummary hidden and the customer-details
    // form (name/phone/address + both send buttons) never appears.
    window.addEventListener('storage', function (event) {
      if (!event || event.key === 'app_cart' || event.key === null) { render(); }
    });
    if (window.StoreBackend && typeof window.StoreBackend.realtimeSubscribe === 'function') {
      window.StoreBackend.realtimeSubscribe(function () { render(); });
    }
    document.addEventListener('admin:applied', function () { render(); });
});