/* noema-academy game kit "game" (window.NoemaGame) — the building blocks of an educational minigame in an html-app@1 frame
   (docs/INTERACTIVE_GAMEKIT.md). A mini-app asks for it with "kits": ["game"] in its registry entry; the app puts this file
   inline in the sandboxed frame, before the bundle's own scripts, allowed by its hash. No network, no storage, no workers:
   everything here draws on the mini-app's own canvas and talks to the app only through window.noema.

   NoemaGame.create(canvas, opts)   a 2D world (y up, in world units) with a fixed-step loop, pointer / touch / keyboard input,
                                    theme colours by role, drawing helpers, tweens, timers, bursts and a shake
   NoemaGame.progress(levels)       levels and stars that survive a reload (noema.saveState) and a report (noema.result)
   NoemaGame.hit                    hit tests: a point in a circle, a rectangle, near a segment
   NoemaGame.physics(game, opts)    2D rigid bodies on planck.js (kit "physics2d"): bodies, joints, dragging, drawn by role
   NoemaGame.three(canvas, opts)    a 3D world on three.js (kit "three"): renderer, scene, camera, lights, orbit by drag,
                                    picking — or null where WebGL is missing (draw a 2D version then)
   NoemaGame.physics3d(opts)        3D rigid bodies (kit "physics3d"): Jolt Physics (WebAssembly), cannon-es where Jolt cannot
                                    start; kept in step with three.js meshes
   NoemaGame.model(key)             the bytes of an approved .glb model of the activity ("models"); three(...).model(key) shows
                                    it in the scene and plays its animation clips
   Written for this app (own code, MIT-compatible); it has no dependency of its own. */
