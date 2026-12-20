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

/* ---------- Lightbox interactive zoom & pan (desktop + mobile pinch) ---------- */
(function () {
  function initLightboxZoom() {
    var modal = document.getElementById('lightboxModal');
    var img = document.getElementById('lightboxImg');
    var win = modal && modal.querySelector('.lightbox-window');
    if (!modal || !img || !win) return;

    var scale = 1;
    var baseW = 0;
    var baseH = 0;
    var tx = 0;
    var ty = 0;
    var dragging = false;
    var startX = 0;
    var startY = 0;
    var startTx = 0;
    var startTy = 0;
    var pinchDist = 0;
    var pinchScale = 1;
    var lastTap = 0;

    var bar = document.createElement('div');
    bar.className = 'lb-zoom-bar';
    bar.innerHTML =
      '<button type="button" class="lb-zoom-btn" data-lb-zoom="-1" aria-label="Уменьшить">−</button>' +
      '<button type="button" class="lb-zoom-val" data-lb-zoom="0" title="Сбросить масштаб">100%</button>' +
      '<button type="button" class="lb-zoom-btn" data-lb-zoom="1" aria-label="Увеличить">+</button>';
    win.appendChild(bar);
    var valBtn = bar.querySelector('.lb-zoom-val');

    function measureBase() {
      if (scale !== 1) return;
      var r = img.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        baseW = r.width;
        baseH = r.height;
      }
    }

    function apply(smooth) {
      if (scale <= 1.01) {
        scale = 1;
        tx = 0;
        ty = 0;
        img.style.width = '';
        img.style.height = '';
        img.style.maxWidth = '';
        img.style.maxHeight = '';
        img.style.transition = smooth ? 'transform .16s ease-out' : 'none';
        img.style.transform = 'none';
      } else {
        // Resize actual layout box so browser re-rasterizes TRUE high-res pixels instead of blurring a small GPU texture
        if (!baseW || !baseH) measureBase();
        if (baseW > 0 && baseH > 0) {
          img.style.maxWidth = 'none';
          img.style.maxHeight = 'none';
          img.style.width = Math.round(baseW * scale) + 'px';
          img.style.height = Math.round(baseH * scale) + 'px';
          img.style.transition = smooth ? 'width .16s ease-out, height .16s ease-out, transform .16s ease-out' : 'none';
          img.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0)';
        } else {
          img.style.transition = smooth ? 'transform .16s ease-out' : 'none';
          img.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0) scale(' + scale + ')';
        }
      }
      img.classList.toggle('is-zoomed', scale > 1);
      valBtn.textContent = Math.round(scale * 100) + '%';
    }

    function setScale(next, smooth) {
      if (scale === 1 && next > 1) measureBase();
      scale = Math.max(1, Math.min(4, next));
      if (scale === 1) {
        tx = 0;
        ty = 0;
      }
      apply(smooth);
    }

    bar.addEventListener('click', function (e) {
      e.stopPropagation();
      var btn = e.target.closest('[data-lb-zoom]');
      if (!btn) return;
      var d = Number(btn.getAttribute('data-lb-zoom'));
      if (d === 0) setScale(1, true);
      else setScale(scale + d * 0.5, true);
    });

    win.addEventListener(
      'wheel',
      function (e) {
        if (!modal.classList.contains('open')) return;
        e.preventDefault();
        setScale(scale + (e.deltaY < 0 ? 0.35 : -0.35), false);
      },
      { passive: false }
    );

    img.addEventListener('dblclick', function (e) {
      e.stopPropagation();
      setScale(scale > 1.2 ? 1 : 2.4, true);
    });

    img.addEventListener('mousedown', function (e) {
      if (scale <= 1) return;
      e.preventDefault();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      startTx = tx;
      startTy = ty;
      img.classList.add('is-dragging');
    });
    window.addEventListener('mousemove', function (e) {
      if (!dragging) return;
      tx = startTx + (e.clientX - startX);
      ty = startTy + (e.clientY - startY);
      apply(false);
    });
    window.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      img.classList.remove('is-dragging');
    });

    function dist(t) {
      var dx = t[0].clientX - t[1].clientX;
      var dy = t[0].clientY - t[1].clientY;
      return Math.hypot(dx, dy);
    }
    win.addEventListener(
      'touchstart',
      function (e) {
        if (!modal.classList.contains('open')) return;
        if (e.touches.length === 2) {
          pinchDist = dist(e.touches);
          pinchScale = scale;
          dragging = false;
        } else if (e.touches.length === 1) {
          var now = Date.now();
          if (e.target === img && now - lastTap < 280) {
            e.preventDefault();
            setScale(scale > 1.2 ? 1 : 2.4, true);
            lastTap = 0;
            return;
          }
          lastTap = now;
          if (scale > 1 && e.target === img) {
            dragging = true;
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
            startTx = tx;
            startTy = ty;
          }
        }
      },
      { passive: false }
    );
    win.addEventListener(
      'touchmove',
      function (e) {
        if (!modal.classList.contains('open')) return;
        if (e.touches.length === 2 && pinchDist > 0) {
          e.preventDefault();
          setScale(pinchScale * (dist(e.touches) / pinchDist), false);
        } else if (dragging && e.touches.length === 1) {
          e.preventDefault();
          tx = startTx + (e.touches[0].clientX - startX);
          ty = startTy + (e.touches[0].clientY - startY);
          apply(false);
        }
      },
      { passive: false }
    );
    win.addEventListener('touchend', function () {
      dragging = false;
      pinchDist = 0;
    });

    // Reset zoom & base size whenever modal opens/closes or image changes
    new MutationObserver(function () {
      if (!modal.classList.contains('open')) {
        baseW = 0;
        baseH = 0;
        setScale(1, false);
      }
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(function () {
      baseW = 0;
      baseH = 0;
      setScale(1, false);
    }).observe(img, { attributes: true, attributeFilter: ['src'] });
    img.addEventListener('load', function () {
      if (scale === 1) {
        baseW = 0;
        baseH = 0;
        measureBase();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initLightboxZoom);
  else initLightboxZoom();
})();
