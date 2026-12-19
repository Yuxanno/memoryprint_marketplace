/* Polish layer: progress bar, back-to-top, skeletons, micro-interactions, card tilt.
   Independent from app.js — uses event delegation and passive listeners only. */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  /* ---------- Scroll progress + back-to-top (one rAF-throttled handler) ---------- */
  function initScroll() {
    var bar = document.createElement('div');
    bar.className = 'mp-progress';
    bar.setAttribute('aria-hidden', 'true');

    var top = document.createElement('button');
    top.type = 'button';
    top.className = 'mp-top';
    top.setAttribute('aria-label', 'Наверх');
    top.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
    top.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
    document.body.appendChild(bar);
    document.body.appendChild(top);

    var ticking = false;
    function update() {
      ticking = false;
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var y = window.pageYOffset || doc.scrollTop || 0;
      bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, y / max) : 0) + ')';
      top.classList.toggle('show', y > 700);
    }
    window.addEventListener(
      'scroll',
      function () {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true }
    );
    update();
  }

  /* ---------- Skeleton cards while the catalog loads ---------- */
  var SK_CARD =
    '<div class="sk-card" aria-hidden="true"><div class="sk-box"></div><div class="sk-body">' +
    '<div class="sk-line"></div><div class="sk-line w70"></div><div class="sk-line w45"></div><div class="sk-line btn"></div></div></div>';

  function initSkeletons() {
    var ids = ['homeFeaturedGrid', 'productsGrid'];
    var count = window.innerWidth < 700 ? 4 : 8;
    ids.forEach(function (id) {
      var grid = document.getElementById(id);
      if (!grid || grid.children.length > 0) return;
      grid.setAttribute('aria-busy', 'true');
      grid.innerHTML = new Array(count + 1).join(SK_CARD);
      // Safety net: if data never arrives, do not leave a shimmering wall forever.
      setTimeout(function () {
        if (grid.querySelector('.sk-card')) {
          grid.innerHTML = '';
          grid.removeAttribute('aria-busy');
        }
      }, 15000);
    });
  }

  /* ---------- Badge bump when a counter changes ---------- */
  function initBadges() {
    if (!('MutationObserver' in window)) return;
    ['cartCountBadge', 'favCountBadge', 'mobileTabCartCount'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      var last = el.textContent;
      new MutationObserver(function () {
        if (el.textContent === last) return;
        last = el.textContent;
        el.classList.remove('mp-bump');
        void el.offsetWidth; // restart animation
        el.classList.add('mp-bump');
      }).observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  /* ---------- Heart pop: cards are re-rendered, so re-find the button after click ---------- */
  function initHeartPop() {
    document.addEventListener(
      'click',
      function (e) {
        var btn = e.target.closest && e.target.closest('[data-toggle-fav]');
        if (!btn) return;
        var pid = btn.getAttribute('data-toggle-fav');
        setTimeout(function () {
          var sel = '[data-toggle-fav="' + (window.CSS && CSS.escape ? CSS.escape(pid) : pid) + '"].fav-active';
          document.querySelectorAll(sel).forEach(function (b) {
            b.classList.remove('mp-pop');
            void b.offsetWidth;
            b.classList.add('mp-pop');
          });
        }, 30);
      },
      true
    );
  }

  /* ---------- Subtle 3D tilt (desktop mouse only) ---------- */
  function initTilt() {
    if (!finePointer || reduceMotion) return;
    var card = null;
    var raf = 0;
    var px = 0;
    var py = 0;

    function apply() {
      raf = 0;
      if (!card) return;
      var r = card.getBoundingClientRect();
      var x = (px - r.left) / r.width - 0.5;
      var y = (py - r.top) / r.height - 0.5;
      card.style.setProperty('--ry', (x * 7).toFixed(2) + 'deg');
      card.style.setProperty('--rx', (-y * 7).toFixed(2) + 'deg');
    }
    function reset(c) {
      if (!c) return;
      c.classList.remove('mp-tilting');
      c.style.removeProperty('--rx');
      c.style.removeProperty('--ry');
    }
    document.addEventListener(
      'mousemove',
      function (e) {
        var c = e.target.closest ? e.target.closest('.product-card') : null;
        if (c !== card) {
          reset(card);
          card = c;
          if (card) card.classList.add('mp-tilting');
        }
        if (!card) return;
        px = e.clientX;
        py = e.clientY;
        if (!raf) raf = requestAnimationFrame(apply);
      },
      { passive: true }
    );
    document.addEventListener('mouseleave', function () {
      reset(card);
      card = null;
    });
  }

  ready(function () {
    initSkeletons();
    initScroll();
    initBadges();
    initHeartPop();
    initTilt();
  });
})();
