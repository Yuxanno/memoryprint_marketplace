/* Seasonal vibe controller: winter | spring | summer | autumn | auto | off.
   Mounts lightweight SVG/CSS decor (garland, corners, footer edge) + canvas particles.
   Never modifies the brand logo image. Public API: window.MPSeason.apply(settings). */
(function () {
  'use strict';

  var CACHE_KEY = 'mp_season';
  var VALID = { winter: 1, spring: 1, summer: 1, autumn: 1 };
  var root = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  var canvas = null;
  var ctx = null;
  var garland = null;
  var footerCap = null;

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
      var m = new Date().getMonth(); // 0..11
      if (m === 11 || m <= 1) return 'winter';
      if (m >= 2 && m <= 4) return 'spring';
      if (m >= 5 && m <= 7) return 'summer';
      return 'autumn';
    }
    return VALID[t] ? t : 'off';
  }

  function rand(a, b) {
    return a + Math.random() * (b - a);
  }

  function pick(arr) {
    return arr[(Math.random() * arr.length) | 0];
  }

  function makeParticle(initial) {
    var base = {
      x: rand(0, width),
      y: initial ? rand(0, height) : rand(-36, -6),
      phase: rand(0, Math.PI * 2),
      speed: rand(0.55, 1.35),
      rot: rand(0, Math.PI * 2),
      vr: rand(-1.3, 1.3)
    };

    if (mode === 'winter') {
      var flake = Math.random() < 0.42;
      base.kind = flake ? 'snowflake' : 'dot';
      base.r = flake ? rand(5, 9.5) : rand(1.6, 3.8);
      base.vy = flake ? rand(24, 44) : rand(28, 56);
      base.sway = flake ? rand(14, 34) : rand(8, 22);
      base.a = flake ? rand(0.68, 0.96) : rand(0.5, 0.9);
      base.c = pick(['#ffffff', '#e6f4ff', '#d4ecff']);
      return base;
    }

    if (mode === 'spring') {
      var flower = Math.random() < 0.2;
      base.kind = flower ? 'blossom' : 'petal';
      base.r = flower ? rand(5.5, 8) : rand(4.5, 8);
      base.vy = rand(24, 46);
      base.sway = rand(18, 40);
      base.a = rand(0.7, 0.96);
      base.c = pick(['#f79ebc', '#ffc2d9', '#ffe1ec', '#d8b4fe']);
      return base;
    }

    if (mode === 'summer') {
      var star = Math.random() < 0.48;
      base.kind = star ? 'sparkle' : 'orb';
      base.r = star ? rand(4, 7.5) : rand(5, 12);
      base.vy = rand(-18, -8); // float gently upward
      base.y = initial ? rand(0, height) : rand(height + 6, height + 36);
      base.sway = rand(10, 26);
      base.a = star ? rand(0.55, 0.92) : rand(0.16, 0.34);
      base.c = pick(['#ffd166', '#ffbe55', '#5ad8cf', '#ff9f68']);
      return base;
    }

    // autumn
    base.kind = Math.random() < 0.55 ? 'maple' : 'leaf';
    base.r = rand(6.5, 11.5);
    base.vy = rand(26, 48);
    base.sway = rand(20, 44);
    base.vr = rand(-1.8, 1.8);
    base.a = rand(0.76, 0.96);
    base.c = pick(['#d95d2b', '#e8a034', '#b53628', '#f0b443']);
    return base;
  }

  function drawSnowflake(r) {
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.lineCap = 'round';
    ctx.strokeStyle = ctx.fillStyle;
    ctx.beginPath();
    for (var k = 0; k < 6; k++) {
      var ang = (Math.PI / 3) * k;
      var cx = Math.cos(ang);
      var sy = Math.sin(ang);
      ctx.moveTo(0, 0);
      ctx.lineTo(cx * r, sy * r);
      var b = r * 0.62;
      var bl = r * 0.3;
      ctx.moveTo(cx * b, sy * b);
      ctx.lineTo(cx * b + Math.cos(ang + 0.65) * bl, sy * b + Math.sin(ang + 0.65) * bl);
      ctx.moveTo(cx * b, sy * b);
      ctx.lineTo(cx * b + Math.cos(ang - 0.65) * bl, sy * b + Math.sin(ang - 0.65) * bl);
    }
    ctx.stroke();
  }

  function drawBlossom(r) {
    for (var k = 0; k < 5; k++) {
      var ang = ((Math.PI * 2) / 5) * k;
      ctx.beginPath();
      ctx.ellipse(Math.cos(ang) * r * 0.55, Math.sin(ang) * r * 0.55, r * 0.44, r * 0.34, ang, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffd24a';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSparkle(r) {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.quadraticCurveTo(0, 0, 0, r);
    ctx.quadraticCurveTo(0, 0, -r, 0);
    ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.fill();
  }

  function drawLeaf(r, isMaple) {
    if (!isMaple) {
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.85, -r * 0.15, 0, r);
      ctx.quadraticCurveTo(-r * 0.85, -r * 0.15, 0, -r);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(0, r * 0.95);
    ctx.lineTo(-r * 0.14, r * 0.36);
    ctx.lineTo(-r * 0.82, r * 0.42);
    ctx.lineTo(-r * 0.56, 0);
    ctx.lineTo(-r * 0.96, -r * 0.28);
    ctx.lineTo(-r * 0.34, -r * 0.38);
    ctx.lineTo(0, -r);
    ctx.lineTo(r * 0.34, -r * 0.38);
    ctx.lineTo(r * 0.96, -r * 0.28);
    ctx.lineTo(r * 0.56, 0);
    ctx.lineTo(r * 0.82, r * 0.42);
    ctx.lineTo(r * 0.14, r * 0.36);
    ctx.closePath();
    ctx.fill();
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
    var n = isSmall ? 12 : 26;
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
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.y += p.vy * dt;
      p.phase += p.speed * dt;
      p.x += Math.sin(p.phase) * p.sway * dt;
      p.rot += p.vr * dt;

      var out =
        (p.vy > 0 && p.y > height + 20) ||
        (p.vy < 0 && p.y < -20) ||
        p.x < -28 ||
        p.x > width + 28;
      if (out) {
        parts[i] = makeParticle(false);
        continue;
      }

      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.c;

      if (p.kind === 'dot' || p.kind === 'orb') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.kind === 'snowflake') drawSnowflake(p.r);
      else if (p.kind === 'petal') {
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r, p.r * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'blossom') drawBlossom(p.r);
      else if (p.kind === 'sparkle') drawSparkle(p.r);
      else if (p.kind === 'maple') drawLeaf(p.r, true);
      else drawLeaf(p.r, false);
      ctx.restore();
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

  function removeEl(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
    return null;
  }

  function syncDecor(theme) {
    if (theme === 'off') {
      garland = removeEl(garland);
      footerCap = removeEl(footerCap);
      return;
    }
    var mount = function () {
      var header = document.querySelector('.site-header');
      if (header && (!garland || !garland.parentNode)) {
        garland = document.createElement('div');
        garland.className = 'mp-season-garland';
        garland.setAttribute('aria-hidden', 'true');
        header.appendChild(garland);
      }
      var footer = document.querySelector('.site-footer');
      if (footer && (!footerCap || !footerCap.parentNode)) {
        footerCap = document.createElement('div');
        footerCap.className = 'mp-season-footer';
        footerCap.setAttribute('aria-hidden', 'true');
        footer.appendChild(footerCap);
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
    else mount();
  }

  function canAnimate() {
    var conn = navigator.connection;
    return !reduceMotion.matches && !(conn && conn.saveData);
  }

  function apply(settings) {
    var s = settings || {};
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
    syncDecor(theme);

    if (theme === 'off' || particlesOff || !canAnimate()) {
      stop();
      mode = theme;
      return;
    }
    if (mode !== theme) stop();
    mode = theme;
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
  }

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

  try {
    var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached) apply({ seasonTheme: cached.t, seasonParticlesOff: cached.p });
  } catch (e) {}
  if (window.__mpSettings) apply(window.__mpSettings);
})();
