/* Seasonal vibe controller: sets html[data-season] and runs a light particle canvas.
   Public API: window.MPSeason.apply(settings). Theme comes from admin settings
   (seasonTheme: off | winter | spring | auto, seasonParticlesOff: boolean). */
(function () {
  'use strict';

  var CACHE_KEY = 'mp_season';
  var root = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  var canvas = null;
  var garland = null;
  var ctx = null;
  var parts = [];
  var mode = 'off';
  var raf = 0;
  var lastTs = 0;
  var width = 0;
  var height = 0;
  var dpr = 1;
  var isSmall = false;

  function resolveTheme(t) {
    if (t === 'auto') {
      var m = new Date().getMonth();
      if (m === 11 || m <= 1) return 'winter';
      if (m >= 2 && m <= 4) return 'spring';
      return 'off';
    }
    return t === 'winter' || t === 'spring' ? t : 'off';
  }

  function rand(a, b) {
    return a + Math.random() * (b - a);
  }

  function makeParticle(initial) {
    var spring = mode === 'spring';
    return {
      x: rand(0, width),
      y: initial ? rand(0, height) : rand(-30, -4),
      r: spring ? rand(4, 7.5) : rand(1.4, 3.8),
      vy: spring ? rand(26, 48) : rand(22, 52),
      sway: rand(10, 34),
      phase: rand(0, Math.PI * 2),
      speed: rand(0.6, 1.4),
      rot: rand(0, Math.PI * 2),
      vr: rand(-1.2, 1.2),
      a: spring ? rand(0.65, 0.95) : rand(0.55, 0.95),
      c: spring ? ['#f79ebc', '#fbb9cf', '#ffd6e4', '#c9a6f5'][(Math.random() * 4) | 0] : '#ffffff'
    };
  }

  function resize() {
    if (!canvas) return;
    isSmall = window.innerWidth < 700;
    dpr = isSmall ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawnAll() {
    var n = isSmall ? 16 : 42;
    parts = [];
    for (var i = 0; i < n; i++) parts.push(makeParticle(true));
  }

  function draw(ts) {
    raf = requestAnimationFrame(draw);
    var minStep = isSmall ? 33 : 16; // ~30fps on phones
    if (ts - lastTs < minStep) return;
    var dt = Math.min((ts - lastTs) / 1000, 0.1);
    lastTs = ts;

    ctx.clearRect(0, 0, width, height);
    var spring = mode === 'spring';
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.y += p.vy * dt;
      p.phase += p.speed * dt;
      p.x += Math.sin(p.phase) * p.sway * dt;
      p.rot += p.vr * dt;
      if (p.y > height + 12 || p.x < -20 || p.x > width + 20) {
        parts[i] = makeParticle(false);
        continue;
      }
      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.c;
      if (spring) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r, p.r * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function start() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.className = 'mp-season-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
    spawnAll();
    lastTs = performance.now();
    raf = requestAnimationFrame(draw);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    canvas = null;
    ctx = null;
    parts = [];
  }

  function canAnimate() {
    var conn = navigator.connection;
    return !reduceMotion.matches && !(conn && conn.saveData);
  }

  function syncGarland(theme) {
    if (theme === 'off') {
      if (garland && garland.parentNode) garland.parentNode.removeChild(garland);
      garland = null;
      return;
    }
    var mount = function () {
      var header = document.querySelector('.site-header');
      if (!header) return;
      if (!garland || !garland.parentNode) {
        garland = document.createElement('div');
        garland.className = 'mp-season-garland';
        garland.setAttribute('aria-hidden', 'true');
        header.appendChild(garland);
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
    else mount();
  }

  function apply(settings) {
    var s = settings || {};
    // ?season=winter|spring|auto|off previews a theme without saving it
    var preview = new URLSearchParams(window.location.search).get('season');
    if (preview) s = { seasonTheme: preview, seasonParticlesOff: s.seasonParticlesOff };
    var theme = resolveTheme(s.seasonTheme);
    var particlesOff = Boolean(s.seasonParticlesOff);

    if (!preview) {
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ t: s.seasonTheme || 'off', p: particlesOff }));
      } catch (e) {}
    }

    if (theme === 'off') root.removeAttribute('data-season');
    else root.setAttribute('data-season', theme);
    syncGarland(theme);

    if (theme === 'off' || particlesOff || !canAnimate()) {
      stop();
      mode = theme;
      return;
    }
    if (mode !== theme) stop();
    mode = theme;
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
  }

  // Pause when the tab is hidden; keep canvas sized on rotate/resize.
  document.addEventListener('visibilitychange', function () {
    if (!canvas) return;
    if (document.hidden) {
      cancelAnimationFrame(raf);
      raf = 0;
    } else if (!raf) {
      lastTs = performance.now();
      raf = requestAnimationFrame(draw);
    }
  });
  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (!canvas) return;
      resize();
      spawnAll();
    }, 200);
  });

  window.MPSeason = { apply: apply };

  // Apply cached choice immediately to avoid a flash before settings arrive.
  try {
    var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached) apply({ seasonTheme: cached.t, seasonParticlesOff: cached.p });
  } catch (e) {}
  if (window.__mpSettings) apply(window.__mpSettings);
})();
