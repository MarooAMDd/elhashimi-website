/* Elhashemi — Motion & micro-interactions layer.
   Progressive enhancement only: if this file fails, the store keeps working
   exactly as before. Respects prefers-reduced-motion, touch devices and
   lazy-rendered (Firebase) content via MutationObserver. */
(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  document.body.classList.add('motion-ready');

  /* ---------- Active nav link ---------- */
  try {
    var here = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    document.querySelectorAll('.main-nav .nav-link').forEach(function (a) {
      var href = (a.getAttribute('href') || '').split('/').pop().split('?')[0].toLowerCase();
      if (href && href === here) a.classList.add('is-active');
    });
  } catch (e) { /* ignore */ }

  /* ---------- Staggered scroll reveal ---------- */
  var REVEAL_SELECTORS = [
    '.product-card:not([data-key="__template__"])',
    '.category-card',
    '.feature-card',
    '.gallery-item',
    '.story-media',
    '.story-body',
    '.contact-cta',
    '.newsletter-card',
    '.pd-gallery',
    '.pd-info',
    '.pd-tabs-wrap',
    '.cart-summary',
    '.checkout-form',
    '.shop-card',
    '.info-card'
  ];

  /* Track prepared elements by identity, not by the dataset flag:
     cloneNode() copies attributes, so cards rebuilt by the admin panel (or
     the storefront) arrive with data-motion-watched="1" inherited from their
     template yet were never observed. The dataset check alone skipped them
     forever, leaving them invisible (motion-item opacity 0, no is-inview). */
  var preparedEls = typeof WeakSet === 'function' ? new WeakSet() : null;

  function prepareItems(root) {
    if (reduced || !('IntersectionObserver' in window)) return;
    var scope = root && root.querySelectorAll ? root : document;
    REVEAL_SELECTORS.forEach(function (selector) {
      scope.querySelectorAll(selector).forEach(function (el) {
        var alreadyPrepared = preparedEls ? preparedEls.has(el) : el.dataset.motionWatched === '1';
        if (alreadyPrepared) return;
        if (preparedEls) { preparedEls.add(el); }
        el.dataset.motionWatched = '1';
        /* Drop any stale reveal state a clone inherited from its template;
           the checks below re-apply the right state for this element. */
        el.classList.remove('motion-item', 'is-inview');
        var siblings = el.parentElement ? el.parentElement.querySelectorAll(selector) : null;
        var index = siblings ? Array.prototype.indexOf.call(siblings, el) : 0;
        el.style.setProperty('--stagger', ((index % 6) * 0.07) + 's');
        el.classList.add('motion-item');
        var rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) {
          /* Already on screen: reveal immediately WITHOUT a hidden phase,
             so dynamically-rendered content never flashes visible→hidden. */
          el.classList.add('is-inview');
        } else {
          revealObserver.observe(el);
        }
      });
    });
  }

  var revealObserver = null;
  if (!reduced && 'IntersectionObserver' in window) {
    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-inview');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -36px 0px' });
  }

  prepareItems(document);

  /* Firebase-rendered cards arrive after load — watch for new nodes.
     Scheduled on requestAnimationFrame (not a timeout) so hidden state is
     applied before the next paint: no visible→hidden flash. */
  if (!reduced && 'MutationObserver' in window) {
    var scanQueued = false;
    var mo = new MutationObserver(function () {
      if (scanQueued) return;
      scanQueued = true;
      requestAnimationFrame(function () {
        scanQueued = false;
        prepareItems(document);
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- Hero parallax (subtle, desktop only) ---------- */
  var heroImg = document.querySelector('.hero-bg img');
  if (heroImg && !reduced && finePointer) {
    var ticking = false;
    var onScroll = function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        var y = window.scrollY || 0;
        if (y < window.innerHeight) {
          heroImg.style.transform = 'translateY(' + (y * 0.12) + 'px) scale(1.08)';
        }
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ---------- Magnetic primary buttons (subtle) ---------- */
  if (!reduced && finePointer) {
    document.querySelectorAll('.hero-cta .btn, #addToCartBtn').forEach(function (btn) {
      btn.classList.add('is-magnetic');
      btn.addEventListener('pointermove', function (e) {
        var r = btn.getBoundingClientRect();
        var dx = (e.clientX - (r.left + r.width / 2)) * 0.14;
        var dy = (e.clientY - (r.top + r.height / 2)) * 0.18;
        dx = Math.max(-6, Math.min(6, dx));
        dy = Math.max(-4, Math.min(4, dy));
        btn.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      });
      btn.addEventListener('pointerleave', function () { btn.style.transform = ''; });
    });
  }

  /* ---------- Cart / favorites badge pop ---------- */
  ['cartCount', 'favCount'].forEach(function (id) {
    var badge = document.getElementById(id);
    if (!badge || !('MutationObserver' in window)) return;
    var last = badge.textContent;
    var bo = new MutationObserver(function () {
      if (badge.textContent === last) return;
      last = badge.textContent;
      badge.classList.remove('cart-badge-pop');
      void badge.offsetWidth; /* restart animation */
      badge.classList.add('cart-badge-pop');
    });
    bo.observe(badge, { childList: true, characterData: true, subtree: true });
  });

  /* ---------- Newsletter (functional, persisted) ---------- */
  var nlForm = document.getElementById('newsletterForm');
  if (nlForm) {
    var nlInput = document.getElementById('newsletterEmail');
    var nlStatus = document.getElementById('newsletterStatus');
    nlForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var email = (nlInput.value || '').trim().toLowerCase();
      var valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
      if (!valid) {
        if (nlStatus) {
          nlStatus.hidden = false;
          nlStatus.textContent = 'من فضلك اكتب بريدًا إلكترونيًا صحيحًا.';
          nlStatus.classList.add('is-error');
        }
        nlInput.focus();
        return;
      }
      var list = [];
      try {
        list = JSON.parse(localStorage.getItem('elhashimi_newsletter') || '[]');
        if (!Array.isArray(list)) list = [];
      } catch (e) { list = []; }
      var exists = list.some(function (item) { return item && item.email === email; });
      if (!exists) {
        list.push({ email: email, at: new Date().toISOString() });
        try { localStorage.setItem('elhashimi_newsletter', JSON.stringify(list)); } catch (e) { /* ignore */ }
        /* Sync to the shared store (whitelisted key in firebase-backend.js) */
        try {
          if (window.StoreState && window.StoreState.set) {
            window.StoreState.set('app_admin_newsletter', list);
          }
        } catch (e) { /* offline — local copy already saved */ }
      }
      if (nlStatus) {
        nlStatus.hidden = false;
        nlStatus.classList.remove('is-error');
        nlStatus.textContent = exists
          ? 'أنت مسجل بالفعل في نشرة الهاشمي ✓'
          : 'تم الاشتراك بنجاح ✓ أهلًا بك في عالم الهاشمي';
      }
      if (window.showToast) window.showToast(exists ? 'أنت مسجل بالفعل ✓' : 'تم الاشتراك في النشرة البريدية ✓');
      nlInput.value = '';
    });
  }
})();
