// Product comments display and submission handling.
// Reviews are stored locally (same key as the admin panel) so submitting a
// comment works offline and shows up immediately everywhere on the site.
document.addEventListener('DOMContentLoaded', function () {
    var detail = document.getElementById('productDetail');
    var listEl = document.getElementById('commentList');
    var form = document.getElementById('commentForm');
    var marquee = document.getElementById('commentMarquee');
    var track = document.getElementById('commentMarqueeTrack');
    var homeReviews = document.getElementById('reviews');

    if (!listEl && !track && !form && !homeReviews) { return; }

    var store = window.StoreComments || {
        key: 'app_admin_comments',
        list: function () {
            var value = window.StoreState ? window.StoreState.get('app_admin_comments', []) : [];
            return Array.isArray(value) ? value : [];
        }
    };

    var productKey = detail ? (detail.getAttribute('data-product-key') || '') : '';
    var productName = detail ? (detail.getAttribute('data-product-name') || '') : '';
    var productURL = detail ? (detail.getAttribute('data-product-url') || '') : '';

    function starsHtml(n) {
        var v = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
        var out = '';
        for (var i = 0; i < 5; i++) {
            out += '<i class="' + (i < v ? 'fa-solid fa-star' : 'fa-regular fa-star') + '"></i>';
        }
        return out;
    }

    function normalize(c) {
        return {
            key: c.id,
            created_at: c.date || '',
            data: {
                name: c.name || 'عميل',
                comment: c.text || c.comment || '',
                rating: c.rating || 5,
                productKey: c.productKey || '',
                productName: c.productName || c.product || '',
                productURL: c.productURL || '',
                hidden: c.approved === false,
                reported: !!c.reported,
                reportCount: Number(c.reportCount) || 0
            }
        };
    }

    function loadAll() {
        return store.list().map(normalize);
    }

    function visible(list) {
        return list.filter(function (c) { return !c.data.hidden; });
    }

    function commentCard(c) {
        var card = document.createElement('article');
        card.className = 'comment-card';

        var head = document.createElement('div');
        head.className = 'comment-head';

        var avatar = document.createElement('span');
        avatar.className = 'comment-avatar';
        avatar.textContent = (c.data.name || 'ع').trim().charAt(0);

        var meta = document.createElement('div');
        meta.className = 'comment-meta';
        var nameEl = document.createElement('strong');
        nameEl.textContent = c.data.name || 'عميل';
        var stars = document.createElement('span');
        stars.className = 'comment-stars';
        stars.innerHTML = starsHtml(c.data.rating);
        meta.appendChild(nameEl);
        meta.appendChild(stars);

        head.appendChild(avatar);
        head.appendChild(meta);

        var body = document.createElement('p');
        body.className = 'comment-text';
        body.textContent = c.data.comment || '';

        card.appendChild(head);
        card.appendChild(body);

        if (c.created_at) {
            var date = document.createElement('span');
            date.className = 'comment-date';
            date.textContent = String(c.created_at).slice(0, 10);
            card.appendChild(date);
        }

        var report = document.createElement('button');
        report.type = 'button';
        report.className = 'comment-report';
        report.innerHTML = '<i class="fa-regular fa-flag"></i> إبلاغ';
        report.addEventListener('click', function () {
            if (c.data.reported) { return; }
            report.disabled = true;
            var ok = false;
            if (store.update) {
                ok = store.update(c.key, {
                    reported: true,
                    reportCount: (Number(c.data.reportCount) || 0) + 1
                });
            }
            if (!ok) { report.disabled = false; return; }
            report.innerHTML = '<i class="fa-solid fa-flag"></i> تم الإبلاغ';
            if (window.showToast) { window.showToast('شكرًا لك، تم إبلاغ الإدارة'); }
        });
        card.appendChild(report);

        return card;
    }

    function renderList(all) {
        if (!listEl) { return; }
        var mine = all.filter(function (c) { return c.data.productKey === productKey; });
        var emptyEl = document.getElementById('commentEmpty');
        listEl.innerHTML = '';
        if (!mine.length) {
            if (emptyEl) { emptyEl.classList.remove('is-hidden'); }
            return;
        }
        if (emptyEl) { emptyEl.classList.add('is-hidden'); }
        mine.forEach(function (c) { listEl.appendChild(commentCard(c)); });
    }

    function renderMarquee(all) {
        if (!track || !marquee) { return; }
        var items = all.slice(0, 10);
        if (!items.length) { return; }
        var reps = Math.max(2, Math.ceil(16 / items.length));
        if (reps % 2 !== 0) { reps++; }
        track.innerHTML = '';
        for (var r = 0; r < reps; r++) {
            items.forEach(function (c) {
                var span = document.createElement('span');
                span.className = 'comment-marquee-item';
                if (r > 0) { span.setAttribute('aria-hidden', 'true'); }

                var star = document.createElement('i');
                star.className = 'fa-solid fa-star';

                var text = document.createElement('span');
                text.textContent = '«' + (c.data.comment || '') + '»';

                var author = document.createElement('strong');
                author.textContent = '— ' + (c.data.name || 'عميل');

                span.appendChild(star);
                span.appendChild(text);
                span.appendChild(author);
                track.appendChild(span);
            });
        }
        marquee.classList.remove('is-hidden');
    }

    // Homepage "آراء عملائنا" section has no static cards: fill it from the
    // same approved reviews so a new comment appears there too.
    function renderHomeReviews(all) {
        if (!homeReviews || listEl || form) { return; }
        var container = homeReviews.querySelector('.container') || homeReviews;
        Array.prototype.forEach.call(container.querySelectorAll('.user-reviews'), function (old) {
            old.parentNode.removeChild(old);
        });
        var shown = visible(all).slice(0, 12);
        var empty = container.querySelector('.empty-state');
        if (!shown.length) {
            if (empty) { empty.style.display = ''; }
            return;
        }
        if (empty) { empty.style.display = 'none'; }

        var total = shown.reduce(function (sum, c) { return sum + (Number(c.data.rating) || 0); }, 0);
        var avg = Math.round((total / shown.length) * 10) / 10;
        var summary = document.createElement('div');
        summary.className = 'reviews-summary user-reviews';
        summary.innerHTML = '<div class="reviews-score"><strong>' + avg + '</strong>' +
            '<span class="reviews-stars">' + starsHtml(avg) + '</span>' +
            '<small>' + shown.length + ' تقييم من عملائنا</small></div>';

        var grid = document.createElement('div');
        grid.className = 'reviews-grid user-reviews';
        shown.forEach(function (c) { grid.appendChild(commentCard(c)); });
        container.appendChild(summary);
        container.appendChild(grid);
    }

    function refresh() {
        var all = loadAll();
        var shown = visible(all);
        renderList(shown);
        renderMarquee(shown);
        renderHomeReviews(all);
    }

    var rating = 5;
    var starBtns = Array.prototype.slice.call(document.querySelectorAll('.rating-star'));
    function paintStars() {
        starBtns.forEach(function (b) {
            var v = Number(b.getAttribute('data-value')) || 0;
            var icon = b.querySelector('i');
            if (icon) { icon.className = v <= rating ? 'fa-solid fa-star' : 'fa-regular fa-star'; }
            b.classList.toggle('is-on', v <= rating);
        });
    }
    starBtns.forEach(function (b) {
        b.addEventListener('click', function () {
            rating = Number(b.getAttribute('data-value')) || 5;
            paintStars();
        });
    });
    paintStars();

    if (form) {
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            var nameInput = document.getElementById('commentName');
            var textInput = document.getElementById('commentText');
            var alertEl = document.getElementById('commentAlert');
            var btn = document.getElementById('commentSubmit');
            var name = nameInput ? nameInput.value.trim() : '';
            var text = textInput ? textInput.value.trim() : '';

            function show(msg, isErr) {
                if (!alertEl) { return; }
                alertEl.textContent = msg;
                alertEl.classList.remove('is-hidden');
                alertEl.classList.toggle('is-error', !!isErr);
                alertEl.classList.toggle('is-success', !isErr);
            }

            if (name.length < 2) { show('اكتب اسمك من فضلك.', true); return; }
            if (text.length < 3) { show('اكتب تعليقك من فضلك.', true); return; }
            if (!store.add) { show('تعذّر الإرسال، حدّث الصفحة وحاول مرة أخرى.', true); return; }

            store.add({
                name: name,
                text: text,
                rating: rating,
                productKey: productKey,
                productName: productName,
                productURL: productURL,
                approved: true
            });

            if (btn) { btn.disabled = false; }
            show('تم إرسال تعليقك، شكرًا لك!', false);
            form.reset();
            rating = 5;
            paintStars();
            refresh();
        });
    }

    globalCommentsEvents();
    refresh();

    function globalCommentsEvents() {
        window.addEventListener('storage', function (e) {
            if (!e.key || e.key === store.key) { refresh(); }
        });
        window.addEventListener('comments:changed', refresh);
    }
});
