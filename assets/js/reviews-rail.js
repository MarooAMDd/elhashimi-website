// Homepage reviews rail: auto-scroll, pause on interaction, drag support.
// The animation only runs while the rail is on screen and the tab is visible.
document.addEventListener('DOMContentLoaded', function () {
    var rail = document.getElementById('reviewRail');
    var track = document.getElementById('reviewRailTrack');
    if (!rail || !track || !track.children.length) { return; }

    var originals = Array.prototype.slice.call(track.children);
    var period = track.scrollWidth;
    var viewport = rail.clientWidth || window.innerWidth;

    // Loop seamlessly even when the rail is wider than a single review set.
    var copies = 2;
    if (period > 0 && viewport > 0) {
        copies = Math.max(2, Math.ceil(viewport / period) + 2);
    }
    for (var c = 1; c < copies; c++) {
        originals.forEach(function (card) {
            var clone = card.cloneNode(true);
            clone.setAttribute('aria-hidden', 'true');
            clone.classList.add('is-clone');
            clone.style.pointerEvents = 'none';
            var more = clone.querySelector('.review-more');
            if (more) { more.hidden = true; }
            track.appendChild(clone);
        });
    }

    var isRTL = window.getComputedStyle(rail).direction === 'rtl';
    var speed = 0.55;
    var pos = 0;
    var hovered = false;
    var focused = false;
    var touched = false;
    var dragging = false;
    var wheelHold = false;
    var onScreen = true;
    var raf = 0;
    var wheelTimer = 0;
    var startX = 0;
    var startScroll = 0;

    function paused() {
        return hovered || focused || touched || dragging || wheelHold ||
            document.visibilityState === 'hidden';
    }

    function currentScroll() {
        return isRTL ? -rail.scrollLeft : rail.scrollLeft;
    }

    function tick() {
        raf = 0;
        if (!onScreen || document.visibilityState === 'hidden') { return; }
        if (!paused() && period > 0) {
            pos += speed;
            if (pos >= period) { pos -= period; }
            rail.scrollLeft = isRTL ? -pos : pos;
        }
        raf = window.requestAnimationFrame(tick);
    }

    function start() { if (!raf) { raf = window.requestAnimationFrame(tick); } }
    function stop() { if (raf) { window.cancelAnimationFrame(raf); raf = 0; } }

    rail.addEventListener('mouseenter', function () { hovered = true; });
    rail.addEventListener('mouseleave', function () { hovered = false; });
    rail.addEventListener('focusin', function () { focused = true; });
    rail.addEventListener('focusout', function () { focused = false; });
    rail.addEventListener('touchstart', function () { touched = true; }, { passive: true });
    rail.addEventListener('touchend', function () { touched = false; }, { passive: true });
    rail.addEventListener('wheel', function () {
        wheelHold = true;
        window.clearTimeout(wheelTimer);
        wheelTimer = window.setTimeout(function () { wheelHold = false; }, 1200);
    }, { passive: true });

    rail.addEventListener('scroll', function () {
        if (!dragging) {
            var s = currentScroll();
            if (s >= 0 && s < period) { pos = s; }
        }
    }, { passive: true });

    function endDrag() {
        if (!dragging) { return; }
        dragging = false;
        var s = currentScroll();
        if (s < 0) { s = 0; }
        if (s >= period) { s -= period; }
        pos = s;
    }

    rail.addEventListener('pointerdown', function (e) {
        if (e.target.closest('a,button')) { return; }
        dragging = true;
        startX = e.clientX;
        startScroll = rail.scrollLeft;
        try { rail.setPointerCapture(e.pointerId); } catch (error) { /* older browsers */ }
    });
    rail.addEventListener('pointermove', function (e) {
        if (!dragging) { return; }
        var dx = e.clientX - startX;
        if (Math.abs(dx) < 6) { return; }
        rail.scrollLeft = startScroll - dx;
    });
    rail.addEventListener('pointerup', endDrag);
    rail.addEventListener('pointercancel', endDrag);

    if ('IntersectionObserver' in window) {
        var railObserver = new IntersectionObserver(function (entries) {
            onScreen = entries[0].isIntersecting;
            if (onScreen) { start(); } else { stop(); }
        }, { rootMargin: '80px' });
        railObserver.observe(rail);
    } else {
        start();
    }

    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') { start(); } else { stop(); }
    });
    window.addEventListener('pagehide', function () {
        stop();
        window.clearTimeout(wheelTimer);
    });
});