(function () {
  'use strict';
  if (window.NoemaGame) return;
  var ROLES = { base: '--noema-ink', ink: '--noema-ink', ink2: '--noema-ink2', muted: '--noema-ink3', hi: '--noema-c', ok: '--noema-ok', bad: '--noema-bad',
    warn: '--noema-warn', info: '--noema-info', bg: '--noema-bg', bg2: '--noema-bg2', card: '--noema-card', line: '--noema-line' };
  var FALLBACK = { base: '#222', ink: '#222', ink2: '#555', muted: '#999', hi: '#4a6fa5', ok: '#2a7d4f', bad: '#c44', warn: '#c98a00', info: '#3a7fb8',
    bg: '#fafaf7', bg2: '#f2f2ee', card: '#fff', line: '#ddd' };
  // eight category colours, far apart from each other (the same as the app's scene plots), lighter in dark mode
  var CAT = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#9c755f'];
  var CAT_DARK = ['#7ea6d6', '#ffb366', '#8fd18a', '#ff8a8c', '#a6e0db', '#ffe17a', '#d9a6cc', '#c9a38a'];
  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function readColors() {
    var st = getComputedStyle(document.body || document.documentElement), out = {};
    for (var k in ROLES) { var v = st.getPropertyValue(ROLES[k]).trim(); out[k] = v || FALLBACK[k]; }
    var dark = isDark(out.bg2 || out.bg);
    out.dark = dark;
    out.cats = dark ? CAT_DARK : CAT;
    return out;
  }
  function isDark(c) {
    var m = /^#([0-9a-f]{6})$/i.exec(c || '') || null, r, g, b;
    if (m) { r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16); }
    else { m = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(c || ''); if (!m) return false; r = +m[1]; g = +m[2]; b = +m[3]; }
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
  }
  var EASE = {
    linear: function (t) { return t; },
    out: function (t) { return 1 - (1 - t) * (1 - t); },
    inOut: function (t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; },
    back: function (t) { var c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    bounce: function (t) { var n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; }
  };

  /** a game on a canvas: opts { view: [x0, x1, y0, y1] (world units, y up, kept whole), aspect: height / width of the canvas
      (default: the view's), maxHeight: px (480), step: s (1/60), context: '2d' | 'none' (another library draws), background: role } */
  function create(canvas, opts) {
    opts = opts || {};
    if (!canvas || !canvas.getContext) throw new Error('NoemaGame.create needs a <canvas>');
    var mode = opts.context || '2d';
    var ctx = mode === '2d' ? canvas.getContext('2d') : null;
    var view = (opts.view || [0, 10, 0, 6]).slice();
    var STEP = opts.step || 1 / 60;
    var handlers = {}, tweens = [], timers = [], bursts = [], shakeT = 0, shakeA = 0;
    var size = { w: 300, h: 200, k: 1, ox: 0, oy: 0, r: 1 };
    var colors = readColors();
    var running = false, raf = 0, last = 0, acc = 0, time = 0, frame = 0;
    if (!canvas.hasAttribute('tabindex')) canvas.setAttribute('tabindex', '0');
    if (!canvas.hasAttribute('role')) canvas.setAttribute('role', 'img');
    canvas.style.touchAction = 'none';
    canvas.style.display = canvas.style.display || 'block';
    canvas.style.width = canvas.style.width || '100%';

    function emit(name) {
      var hs = handlers[name], args = Array.prototype.slice.call(arguments, 1);
      if (!hs) return;
      for (var i = 0; i < hs.length; i++) { try { hs[i].apply(null, args); } catch (e) { report(e); } }
    }
    function report(e) { try { window.noema && window.noema.error('game', String(e && e.message || e).slice(0, 200)); } catch (x) { /* ignore */ } }
    function fit() {
      var w = Math.max(160, (canvas.parentNode && canvas.parentNode.clientWidth) || canvas.clientWidth || 300);
      var aspect = opts.aspect || (view[3] - view[2]) / (view[1] - view[0]);
      var h = Math.round(Math.min(w * aspect, opts.maxHeight || 480));
      var r = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); canvas.style.height = h + 'px';
      var k = Math.min(w / (view[1] - view[0]), h / (view[3] - view[2]));
      size = { w: w, h: h, k: k, r: r, ox: (w - (view[1] - view[0]) * k) / 2, oy: (h - (view[3] - view[2]) * k) / 2 };
      if (ctx) ctx.setTransform(r, 0, 0, r, 0, 0);
      emit('resize', size);
      render(0);
    }
    function sx(x) { return size.ox + (x - view[0]) * size.k; }
    function sy(y) { return size.h - size.oy - (y - view[2]) * size.k; }
    function toWorld(cx, cy) {
      var b = canvas.getBoundingClientRect();
      var px = cx - b.left, py = cy - b.top;
      return { x: view[0] + (px - size.ox) / size.k, y: view[2] + (size.h - size.oy - py) / size.k, sx: px, sy: py,
        nx: (px / size.w) * 2 - 1, ny: -(py / size.h) * 2 + 1 };
    }
    function color(c) { return c == null ? null : Object.prototype.hasOwnProperty.call(colors, c) ? colors[c] : typeof c === 'number' ? colors.cats[c % 8] : c; }
    function stroke(s, def) {
      var c = color(s.stroke != null ? s.stroke : def);
      if (!c) return false;
      ctx.strokeStyle = c; ctx.lineWidth = s.w != null ? s.w : 2; ctx.setLineDash(s.dash || []); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      return true;
    }
    // the drawing helpers: world coordinates, colours by role ('hi', 'ok', 'bad', 'muted'…), a category number 0–7, or a CSS colour
    var d = {
      get ctx() { return ctx; }, get k() { return size.k; }, sx: sx, sy: sy, color: color,
      px: function (n) { return n / size.k; },
      clear: function (bg) { ctx.save(); ctx.setTransform(size.r, 0, 0, size.r, 0, 0); ctx.fillStyle = color(bg || opts.background || 'bg2'); ctx.fillRect(0, 0, size.w, size.h); ctx.restore(); },
      circle: function (x, y, r, s) { s = s || {}; ctx.globalAlpha = s.alpha != null ? s.alpha : 1; ctx.beginPath(); ctx.arc(sx(x), sy(y), Math.max(0.5, r * size.k), 0, 2 * Math.PI);
        if (s.fill !== null) { ctx.fillStyle = color(s.fill || 'hi'); ctx.fill(); } if (s.stroke && stroke(s)) ctx.stroke(); ctx.globalAlpha = 1; },
      rect: function (x, y, w, h, s) { s = s || {}; ctx.globalAlpha = s.alpha != null ? s.alpha : 1; ctx.save(); ctx.translate(sx(x), sy(y)); if (s.rot) ctx.rotate(-s.rot);
        var W = w * size.k, H = h * size.k; ctx.beginPath(); ctx.rect(s.center ? -W / 2 : 0, s.center ? -H / 2 : -H, W, H);
        if (s.fill !== null) { ctx.fillStyle = color(s.fill || 'hi'); ctx.fill(); } if (s.stroke && stroke(s)) ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1; },
      line: function (x1, y1, x2, y2, s) { s = s || {}; ctx.globalAlpha = s.alpha != null ? s.alpha : 1; if (stroke(s, 'ink')) { ctx.beginPath(); ctx.moveTo(sx(x1), sy(y1)); ctx.lineTo(sx(x2), sy(y2)); ctx.stroke(); } ctx.globalAlpha = 1; },
      path: function (xs, ys, s, n) { s = s || {}; var m = Math.min(xs.length, ys.length, n == null ? Infinity : n); if (m < 2 || !stroke(s, 'hi')) return; ctx.globalAlpha = s.alpha != null ? s.alpha : 1;
        ctx.beginPath(); ctx.moveTo(sx(xs[0]), sy(ys[0])); for (var i = 1; i < m; i++) ctx.lineTo(sx(xs[i]), sy(ys[i])); ctx.stroke(); ctx.globalAlpha = 1; },
      poly: function (pts, s) { s = s || {}; if (pts.length < 4) return; ctx.globalAlpha = s.alpha != null ? s.alpha : 1; ctx.beginPath(); ctx.moveTo(sx(pts[0]), sy(pts[1]));
        for (var i = 2; i + 1 < pts.length; i += 2) ctx.lineTo(sx(pts[i]), sy(pts[i + 1])); if (s.open !== true) ctx.closePath();
        if (s.fill !== null && s.open !== true) { ctx.fillStyle = color(s.fill || 'hi'); ctx.fill(); } if (s.stroke && stroke(s)) ctx.stroke(); ctx.globalAlpha = 1; },
      arrow: function (x1, y1, x2, y2, s) { s = s || {}; d.line(x1, y1, x2, y2, s); var a = Math.atan2(sy(y2) - sy(y1), sx(x2) - sx(x1)), L = s.head || 9;
        ctx.fillStyle = color(s.stroke || 'ink'); ctx.beginPath(); ctx.moveTo(sx(x2), sy(y2)); ctx.lineTo(sx(x2) - L * Math.cos(a - 0.45), sy(y2) - L * Math.sin(a - 0.45));
        ctx.lineTo(sx(x2) - L * Math.cos(a + 0.45), sy(y2) - L * Math.sin(a + 0.45)); ctx.closePath(); ctx.fill(); },
      text: function (str, x, y, s) { s = s || {}; ctx.fillStyle = color(s.fill || 'ink'); ctx.font = (s.bold ? '600 ' : '') + (s.size || 13) + 'px ' + (getComputedStyle(document.body).fontFamily || 'sans-serif');
        ctx.textAlign = s.anchor === 'start' ? 'left' : s.anchor === 'end' ? 'right' : 'center'; ctx.textBaseline = s.baseline || 'middle'; ctx.fillText(String(str), sx(x), sy(y)); }
    };
    function render(alpha) {
      if (!ctx) { emit('draw', null, alpha); return; }
      ctx.save();
      if (shakeT > 0) ctx.translate((Math.random() - 0.5) * shakeA, (Math.random() - 0.5) * shakeA);
      d.clear();
      emit('draw', d, alpha);
      for (var i = 0; i < bursts.length; i++) { var b = bursts[i]; for (var j = 0; j < b.p.length; j++) { var q = b.p[j]; d.circle(q.x, q.y, b.r * (1 - b.t / b.life), { fill: b.c, alpha: 1 - b.t / b.life }); } }
      ctx.restore();
    }
    function update(dt) {
      time += dt; frame++;
      for (var i = tweens.length - 1; i >= 0; i--) {
        var tw = tweens[i]; tw.t += dt; var u = Math.min(1, tw.t / tw.d), e = tw.ease(u);
        for (var k in tw.to) tw.o[k] = tw.from[k] + (tw.to[k] - tw.from[k]) * e;
        if (u >= 1) { tweens.splice(i, 1); tw.done(); }
      }
      for (var j = timers.length - 1; j >= 0; j--) { if ((timers[j].t -= dt) <= 0) { var f = timers[j].f; timers.splice(j, 1); try { f(); } catch (x) { report(x); } } }
      for (var b = bursts.length - 1; b >= 0; b--) { var B = bursts[b]; B.t += dt; for (var q = 0; q < B.p.length; q++) { var P = B.p[q]; P.x += P.vx * dt; P.y += P.vy * dt; P.vy -= B.g * dt; } if (B.t >= B.life) bursts.splice(b, 1); }
      if (shakeT > 0) shakeT -= dt;
      emit('update', dt, time);
    }
    function loop(now) {
      if (!running) return;
      var el = Math.min(0.1, (now - (last || now)) / 1000); last = now; acc += el;
      var n = 0;
      while (acc >= STEP && n < 8) { update(STEP); acc -= STEP; n++; }
      render(acc / STEP);
      raf = requestAnimationFrame(loop);
    }
    // input: pointer (mouse, pen, touch) on the world, with drag and tap; keys on the focused canvas
    var down = null;
    canvas.addEventListener('pointerdown', function (ev) {
      var p = toWorld(ev.clientX, ev.clientY); down = { p: p, t: performance.now(), id: ev.pointerId, moved: false };
      try { canvas.setPointerCapture(ev.pointerId); } catch (x) { /* ignore */ }
      canvas.focus({ preventScroll: true }); emit('down', p, ev);
    });
    canvas.addEventListener('pointermove', function (ev) {
      var p = toWorld(ev.clientX, ev.clientY);
      if (down && down.id === ev.pointerId) { if (Math.hypot(p.sx - down.p.sx, p.sy - down.p.sy) > 4) down.moved = true; if (down.moved) emit('drag', p, down.p, ev); }
      emit('move', p, ev);
    });
    function up(ev, cancel) {
      if (!down || down.id !== ev.pointerId) return;
      var p = toWorld(ev.clientX, ev.clientY), was = down; down = null;
      if (cancel) { emit('cancel', p, ev); return; }
      emit('up', p, was.p, ev);
      if (!was.moved) emit('tap', p, ev);
    }
    canvas.addEventListener('pointerup', function (ev) { up(ev, false); });
    canvas.addEventListener('pointercancel', function (ev) { up(ev, true); });
    canvas.addEventListener('keydown', function (ev) {
      var hs = handlers.key; if (!hs) return;
      var used = false;
      for (var i = 0; i < hs.length; i++) { try { if (hs[i](ev.key, ev) !== false) used = true; } catch (e) { report(e); } }
      if (used && /^(Arrow|Enter$| $|Space)/.test(ev.key)) ev.preventDefault();
    });
    window.addEventListener('resize', fit);
    var g = {
      canvas: canvas, d: d, reducedMotion: reduced,
      get colors() { return colors; }, get time() { return time; }, get frame() { return frame; }, get size() { return size; }, get running() { return running; },
      on: function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); return g; },
      off: function (name, fn) { var hs = handlers[name]; if (hs) { var i = hs.indexOf(fn); if (i >= 0) hs.splice(i, 1); } return g; },
      start: function () { if (running) return g; colors = readColors(); emit('theme', colors); running = true; last = 0; acc = 0; raf = requestAnimationFrame(loop); return g; },
      stop: function () { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; return g; },
      /** move the world forward by s seconds at once (reduced motion, tests): the same fixed steps, drawn once */
      advance: function (s) { var n = Math.round(s / STEP); for (var i = 0; i < n; i++) update(STEP); render(0); return g; },
      redraw: function () { render(0); return g; },
      view: function (x0, x1, y0, y1) { if (arguments.length) { view = [x0, x1, y0, y1]; fit(); } return view.slice(); },
      fit: fit, toWorld: toWorld, sx: sx, sy: sy, color: color,
      /** tween(obj, {prop: to}, seconds, ease 'linear' | 'out' | 'inOut' | 'back' | 'bounce') → a promise (at once with reduced motion) */
      tween: function (o, to, s, ease) {
        return new Promise(function (res) {
          if (reduced || !s) { for (var k in to) o[k] = to[k]; res(); return; }
          var from = {}; for (var k2 in to) from[k2] = o[k2];
          tweens.push({ o: o, to: to, from: from, d: s, t: 0, ease: EASE[ease] || EASE.out, done: res });
        });
      },
      after: function (s, f) { timers.push({ t: s, f: f }); return g; },
      /** a burst of particles at (x, y): feedback for a hit, a catch, a success (none with reduced motion) */
      burst: function (x, y, c, n) { if (reduced) return g; var p = []; n = n || 14; var sp = (view[1] - view[0]) / 6;
        for (var i = 0; i < n; i++) { var a = Math.random() * 2 * Math.PI, v = sp * (0.4 + Math.random()); p.push({ x: x, y: y, vx: v * Math.cos(a), vy: v * Math.sin(a) }); }
        bursts.push({ p: p, t: 0, life: 0.7, c: c || 'ok', r: (view[1] - view[0]) / 120, g: sp * 1.5 }); return g; },
      shake: function (px, s) { if (reduced) return g; shakeA = px || 6; shakeT = s || 0.25; return g; },
      theme: function () { colors = readColors(); emit('theme', colors); render(0); return g; },
      /** say what happened: a live line for screen readers (noema.announce) and the canvas's label */
      say: function (text, label) { try { window.noema && window.noema.announce(text); } catch (x) { /* ignore */ } if (label) canvas.setAttribute('aria-label', label); return g; }
    };
    try { window.noema && window.noema.on && window.noema.on('theme', function () { g.theme(); }); } catch (x) { /* ignore */ }
    fit();
    return g;
  }

  /** progress(count, opts) → the levels and stars of a game: { level, won[], stars(), win(score), go(i), next(), save(extra), restore(state) }
      and report({score, passed, detail, say}) → noema.result + noema.announce + noema.event('result') */
  function progress(count, opts) {
    opts = opts || {};
    var P = {
      count: count, level: 0, won: [], best: [], extra: {},
      stars: function () { var s = ''; for (var i = 0; i < count; i++) s += P.won[i] ? '★' : '☆'; return s; },
      go: function (i) { P.level = Math.max(0, Math.min(count - 1, i | 0)); P.save(); return P; },
      next: function () { return P.go(P.level + 1); },
      win: function (score) { P.won[P.level] = true; P.best[P.level] = Math.max(P.best[P.level] || 0, score == null ? 1 : score); P.save(); return P; },
      save: function (extra) { if (extra) for (var k in extra) P.extra[k] = extra[k];
        try { window.noema && window.noema.saveState({ level: P.level, won: P.won, best: P.best, extra: P.extra }); } catch (x) { /* ignore */ } return P; },
      restore: function (st) { st = st || (window.noema && window.noema.state); if (!st || !Array.isArray(st.won)) return false;
        P.level = Math.max(0, Math.min(count - 1, st.level | 0)); P.won = st.won.slice(0, count).map(Boolean); P.best = Array.isArray(st.best) ? st.best.slice(0, count) : []; P.extra = st.extra || {}; return true; },
      report: function (r) {
        try {
          if (window.noema) {
            window.noema.result({ score: Math.max(0, Math.min(1, +r.score || 0)), passed: !!r.passed, detail: String(r.detail || '').slice(0, 500) });
            window.noema.event('result', { level: P.level + 1, score: r.score, passed: !!r.passed });
            if (r.say) window.noema.announce(r.say);
          }
        } catch (x) { /* ignore */ }
        return P;
      }
    };
    for (var i = 0; i < count; i++) { P.won.push(false); P.best.push(0); }
    return P;
  }

  /** modelBytes(key) → the bytes of one of the activity's approved .glb models (the app puts each one in the frame as a data
      block <script type="application/x-noema-glb" id="noema-model-KEY">, base64), or null */
  function modelBytes(key) {
    var el = document.getElementById('noema-model-' + key);
    if (!el || el.getAttribute('type') !== 'application/x-noema-glb') return null;
    var s = atob((el.textContent || '').replace(/\s+/g, '')), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }

  var hit = {
    circle: function (p, x, y, r) { return Math.hypot(p.x - x, p.y - y) <= r; },
    rect: function (p, x, y, w, h) { return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h; },
    seg: function (p, x1, y1, x2, y2, tol) { var dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy, t = L ? ((p.x - x1) * dx + (p.y - y1) * dy) / L : 0;
      t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy)) <= tol; }
  };

  /** physics(game, opts) → 2D rigid bodies on planck.js (kit "physics2d"; SI units: metres, kilograms, seconds):
      { planck, world, add: {box, circle, poly, edge, ground}, joint: {revolute, distance, weld, rope, prismatic}, bodies,
        drag(opts), pick(p), remove(b), draw(d), step(dt) } — stepped by the game's loop and drawn on its 'draw' unless opts.auto false */
  function physics(game, opts) {
    var pl = window.planck;
    if (!pl) throw new Error('NoemaGame.physics needs the kit "physics2d" (planck.js): list it in "kits"');
    opts = opts || {};
    var world = new pl.World({ gravity: pl.Vec2(0, opts.gravity == null ? -9.81 : opts.gravity) });
    var bodies = [], mouse = null, ground = world.createBody();
    function style(b, s) { b.setUserData({ fill: s.fill || (s.static ? 'muted' : 'hi'), stroke: s.stroke || null, data: s.data, hidden: !!s.hidden, label: s.label }); return b; }
    function body(x, y, s) { return world.createBody({ type: s.static ? 'static' : s.kinematic ? 'kinematic' : 'dynamic', position: pl.Vec2(x, y), angle: s.angle || 0,
      bullet: !!s.bullet, linearDamping: s.damping || 0, angularDamping: s.angularDamping || 0, fixedRotation: !!s.fixedRotation }); }
    function fix(s) { return { density: s.density == null ? 1 : s.density, friction: s.friction == null ? 0.5 : s.friction, restitution: s.restitution || 0, isSensor: !!s.sensor }; }
    var add = {
      box: function (x, y, w, h, s) { s = s || {}; var b = body(x, y, s); b.createFixture(pl.Box(w / 2, h / 2), fix(s)); bodies.push(style(b, s)); return b; },
      circle: function (x, y, r, s) { s = s || {}; var b = body(x, y, s); b.createFixture(pl.Circle(r), fix(s)); bodies.push(style(b, s)); return b; },
      poly: function (x, y, pts, s) { s = s || {}; var b = body(x, y, s), v = []; for (var i = 0; i + 1 < pts.length; i += 2) v.push(pl.Vec2(pts[i], pts[i + 1])); b.createFixture(pl.Polygon(v), fix(s)); bodies.push(style(b, s)); return b; },
      edge: function (x1, y1, x2, y2, s) { s = s || {}; s.static = true; var b = body(0, 0, s); b.createFixture(pl.Edge(pl.Vec2(x1, y1), pl.Vec2(x2, y2)), fix(s)); bodies.push(style(b, s)); return b; },
      ground: function (y, x0, x1, s) { s = s || {}; return add.edge(x0 == null ? -1e3 : x0, y || 0, x1 == null ? 1e3 : x1, y || 0, s); }
    };
    var joint = {
      revolute: function (a, b, x, y, s) { s = s || {}; return world.createJoint(pl.RevoluteJoint({ enableLimit: s.lower != null, lowerAngle: s.lower || 0, upperAngle: s.upper || 0,
        enableMotor: s.motor != null, motorSpeed: s.motor || 0, maxMotorTorque: s.torque || 0 }, a || ground, b, pl.Vec2(x, y))); },
      distance: function (a, b, pa, pb, s) { s = s || {}; return world.createJoint(pl.DistanceJoint({ frequencyHz: s.hz || 0, dampingRatio: s.damping || 0 }, a || ground, b, pl.Vec2(pa[0], pa[1]), pl.Vec2(pb[0], pb[1]))); },
      weld: function (a, b, x, y) { return world.createJoint(pl.WeldJoint({}, a || ground, b, pl.Vec2(x, y))); },
      rope: function (a, b, pa, pb, max) { return world.createJoint(pl.RopeJoint({ maxLength: max, localAnchorA: pl.Vec2(pa[0], pa[1]), localAnchorB: pl.Vec2(pb[0], pb[1]) }, a || ground, b)); },
      prismatic: function (a, b, x, y, ax, ay, s) { s = s || {}; return world.createJoint(pl.PrismaticJoint({ enableLimit: s.lower != null, lowerTranslation: s.lower || 0, upperTranslation: s.upper || 0 }, a || ground, b, pl.Vec2(x, y), pl.Vec2(ax, ay))); }
    };
    function pick(p) { var found = null; world.queryAABB(pl.AABB(pl.Vec2(p.x - 1e-3, p.y - 1e-3), pl.Vec2(p.x + 1e-3, p.y + 1e-3)), function (f) {
      if (f.getBody().isDynamic() && f.testPoint(pl.Vec2(p.x, p.y))) { found = f.getBody(); return false; } return true; }); return found; }
    function draw(d) {
      for (var b = world.getBodyList(); b; b = b.getNext()) {
        var u = b.getUserData() || {}; if (u.hidden) continue;
        var pos = b.getPosition(), a = b.getAngle(), c = Math.cos(a), s = Math.sin(a);
        for (var f = b.getFixtureList(); f; f = f.getNext()) {
          var sh = f.getShape(), t = sh.getType(), st = { fill: u.fill, stroke: u.stroke || 'ink', w: 1.2 };
          if (t === 'circle') { var cc = sh.getCenter(); var cx = pos.x + c * cc.x - s * cc.y, cy = pos.y + s * cc.x + c * cc.y; d.circle(cx, cy, sh.getRadius(), st); d.line(cx, cy, cx + c * sh.getRadius(), cy + s * sh.getRadius(), { stroke: 'card', w: 1.5 }); }
          else if (t === 'polygon') { var vs = sh.m_vertices, pts = []; for (var i = 0; i < vs.length; i++) pts.push(pos.x + c * vs[i].x - s * vs[i].y, pos.y + s * vs[i].x + c * vs[i].y); d.poly(pts, st); }
          else if (t === 'edge') { var v1 = sh.m_vertex1, v2 = sh.m_vertex2; d.line(pos.x + v1.x, pos.y + v1.y, pos.x + v2.x, pos.y + v2.y, { stroke: u.fill === 'muted' ? 'ink2' : u.fill, w: 2 }); }
        }
        if (u.label) d.text(u.label, pos.x, pos.y, { fill: 'card', size: 12, bold: true });
      }
      if (mouse) { var A = mouse.getAnchorA(), Bp = mouse.getTarget(); d.line(A.x, A.y, Bp.x, Bp.y, { stroke: 'hi', w: 1.5, dash: [4, 4] }); }
    }
    var dragOpts = null;
    function drag(o) {
      dragOpts = o || {};
      game.on('down', function (p) { var b = pick(p); if (!b || (dragOpts.filter && !dragOpts.filter(b))) return; mouse = world.createJoint(pl.MouseJoint({ maxForce: (dragOpts.force || 1000) * b.getMass() }, ground, b, pl.Vec2(p.x, p.y))); b.setAwake(true); if (dragOpts.onStart) dragOpts.onStart(b, p); });
      game.on('drag', function (p) { if (mouse) mouse.setTarget(pl.Vec2(p.x, p.y)); });
      var end = function (p) { if (!mouse) return; var b = mouse.getBodyB(); world.destroyJoint(mouse); mouse = null; if (dragOpts.onDrop) dragOpts.onDrop(b, p); };
      game.on('up', end); game.on('cancel', end);
      return P;
    }
    var P = { planck: pl, world: world, add: add, joint: joint, bodies: bodies, pick: pick, draw: draw, drag: drag, ground: ground,
      remove: function (b) { var i = bodies.indexOf(b); if (i >= 0) bodies.splice(i, 1); world.destroyBody(b); },
      step: function (dt) { world.step(dt, 8, 3); } };
    if (opts.auto !== false) { game.on('update', function (dt) { P.step(dt); }); game.on('draw', function (d) { draw(d); }); }
    return P;
  }

  /** three(canvas, opts) → a 3D world on three.js (kit "three"), or null where WebGL is missing: { THREE, game, renderer, scene,
      camera, color(role), material(role, opts), add(mesh), orbit(opts), pick(p), render() } — the game's loop renders every frame */
  function three(canvas, opts) {
    var T = window.THREE;
    if (!T) throw new Error('NoemaGame.three needs the kit "three" (three.js): list it in "kits"');
    opts = opts || {};
    var renderer;
    try {
      var probe = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!probe) return null;
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, context: probe });
    } catch (e) { return null; }
    var game = create(canvas, { view: [-1, 1, -opts.aspect || -0.62, opts.aspect || 0.62], aspect: opts.aspect || 0.62, maxHeight: opts.maxHeight || 460, context: 'none', step: opts.step });
    var scene = new T.Scene(), camera = new T.PerspectiveCamera(opts.fov || 45, 1, 0.05, 500);
    camera.position.set.apply(camera.position, opts.eye || [4, 3, 6]);
    var target = new T.Vector3().fromArray(opts.target || [0, 0, 0]); camera.lookAt(target);
    var hemi = new T.HemisphereLight(0xffffff, 0x444444, 1.4), sun = new T.DirectionalLight(0xffffff, 1.6);
    sun.position.set(5, 10, 7); scene.add(hemi, sun);
    function col(role) { return new T.Color(game.color(role)); }
    function resize() { var s = game.size; renderer.setPixelRatio(s.r); renderer.setSize(s.w, s.h, false); camera.aspect = s.w / s.h; camera.updateProjectionMatrix(); }
    function bg() { scene.background = col(opts.background || 'bg2'); }
    game.on('resize', function () { resize(); });
    game.on('theme', function () { bg(); });
    game.on('draw', function () { renderer.render(scene, camera); });
    bg(); resize();
    var ray = new T.Raycaster();
    var W = {
      THREE: T, game: game, renderer: renderer, scene: scene, camera: camera, target: target, sun: sun,
      color: col,
      material: function (role, o) { o = o || {}; return new T.MeshStandardMaterial({ color: col(role), roughness: o.roughness == null ? 0.6 : o.roughness, metalness: o.metalness || 0, transparent: o.opacity != null, opacity: o.opacity == null ? 1 : o.opacity }); },
      add: function (o) { scene.add(o); return o; },
      /** orbit({min, max, when(p), keys}): drag to turn the camera around the target (when(p): only where it says true), the wheel
          or +/- to zoom, the arrows to turn (keys: false leaves the arrows to the game) */
      orbit: function (o) {
        o = o || {}; var r = camera.position.distanceTo(target), th = Math.atan2(camera.position.x - target.x, camera.position.z - target.z), ph = Math.acos((camera.position.y - target.y) / r), start = null;
        function place() { ph = Math.max(0.1, Math.min(Math.PI - 0.1, ph)); r = Math.max(o.min || 1, Math.min(o.max || 50, r));
          camera.position.set(target.x + r * Math.sin(ph) * Math.sin(th), target.y + r * Math.cos(ph), target.z + r * Math.sin(ph) * Math.cos(th)); camera.lookAt(target); }
        game.on('down', function (p) { if (!o.when || o.when(p)) start = { p: p, th: th, ph: ph }; });
        game.on('drag', function (p) { if (!start) return; th = start.th - (p.sx - start.p.sx) * 0.01; ph = start.ph - (p.sy - start.p.sy) * 0.01; place(); });
        game.on('up', function () { start = null; }); game.on('cancel', function () { start = null; });
        if (o.keys !== false) game.on('key', function (k) { if (k === 'ArrowLeft') th -= 0.08; else if (k === 'ArrowRight') th += 0.08; else if (k === 'ArrowUp') ph -= 0.08; else if (k === 'ArrowDown') ph += 0.08;
          else if (k === '+' || k === '=') r *= 0.9; else if (k === '-') r *= 1.1; else return false; place(); });
        canvas.addEventListener('wheel', function (ev) { ev.preventDefault(); r *= ev.deltaY > 0 ? 1.08 : 0.92; place(); }, { passive: false });
        place(); return W;
      },
      /** pick(p) → the first object under the pointer {object, point} (or null); objects: a list (default: the whole scene) */
      pick: function (p, objects) { ray.setFromCamera(new T.Vector2(p.nx, p.ny), camera); var h = ray.intersectObjects(objects || scene.children, true); return h.length ? h[0] : null; },
      render: function () { renderer.render(scene, camera); return W; },
      /** model(key, {add, at: [x, y, z], scale}) → a promise of one of the activity's approved .glb models ("models" in its registry
          entry, made with the skill's model_new.py): { scene, clips: [names], mixer, play(name, {loop, speed, fade}), stop(name),
          stopAll() } — its animation clips run on the game's loop */
      model: function (key, o) {
        o = o || {};
        var bytes = modelBytes(key);
        if (!bytes) return Promise.reject(new Error('NoemaGame: the activity has no model ' + JSON.stringify(key) + ' (list it in "models")'));
        if (!T.GLTFLoader) return Promise.reject(new Error('NoemaGame: this three.js kit has no GLTFLoader'));
        var loader = new T.GLTFLoader();
        // pictures inside a .glb become blob: images: an <img> may load them (img-src blob:), a fetch may not (connect-src 'none')
        loader.register(function (parser) { parser.textureLoader = new T.TextureLoader(parser.options.manager); return { name: 'noema_textures' }; });
        return new Promise(function (res, rej) {
          loader.parse(bytes.buffer, '', function (gltf) {
            var root = gltf.scene, mixer = new T.AnimationMixer(root), acts = {}, names = [];
            (gltf.animations || []).forEach(function (c) { acts[c.name] = mixer.clipAction(c); names.push(c.name); });
            if (o.at) root.position.fromArray(o.at);
            if (o.scale) root.scale.setScalar(o.scale);
            if (o.add !== false) scene.add(root);
            game.on('update', function (dt) { mixer.update(dt); });
            var M = {
              scene: root, clips: names, mixer: mixer, gltf: gltf,
              play: function (name, p) {
                p = p || {}; var a = acts[name]; if (!a) throw new Error('NoemaGame: the model ' + key + ' has no clip ' + JSON.stringify(name) + ' (' + names.join(', ') + ')');
                a.setLoop(p.loop === false ? T.LoopOnce : T.LoopRepeat, Infinity); a.clampWhenFinished = p.loop === false; a.timeScale = p.speed == null ? 1 : p.speed;
                a.reset(); if (p.fade) a.fadeIn(p.fade); a.play(); return a;
              },
              stop: function (name) { var a = acts[name]; if (a) a.stop(); return M; },
              stopAll: function () { mixer.stopAllAction(); return M; }
            };
            res(M);
          }, function (e) { rej(e instanceof Error ? e : new Error(String(e && e.message || e))); });
        });
      }
    };
    return W;
  }

  /** physics3d(opts) → a promise of 3D rigid bodies (kit "physics3d"): Jolt Physics (WebAssembly) where it starts, else cannon-es
      (pure JavaScript, the fallback) — the same interface either way: { engine: 'jolt' | 'cannon', add: {box, sphere, cylinder,
      ground}, link(body, mesh), step(dt), remove(body) }; each body: position(), quaternion(), velocity(), setVelocity(x, y, z),
      impulse(x, y, z), moveTo(x, y, z). SI units (metres, kilograms, seconds), y up. opts.game steps it on the game's loop;
      opts.engine 'cannon' asks for the fallback on purpose. */
  function physics3d(opts) {
    opts = opts || {};
    var gy = opts.gravity == null ? -9.81 : opts.gravity;
    var start = opts.engine !== 'cannon' && typeof window.NoemaJolt === 'function' && typeof WebAssembly === 'object'
      ? window.NoemaJolt(joltModule()).then(function (J) { return joltWorld(J, gy); }).catch(function () { return null; })
      : Promise.resolve(null);
    return start.then(function (P) {
      if (!P) {
        if (!window.CANNON) throw new Error('NoemaGame.physics3d needs the kit "physics3d": list it in "kits"');
        P = cannonWorld(window.CANNON, gy);
      }
      var links = [];
      P.link = function (b, mesh) { links.push([b, mesh]); sync1(b, mesh); return mesh; };
      function sync1(b, m) { var p = b.position(), q = b.quaternion(); m.position.set(p.x, p.y, p.z); m.quaternion.set(q.x, q.y, q.z, q.w); }
      var raw = P.step;
      P.step = function (dt) { raw(dt); for (var i = 0; i < links.length; i++) sync1(links[i][0], links[i][1]); };
      if (opts.game) opts.game.on('update', function (dt) { P.step(dt); });
      return P;
    });
  }
  // the kit carries Jolt's WebAssembly as base64 (window.NoemaJoltWasm): the frame has no network to fetch a .wasm file
  function joltModule() {
    return {
      print: function () {}, printErr: function () {},
      instantiateWasm: function (imports, done) {
        var s = atob(window.NoemaJoltWasm || ''), bytes = new Uint8Array(s.length);
        for (var i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
        WebAssembly.instantiate(bytes, imports).then(function (r) { done(r.instance); });
        return {};
      }
    };
  }
  function joltWorld(J, gy) {
    var MOVING = 1, STILL = 0;
    // Jolt's vectors live in WebAssembly memory: one scratch vector of each kind, set before each call (no leaks)
    var V = new J.Vec3(0, 0, 0), R = new J.RVec3(0, 0, 0);
    function v3(x, y, z) { V.Set(x, y, z); return V; }
    function r3(x, y, z) { R.Set(x, y, z); return R; }
    var st = new J.JoltSettings();
    var of = new J.ObjectLayerPairFilterTable(2); of.EnableCollision(STILL, MOVING); of.EnableCollision(MOVING, MOVING);
    var bp = new J.BroadPhaseLayerInterfaceTable(2, 2);
    bp.MapObjectToBroadPhaseLayer(STILL, new J.BroadPhaseLayer(0)); bp.MapObjectToBroadPhaseLayer(MOVING, new J.BroadPhaseLayer(1));
    st.mObjectLayerPairFilter = of; st.mBroadPhaseLayerInterface = bp;
    st.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, of, 2);
    var jolt = new J.JoltInterface(st); J.destroy(st);
    var sys = jolt.GetPhysicsSystem(), bi = sys.GetBodyInterface();
    sys.SetGravity(v3(0, gy, 0));
    function make(shape, x, y, z, s) {
      s = s || {};
      var fixed = !!s.static;
      var cs = new J.BodyCreationSettings(shape, r3(x || 0, y || 0, z || 0), J.Quat.prototype.sIdentity(), fixed ? J.EMotionType_Static : J.EMotionType_Dynamic, fixed ? STILL : MOVING);
      cs.mFriction = s.friction == null ? 0.5 : s.friction; cs.mRestitution = s.restitution || 0;
      if (!fixed && s.mass != null) { cs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; cs.mMassPropertiesOverride.mMass = s.mass; }
      var b = bi.CreateBody(cs); J.destroy(cs);
      bi.AddBody(b.GetID(), fixed ? J.EActivation_DontActivate : J.EActivation_Activate);
      var id = b.GetID();
      return {
        raw: b,
        position: function () { var p = b.GetPosition(); return { x: p.GetX(), y: p.GetY(), z: p.GetZ() }; },
        quaternion: function () { var q = b.GetRotation(); return { x: q.GetX(), y: q.GetY(), z: q.GetZ(), w: q.GetW() }; },
        velocity: function () { var v = b.GetLinearVelocity(); return { x: v.GetX(), y: v.GetY(), z: v.GetZ() }; },
        setVelocity: function (vx, vy, vz) { bi.SetLinearVelocity(id, v3(vx, vy, vz)); bi.ActivateBody(id); },
        impulse: function (ix, iy, iz) { bi.AddImpulse(id, v3(ix, iy, iz)); bi.ActivateBody(id); },
        moveTo: function (px, py, pz) { bi.SetPosition(id, r3(px, py, pz), J.EActivation_Activate); }
      };
    }
    var P = {
      engine: 'jolt', Jolt: J, system: sys,
      add: {
        box: function (x, y, z, w, h, d, s) { return make(new J.BoxShape(v3(w / 2, h / 2, d / 2), Math.min(0.05, w / 4, h / 4, d / 4), null), x, y, z, s); },
        sphere: function (x, y, z, r, s) { return make(new J.SphereShape(r, null), x, y, z, s); },
        cylinder: function (x, y, z, r, h, s) { return make(new J.CylinderShape(h / 2, r, Math.min(0.05, r / 4), null), x, y, z, s); },
        ground: function (y, s) { s = s || {}; s.static = true; return make(new J.BoxShape(v3(500, 0.5, 500), 0.05, null), 0, (y || 0) - 0.5, 0, s); }
      },
      remove: function (b) { var id = b.raw.GetID(); bi.RemoveBody(id); bi.DestroyBody(id); },
      step: function (dt) { jolt.Step(dt, dt > 1 / 55 ? 2 : 1); }
    };
    return P;
  }
  function cannonWorld(C, gy) {
    var world = new C.World({ gravity: new C.Vec3(0, gy, 0) });
    world.broadphase = new C.SAPBroadphase(world); world.allowSleep = true;
    function make(shape, x, y, z, s) {
      s = s || {};
      var b = new C.Body({ mass: s.static ? 0 : s.mass == null ? 1 : s.mass, shape: shape, position: new C.Vec3(x || 0, y || 0, z || 0),
        material: new C.Material({ friction: s.friction == null ? 0.5 : s.friction, restitution: s.restitution || 0 }), linearDamping: 0.01, angularDamping: 0.01 });
      world.addBody(b);
      return {
        raw: b,
        position: function () { return { x: b.position.x, y: b.position.y, z: b.position.z }; },
        quaternion: function () { return { x: b.quaternion.x, y: b.quaternion.y, z: b.quaternion.z, w: b.quaternion.w }; },
        velocity: function () { return { x: b.velocity.x, y: b.velocity.y, z: b.velocity.z }; },
        setVelocity: function (vx, vy, vz) { b.velocity.set(vx, vy, vz); b.wakeUp(); },
        impulse: function (ix, iy, iz) { b.applyImpulse(new C.Vec3(ix, iy, iz)); b.wakeUp(); },
        moveTo: function (px, py, pz) { b.position.set(px, py, pz); b.wakeUp(); }
      };
    }
    return {
      engine: 'cannon', CANNON: C, world: world,
      add: {
        box: function (x, y, z, w, h, d, s) { return make(new C.Box(new C.Vec3(w / 2, h / 2, d / 2)), x, y, z, s); },
        sphere: function (x, y, z, r, s) { return make(new C.Sphere(r), x, y, z, s); },
        cylinder: function (x, y, z, r, h, s) { return make(new C.Cylinder(r, r, h, 16), x, y, z, s); },
        ground: function (y, s) { s = s || {}; s.static = true; return make(new C.Box(new C.Vec3(500, 0.5, 500)), 0, (y || 0) - 0.5, 0, s); }
      },
      remove: function (b) { world.removeBody(b.raw); },
      step: function (dt) { world.step(dt, dt, 2); }
    };
  }

  window.NoemaGame = Object.freeze({ version: 1, create: create, progress: progress, hit: hit, physics: physics, three: three, physics3d: physics3d, model: modelBytes, ease: EASE, reducedMotion: reduced });
})();
