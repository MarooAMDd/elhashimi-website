// Shop page: live search suggestions, filtering, sorting, and URL persistence.
document.addEventListener('DOMContentLoaded', function () {
    var grid = document.getElementById('productGrid');
    if (!grid) { return; }

    var cards = Array.prototype.slice.call(grid.querySelectorAll('.product-card:not([data-key="__template__"])'));
    var originalOrder = cards.slice();
    var searchInput = document.getElementById('shopSearch');
    var headerSearch = document.querySelector('.header-search-form input[name="app_q"]');
    var catCache = null;
    function catBoxes() {
        if (!catCache) { catCache = Array.prototype.slice.call(document.querySelectorAll('.filter-cat')); }
        return catCache;
    }
    function refreshCatBoxes() {
        catCache = Array.prototype.slice.call(document.querySelectorAll('.filter-cat'));
        return catCache;
    }

    // Products (and their categories) added in the admin panel are injected
    // into the DOM by admin.js. Re-read the grid and category chips whenever
    // that happens, so filters/search/sort cover them too.
    function syncShopProducts() {
        if (window.adminAllProducts) {
            var scope = null;
            Array.prototype.forEach.call(document.querySelectorAll('.filter-group'), function (group) {
                var label = group.querySelector('.filter-label');
                if (label && label.textContent.trim() === 'النوع') { scope = group.querySelector('.filter-chips'); }
            });
            if (scope) {
                var known = catBoxes().map(function (box) { return box.value; });
                var seen = {};
                window.adminAllProducts().forEach(function (p) {
                    var cat = p.category || '';
                    if (!cat || seen[cat] || known.indexOf(cat) !== -1) { return; }
                    seen[cat] = true;
                    var label = document.createElement('label');
                    label.className = 'chip';
                    var input = document.createElement('input');
                    input.type = 'checkbox';
                    input.className = 'filter-cat';
                    input.value = cat;
                    var text = document.createElement('span');
                    text.textContent = cat;
                    label.appendChild(input);
                    label.appendChild(text);
                    scope.appendChild(label);
                });
            }
            refreshCatBoxes();
        }
        cards = Array.prototype.slice.call(grid.querySelectorAll('.product-card:not([data-key="__template__"])'));
        originalOrder = cards.slice();
    }
    syncShopProducts();

    var flagBoxes = Array.prototype.slice.call(document.querySelectorAll('.filter-flag'));
    var priceMin = document.getElementById('priceMin');
    var priceMax = document.getElementById('priceMax');
    var sortSelect = document.getElementById('shopSort');
    var countEl = document.getElementById('shopCount');
    var emptyEl = document.getElementById('shopEmpty');
    var filters = document.getElementById('filters');
    var filtersToggle = document.getElementById('filtersToggle');

    // Restore filters from a shared link (header search submits ?app_q=...).
    var params = new URLSearchParams(window.location.search);
    var q = params.get('app_q') || '';
    if (searchInput) { searchInput.value = q; }
    if (headerSearch) { headerSearch.value = q; }
    var wantedCats = params.getAll('app_cat');
    catBoxes().forEach(function (box) {
        if (wantedCats.indexOf(box.value) !== -1) { box.checked = true; }
    });
    var wantedFlags = params.getAll('app_flag').join(',').split(',').filter(Boolean);
    flagBoxes.forEach(function (box) {
        if (wantedFlags.indexOf(box.value) !== -1) { box.checked = true; }
    });
    if (priceMin && params.get('app_min')) { priceMin.value = params.get('app_min'); }
    if (priceMax && params.get('app_max')) { priceMax.value = params.get('app_max'); }
    if (sortSelect && params.get('app_sort')) { sortSelect.value = params.get('app_sort'); }

    function activeCats() {
        return catBoxes().filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
    }
    function activeFlags() {
        return flagBoxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
    }
    function flagOn(card, key) {
        if (key === 'sale') { return card.getAttribute('data-onsale') === '1'; }
        if (key === 'new') { return card.getAttribute('data-new') === '1'; }
        if (key === 'best') { return card.getAttribute('data-best') === '1'; }
        if (key === 'featured') { return card.getAttribute('data-featured') === '1'; }
        return true;
    }

    function apply() {
        var term = searchInput ? searchInput.value.trim().toLowerCase() : '';
        var min = priceMin && priceMin.value !== '' ? Number(priceMin.value) : 0;
        var max = priceMax && priceMax.value !== '' ? Number(priceMax.value) : Infinity;
        var cats = activeCats();
        var flags = activeFlags();
        var shown = 0;

        cards.forEach(function (card) {
            // An admin-hidden product stays hidden no matter which filter is on.
            if (card.getAttribute('data-admin-hidden') === '1') {
                card.hidden = true;
                return;
            }
            var name = (card.getAttribute('data-name') || '').toLowerCase();
            var category = card.getAttribute('data-category') || '';
            var price = Number(card.getAttribute('data-price')) || 0;
            var ok = true;
            if (term && name.indexOf(term) === -1) { ok = false; }
            if (cats.length && cats.indexOf(category) === -1) { ok = false; }
            if (price < min || price > max) { ok = false; }
            if (ok && flags.length) {
                for (var i = 0; i < flags.length; i++) {
                    if (!flagOn(card, flags[i])) { ok = false; break; }
                }
            }
            card.hidden = !ok;
            if (ok) { shown++; }
        });

        if (countEl) { countEl.textContent = String(shown); }
        if (emptyEl) { emptyEl.hidden = shown !== 0; }
    }

    // Keep the current view shareable and reloadable without extra requests.
    var urlTimer = null;
    function updateUrl() {
        if (urlTimer) { clearTimeout(urlTimer); }
        urlTimer = setTimeout(function () {
            var next = new URLSearchParams();
            var term = searchInput ? searchInput.value.trim() : '';
            if (term) { next.set('app_q', term); }
            activeCats().forEach(function (value) { next.append('app_cat', value); });
            activeFlags().forEach(function (value) { next.append('app_flag', value); });
            if (priceMin && priceMin.value) { next.set('app_min', priceMin.value); }
            if (priceMax && priceMax.value) { next.set('app_max', priceMax.value); }
            if (sortSelect && sortSelect.value && sortSelect.value !== 'featured') {
                next.set('app_sort', sortSelect.value);
            }
            var query = next.toString();
            var url = window.location.pathname + (query ? '?' + query : '') + window.location.hash;
            if (window.history && window.history.replaceState) { window.history.replaceState(null, '', url); }
        }, 250);
    }

    // Coalesce rapid typing into one DOM pass per frame.
    var applyQueued = false;
    function scheduleApply() {
        if (applyQueued) { return; }
        applyQueued = true;
        window.requestAnimationFrame(function () {
            applyQueued = false;
            apply();
            updateUrl();
        });
    }

    function sortCards() {
        var mode = sortSelect ? sortSelect.value : 'featured';
        if (mode === 'featured') {
            originalOrder.forEach(function (card) { grid.appendChild(card); });
            return;
        }
        var sorted = cards.slice().sort(function (a, b) {
            if (mode === 'price-asc') { return (Number(a.getAttribute('data-price')) || 0) - (Number(b.getAttribute('data-price')) || 0); }
            if (mode === 'price-desc') { return (Number(b.getAttribute('data-price')) || 0) - (Number(a.getAttribute('data-price')) || 0); }
            if (mode === 'rating') { return (Number(b.getAttribute('data-rating')) || 0) - (Number(a.getAttribute('data-rating')) || 0); }
            if (mode === 'name') { return (a.getAttribute('data-name') || '').localeCompare(b.getAttribute('data-name') || '', 'ar'); }
            return 0;
        });
        sorted.forEach(function (card) { grid.appendChild(card); });
    }

    /* ---------- Live suggestions in the sidebar search ---------- */
    var suggest = null;
    if (searchInput && searchInput.parentNode) {
        var wrap = document.createElement('div');
        wrap.className = 'shop-search-wrap';
        searchInput.parentNode.insertBefore(wrap, searchInput);
        wrap.appendChild(searchInput);
        suggest = document.createElement('div');
        suggest.className = 'shop-suggest';
        suggest.setAttribute('role', 'listbox');
        suggest.hidden = true;
        wrap.appendChild(suggest);
    }
    function hideSuggest() { if (suggest) { suggest.hidden = true; suggest.innerHTML = ''; } }
    function showSuggest() {
        if (!suggest || !searchInput) { return; }
        var term = searchInput.value.trim().toLowerCase();
        if (!term) { hideSuggest(); return; }
        var names = [];
        cards.forEach(function (card) {
            if (card.getAttribute('data-admin-hidden') === '1') { return; }
            var name = card.getAttribute('data-name') || '';
            if (name.toLowerCase().indexOf(term) !== -1 && names.indexOf(name) === -1) { names.push(name); }
        });
        if (!names.length) { hideSuggest(); return; }
        suggest.innerHTML = '';
        names.slice(0, 6).forEach(function (name) {
            var option = document.createElement('button');
            option.type = 'button';
            option.className = 'shop-suggest-item';
            option.setAttribute('role', 'option');
            option.textContent = name;
            option.addEventListener('click', function () {
                searchInput.value = name;
                if (headerSearch) { headerSearch.value = name; }
                hideSuggest();
                scheduleApply();
            });
            suggest.appendChild(option);
        });
        suggest.hidden = false;
    }

    if (searchInput) {
        searchInput.addEventListener('input', function () { showSuggest(); scheduleApply(); });
        searchInput.addEventListener('focus', showSuggest);
        searchInput.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') { hideSuggest(); }
            if (e.key === 'Enter') { e.preventDefault(); hideSuggest(); scheduleApply(); }
        });
    }
    if (headerSearch) {
        headerSearch.addEventListener('input', function () {
            if (searchInput) { searchInput.value = headerSearch.value; }
            scheduleApply();
        });
    }
    document.addEventListener('click', function (e) {
        if (suggest && searchInput && !searchInput.parentNode.contains(e.target)) { hideSuggest(); }
    });

    document.addEventListener('change', function (e) {
        if (e.target && e.target.classList && e.target.classList.contains('filter-cat')) { scheduleApply(); }
    });
    flagBoxes.forEach(function (b) { b.addEventListener('change', scheduleApply); });
    if (priceMin) { priceMin.addEventListener('input', scheduleApply); }
    if (priceMax) { priceMax.addEventListener('input', scheduleApply); }
    if (sortSelect) {
        sortSelect.addEventListener('change', function () {
            sortCards(); apply(); updateUrl();
        });
    }

    function reset() {
        if (searchInput) { searchInput.value = ''; }
        if (headerSearch) { headerSearch.value = ''; }
        catBoxes().forEach(function (b) { b.checked = false; });
        flagBoxes.forEach(function (b) { b.checked = false; });
        if (priceMin) { priceMin.value = ''; }
        if (priceMax) { priceMax.value = ''; }
        if (sortSelect) { sortSelect.value = 'featured'; }
        sortCards();
        hideSuggest();
        apply();
        if (window.history && window.history.replaceState) {
            window.history.replaceState(null, '', window.location.pathname + window.location.hash);
        }
    }
    document.querySelectorAll('.js-reset').forEach(function (b) { b.addEventListener('click', reset); });

    // Admin edits can add/remove categories and flags at runtime.
    document.addEventListener('admin:applied', function () {
        syncShopProducts();
        var fresh = new URLSearchParams(window.location.search);
        var cats = fresh.getAll('app_cat');
        catBoxes().forEach(function (box) { box.checked = cats.indexOf(box.value) !== -1; });
        sortCards();
        apply();
    });
    document.addEventListener('store:products-rendered', function () {
        syncShopProducts();
        sortCards();
        apply();
    });

    if (filtersToggle && filters) {
        filtersToggle.addEventListener('click', function () {
            var open = filters.classList.toggle('is-open');
            filtersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    }

    sortCards();
    apply();
});
