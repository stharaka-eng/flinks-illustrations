/*! Flinks instant-bank-verification – single-file embed (Shadow DOM web component <flinks-instant-bank-verification>) */
/*!
 * Flinks animation runtime (shared by every illustration; inlined into each package's animation.js).
 * Vanilla JS, no dependencies. Provides: scaling, lifecycle (visibility / viewport / reduced motion),
 * cancellable timers, duplicate-init protection and a small public API.
 */
(function (global) {
  'use strict';

  var DEFAULT_FRAME = [720, 500];
  var registry = global.FlinksAnimations = global.FlinksAnimations || {};
  var SCRIPT_BASE = (function () {
    try { var s = document.currentScript && document.currentScript.src; return s ? s.slice(0, s.lastIndexOf('/') + 1) : ''; }
    catch (e) { return ''; }
  })();

  /* ---------- font (registered at document level; @font-face is ignored inside shadow roots) ---------- */
  var DEFAULT_FONTS = [['Flinks Inter', 400, 'inter-latin-400-normal'], ['Flinks Inter', 500, 'inter-latin-500-normal'],
                       ['Flinks Inter', 600, 'inter-latin-600-normal'], ['Flinks Inter', 700, 'inter-latin-700-normal']];
  function ensureFont(base, fonts) {
    fonts.forEach(function (f) {
      var id = 'flx-font-' + f[2]; if (document.getElementById(id)) return;
      var st = document.createElement('style'); st.id = id;
      st.textContent = "@font-face{font-family:'" + f[0] + "';font-style:normal;font-weight:" + f[1] + ";font-display:swap;src:url(" + base + f[2] + ".woff2) format('woff2');}";
      (document.head || document.documentElement).appendChild(st);
    });
  }
  function fontsReady(fonts) {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var loads = fonts.map(function (f) { return document.fonts.load(f[1] + " 16px '" + f[0] + "'").catch(function () {}); });
    return Promise.race([Promise.all(loads), new Promise(function (r) { setTimeout(r, 2500); })]);
  }

  /* ---------- instance ---------- */
  function mount(root, def, opts) {
    if (!root) return null;
    if (root.__flx) return root.__flx;                       // never initialise twice
    opts = opts || {};
    var o = {
      autoplay: opts.autoplay !== false && root.getAttribute('data-autoplay') !== 'false',
      isStatic: !!opts.static || root.hasAttribute('data-static'),
      respectRM: opts.respectReducedMotion !== false && root.getAttribute('data-respect-reduced-motion') !== 'false',
      font: opts.font || root.getAttribute('data-font') || 'auto',
      fontBase: opts.fontBase || root.getAttribute('data-font-base') || def.fontBase || (SCRIPT_BASE + '../assets/fonts/')
    };
    if (o.fontBase.slice(-1) !== '/') o.fontBase += '/';
    var fonts = def.fonts || DEFAULT_FONTS;
    if (o.font !== 'none') ensureFont(o.fontBase, fonts);
    if (o.respectRM) root.setAttribute('data-flx-respect-rm', '');

    var FRAME_W = (def.frame || DEFAULT_FRAME)[0], FRAME_H = (def.frame || DEFAULT_FRAME)[1];
    var q = function (sel) { return root.querySelector(sel); };
    var gen = 0, timers = [], rafs = [], mode = '', destroyed = false;
    var scale = 1, inView = true, pageVisible = !document.hidden, playing = o.autoplay, ready = false;
    var mql = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

    var ctx = {
      root: root, q: q, qa: function (s) { return [].slice.call(root.querySelectorAll(s)); },
      scale: function () { return scale; },
      sleep: function (ms) {                                  // cancelled sleeps never resolve -> async loop is simply dropped
        var my = gen;
        return new Promise(function (res) { timers.push(setTimeout(function () { if (my === gen) res(); }, ms)); });
      },
      after: function (ms, fn) { var my = gen; timers.push(setTimeout(function () { if (my === gen) fn(); }, ms)); },
      raf: function (fn) { var my = gen, id = requestAnimationFrame(function (t) { if (my === gen) fn(t); }); rafs.push(id); return id; },
      alive: function () { return !destroyed; }
    };
    def.setup && def.setup(ctx);

    function layout() {
      var w = root.clientWidth, h = root.clientHeight;
      if (!w || !h) return;
      var s = Math.min(w / FRAME_W, h / FRAME_H);
      scale = s;
      root.style.setProperty('--flx-s', String(s));
      root.style.setProperty('--flx-tx', ((w - FRAME_W * s) / 2) + 'px');
      root.style.setProperty('--flx-ty', ((h - FRAME_H * s) / 2) + 'px');
    }
    layout();
    var ro = global.ResizeObserver ? new ResizeObserver(layout) : null;
    if (ro) ro.observe(root); else global.addEventListener('resize', layout);

    function cancelAll() {
      gen++;
      timers.forEach(clearTimeout); timers = [];
      rafs.forEach(cancelAnimationFrame); rafs = [];
    }
    function wantStatic() { return o.isStatic || (o.respectRM && mql && mql.matches); }
    function sync() {
      if (destroyed || !ready) return;
      var next = wantStatic() ? 'static' : (playing && inView && pageVisible ? 'run' : 'idle');
      if (next === mode) return;
      cancelAll(); mode = next;
      root.classList.toggle('is-static', next === 'static');
      if (next === 'static') def.final(ctx);
      else if (next === 'idle') def.reset(ctx);
      else { def.reset(ctx); def.run(ctx); }
    }

    var io = null;
    if (global.IntersectionObserver) {
      io = new IntersectionObserver(function (es) { inView = es[es.length - 1].isIntersecting; sync(); });
      io.observe(root);
    }
    function onVis() { pageVisible = !document.hidden; sync(); }
    document.addEventListener('visibilitychange', onVis);
    function onRM() { sync(); }
    if (mql) { mql.addEventListener ? mql.addEventListener('change', onRM) : mql.addListener(onRM); }

    var api = {
      root: root,
      play: function () { playing = true; sync(); },
      pause: function () { playing = false; sync(); },
      destroy: function () {
        if (destroyed) return; destroyed = true; cancelAll();
        io && io.disconnect(); ro ? ro.disconnect() : global.removeEventListener('resize', layout);
        document.removeEventListener('visibilitychange', onVis);
        if (mql) { mql.removeEventListener ? mql.removeEventListener('change', onRM) : mql.removeListener(onRM); }
        def.reset(ctx); delete root.__flx;
      }
    };
    root.__flx = api;
    // First frame only after the font is available, so layout-dependent coordinates (cursor targets) are final.
    (o.font === 'none' ? Promise.resolve() : fontsReady(fonts)).then(function () {
      if (destroyed) return; ready = true; layout(); def.reset(ctx); sync();
      root.setAttribute('data-flx-ready', '');   // reveal only once the first frame state is in place (no flash, no transition from the markup state)
    });
    return api;
  }

  registry.register = function (name, rootClass, def) {
    registry[name] = {
      mount: function (root, opts) { return mount(root, def, opts); },
      autoInit: function (scope) {
        [].slice.call((scope || document).querySelectorAll('.' + rootClass)).forEach(function (r) { mount(r, def); });
      }
    };
    // Auto-initialise markup that is already on the page (light-DOM embeds)
    function init() { registry[name].autoInit(document); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    return registry[name];
  };
})(window);

/* ===== Flinks · "How Flinks can help" cards — shared engine port (original-howhelp/a*.html: anim-js + __EFA/__EFH) =====
   1:1 with the original helpers (pre/V/Hd/cnt/press/cursor/ctr/C0-C2 and the run loop), with these production changes:
   - all timers / rAF go through the runtime (cancellable, pause-safe); no setTimeout/performance state outside it
   - forced reflows (void el.offsetWidth) replaced by two nested rAF ticks
   - class names carry the flx- prefix (helper accepts original selectors, e.g. '.abs.a', and prefixes them)
   - per-instance state (no window._ct / document-level lookups) so several instances can live on one page */
(function (global) {
  var P = function (sel) { return sel.replace(/\.([A-Za-z_][\w-]*)/g, '.flx-$1'); };
  var ANCLS = ['flx-an', 'flx-an-r', 'flx-an-l', 'flx-an-dn', 'flx-an-pop', 'flx-an-grow', 'flx-an-slow', 'flx-v'];
  global.FlinksHH = function (c) {
    var stage = c.q('.flx-stage'), canvas = c.q('.flx-canvas'), cursor = null;
    var h = {
      q: function (sel) { return c.q(P(sel)); },
      $: function (sel) { return c.qa(P(sel)); },
      pre: function (sel, cls) {
        return h.$(sel).map(function (e) {
          e.classList.add('flx-an'); if (cls) cls.split(' ').forEach(function (k) { if (k) e.classList.add('flx-' + k); });
          e.classList.remove('flx-v'); e.style.transitionDelay = '0ms'; return e;
        });
      },
      V: function (els, gap) { [].concat(els).forEach(function (e, i) { e.style.transitionDelay = ((gap || 0) * i) + 'ms'; e.classList.add('flx-v'); }); },
      Hd: function (els) { [].concat(els).forEach(function (e) { e.style.transitionDelay = '0ms'; e.classList.remove('flx-v'); }); },
      cnt: function (el, to, dec, dur, p) {
        var s = performance.now();
        (function f(n) {
          var k = Math.min(1, (n - s) / dur); k = 1 - Math.pow(1 - k, 3);
          el.textContent = p + (to * k).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
          if (k < 1) c.raf(f);
        })(s);
      },
      press: function (el) { el.classList.add('flx-press'); c.after(220, function () { el.classList.remove('flx-press'); }); },
      cur: function () {
        if (!cursor) {
          cursor = document.createElement('div'); cursor.setAttribute('data-flx', 'cur');
          cursor.innerHTML = '<svg width="22" height="26" viewBox="0 0 22 26" style="width:22px;height:26px;flex:none"><path d="M2 1.5v19l5.2-4.6 3.6 8 3.2-1.4-3.5-7.8H18z" fill="#1B1B3C" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
          canvas.appendChild(cursor);
        }
        return cursor;
      },
      curTo: function (el, ms, from) {
        var cu = h.cur(), cr = canvas.getBoundingClientRect(), s = cr.width / canvas.offsetWidth, r = el.getBoundingClientRect();
        var px = (r.left - cr.left + r.width * .5) / s, py = (r.top - cr.top + r.height * .55) / s;
        var end = 'translate(' + px + 'px,' + py + 'px)';
        if (from) {                                              // glide in from a start offset with the Web Animations API (the original jumped there and forced a reflow)
          cu.style.transition = 'opacity .3s'; cu.style.opacity = 1; cu.style.transform = end;
          cu.animate([{ transform: 'translate(' + (px + from[0]) + 'px,' + (py + from[1]) + 'px)' }, { transform: end }], { duration: ms, easing: 'cubic-bezier(.45,0,.2,1)' });
        } else {
          cu.style.transition = 'transform ' + ms + 'ms cubic-bezier(.45,0,.2,1),opacity .3s'; cu.style.opacity = 1; cu.style.transform = end;
        }
      },
      curHide: function () { var cu = h.cur(); cu.style.transition = 'opacity .3s'; cu.style.opacity = 0; },
      click: function (el) {
        var cu = h.cur(); cu.classList.remove('flx-clk'); cu.classList.add('flx-clk');
        c.after(500, function () { cu.classList.remove('flx-clk'); }); if (el) h.press(el);
      },
      ctr: function (sel) {
        var e = h.q(sel);
        return { e: e, dx: Math.round((canvas.offsetWidth - e.offsetWidth) / 2 - e.offsetLeft), dy: Math.round((canvas.offsetHeight - e.offsetHeight) / 2 - e.offsetTop) };
      },
      C0: function (o) { o.e.classList.add('flx-mv'); o.e.style.transform = 'translate(' + o.dx + 'px,' + o.dy + 'px)'; },
      C2: function (o) { o.e.classList.add('flx-mv'); o.e.style.transform = 'translate(' + o.dx + 'px,0px)'; },
      C1: function (o) { o.e.classList.add('flx-mv'); o.e.style.transform = 'translate(0px,0px)'; },
      /* initial-state snap: transitions off until the first frame has been flushed (the original's html.nt + reflow) */
      begin: function () { stage.classList.add('flx-nt'); },
      /* back to the markup state (= the original's reduced-motion / static render) */
      finish: function () {
        stage.classList.remove('flx-nt');
        c.qa('.flx-an').forEach(function (e) { ANCLS.forEach(function (k) { e.classList.remove(k); }); e.style.transitionDelay = ''; });
        c.qa('.flx-mv').forEach(function (e) { e.classList.remove('flx-mv'); e.style.transform = ''; });
        if (cursor) { cursor.remove(); cursor = null; }
      },
      /* original run(): init (snapped) -> next frame -> enable transitions -> absolute-time steps -> out() -> 1.6 s -> repeat */
      run: function (cfg, reinit) {
        function cycle(first) {
          if (!first) reinit(c);
          c.raf(function () { c.raf(function () {
            stage.classList.remove('flx-nt');
            cfg.steps.forEach(function (s) { c.after(s[0], s[1]); });
            c.after(cfg.len, function () { cfg.out(); c.after(1600, function () { cycle(false); }); });
          }); });
        }
        cycle(true);          // the original's 300 ms pre-init pause only exposed the unstyled markup; the runtime already hides it until the first frame is set
      }
    };
    return h;
  };
})(window);

/* ===== Flinks · "The Flinks difference" cards — extra helper set (original-flinksdiff/a*.html card scripts: fx/fs/ff states, typ, fire, nodots, clr) =====
   Prepended after _hh.js. 1:1 with the originals, except: timers go through the runtime (c.after, cancellable); the TM list is a generation counter (clr()). */
(function (global) {
  global.FlinksFD = function (c, h) {
    var g = 0;
    var f = {
      T: function (ms, fn) { var my = g; c.after(ms, function () { if (my === g) fn(); }); },
      clr: function () { g++; },
      nofx: function () { h.$('.fx,.ff').forEach(function (x) { x.classList.remove('flx-fx'); x.classList.remove('flx-ff'); }); },
      fxH: function (e) { e = [].concat(e); e.forEach(function (x) { x.classList.add('flx-fx'); }); h.Hd(e); },
      fsH: function (e) { e = [].concat(e); e.forEach(function (x) { x.classList.add('flx-fs'); }); h.Hd(e); },
      nofs: function () { h.$('.fs').forEach(function (x) { x.classList.remove('flx-fs'); }); },
      fxV: function (e, gap) { e = [].concat(e); e.forEach(function (x) { x.classList.add('flx-fx'); }); h.V(e, gap); },
      fire: function (el, p, dur) {
        el.style.offsetPath = "path('" + p + "')";
        el.animate([{ offsetDistance: '0%', opacity: 1 }, { offsetDistance: '100%', opacity: 1 }], { duration: dur, easing: 'ease-in-out' });
      },
      typ: function (el, txt, dur) { for (var k = 1; k <= txt.length; k++) (function (k) { f.T(dur * k / txt.length, function () { el.textContent = txt.slice(0, k); }); })(k); },
      nodots: function () { h.$('.dt').forEach(function (d) { d.getAnimations().forEach(function (a) { a.cancel(); }); }); },
      /* back to the markup state for the static / reduced-motion frame */
      reset: function () { f.clr(); f.nofx(); f.nofs(); f.nodots(); h.$('.dt').forEach(function (d) { d.style.offsetPath = ''; }); }
    };
    return f;
  };
})(window);

/* ===== Flinks · Instant bank verification (The Flinks difference, card 05) — animation logic. Sequence/timings 1:1 with original-flinksdiff/a5.html ===== */
(function () {
  function build(c, h) {
    var f = FlinksFD(c, h), mp, bn, rc, rcf, ld, fb, fa, fbx, s5, ck, RC0, ldDone = false;
    function both(e) { e.classList.add('flx-an', 'flx-an-f', 'flx-v'); e.style.transitionDelay = '0ms'; }
    /* original: transition none -> set -> forced reflow -> transition ''. Here the transition comes back two frames later (during init the stage snap class already disables transitions). */
    function down(sync) {
      rc.style.transition = 'none'; rc.style.transform = 'translate(0px,66px)';
      if (sync) rc.style.transition = ''; else c.raf(function () { c.raf(function () { rc.style.transition = ''; }); });
    }
    return {
      len: 11100,
      init: function () {
        h.cur(); h.curHide(); f.nofx(); f.nodots(); f.clr();
        fa = h.pre('.f5a', 'an an-f')[0]; fbx = h.pre('.f5b', 'an an-f')[0];
        s5 = h.$('.s5'); s5.forEach(both);
        rc = h.$('.rc')[0]; if (RC0 === undefined) RC0 = rc.style.transform; down(true);
        rcf = h.pre('.rcf', 'an an-f')[0]; fb = h.$('.fmb')[0];
        /* the runtime snaps the first frame twice; the original ran init once, so do the remove-v/add-v pair only once per cycle (no visible effect, keeps the mutation log identical) */
        if (!ldDone) { ld = h.pre('.ld5', 'an an-f')[0]; ld.classList.add('flx-v'); ldDone = true; }
        ck = h.pre('.ck', 'an an-pop')[0]; mp = h.pre('.mp', 'an an-pop')[0]; bn = h.pre('.bn', 'an an-slow')[0];
      },
      steps: [[400, function () { f.fire(h.$('.dt')[0], 'M190 120V185', 700); }],
        [1150, function () { h.Hd(s5[0]); h.V(fa); }],
        [1550, function () { h.Hd(s5[1]); h.V(fbx); }],
        [2500, function () { f.fire(h.$('.dt')[1], 'M190 320V385', 800); }],
        [3250, function () { h.press(fb); }],
        [3500, function () { f.fire(h.$('.dt')[2], 'M240 385.5H390', 1000); }],
        [4400, function () { h.Hd(ld); h.V(rcf); }],
        [5100, function () { rc.style.transform = 'translate(0px,0px)'; }],
        [6200, function () { h.V(ck); }], [6600, function () { h.V(mp); }], [7000, function () { h.V(bn); }],
        [9900, function () { f.fxH(bn); f.fxH(mp); f.fxH(ck); }],
        [10200, function () { f.fxH(rcf); f.fxV(ld); f.fxH(fa); f.fxH(fbx); f.fxV(s5); f.T(400, function () { down(false); }); }]],
      out: function () { ldDone = false; f.fxH(bn); f.fxH(mp); f.fxH(ck); f.fxH(rcf); f.fxV(ld); f.fxH(fa); f.fxH(fbx); f.fxV(s5); },
      fin: function () { ldDone = false; f.reset(); if (rc) { rc.style.transition = ''; if (RC0 !== undefined) rc.style.transform = RC0; } h.$('.s5').forEach(function (w) { w.classList.remove('flx-an-f'); }); }
    };
  }
  function setup(c) { c.h = FlinksHH(c); c.cfg = build(c, c.h); }
  function reset(c) { c.h.begin(); c.cfg.init(); }
  function final(c) { c.h.finish(); c.cfg.fin(); }
  function run(c) { c.h.run(c.cfg, reset); }
  window.FlinksAnimations.register('instant-bank-verification', 'flx-instant-bank-verification', { setup: setup, reset: reset, final: final, run: run });
})();


(function(){
  var TAG='flinks-instant-bank-verification', ROOT='flx-instant-bank-verification';
  var MARKUP="<div class=\"flx-instant-bank-verification\" role=\"img\" aria-label=\"Animation: an account holder is matched against the bank record, and a verification result card with a check, a map pin and a banner appears.\"> <div class=\"flx-scaler\" aria-hidden=\"true\"> <div class=\"flx-stage\" data-flx=\"stage\"><div class=\"flx-canvas\" data-flx=\"canvas\" style=\"width:720px;height:500px\"><div class=\"flx-abs\" style=\"left:0.0px;top:0.0px;width:720.0px;height:500.0px;border-radius:24.0px;box-sizing:border-box;background:#eafaff;overflow:hidden;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 720 500\" style=\"left:0;top:0;width:720px;height:500px;z-index:0\" fill=\"none\" stroke=\"#8FD6F2\" stroke-width=\"2.2\" stroke-linejoin=\"round\"><path d=\"M190 136V165\"/><path d=\"M190 340V369\"/><path d=\"M254 385.5H369\"/></svg><i class=\"flx-dt\"></i><i class=\"flx-dt\"></i><i class=\"flx-dt\"></i><div class=\"flx-abs\" style=\"left:49.0px;top:100.0px;width:270.0px;height:36.0px;border-radius:999.0px;box-sizing:border-box;background:#ffffff;box-shadow:0 7px 16px -7px rgba(0,172,228,0.17);\"></div><div class=\"flx-abs\" style=\"left:49.0px;top:100.0px;width:36.0px;height:36.0px;border-radius:999.0px;box-sizing:border-box;background:linear-gradient(150deg,#7FD3F0,#00ACE4);\"></div><div class=\"flx-abs\" style=\"left:60.8px;top:112.0px;white-space:nowrap;font-size:10.7px;line-height:12.1px;font-weight:600;color:#ffffff;letter-spacing:0.0px\">RR</div><div class=\"flx-abs\" style=\"left:93.0px;top:110.3px;white-space:nowrap;font-size:13.3px;line-height:15.4px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">Rachel Raine</div><div class=\"flx-abs\" style=\"left:184.0px;top:107.5px;width:127.0px;height:21.0px;border-radius:999.0px;box-sizing:border-box;background:#e7f6ee;\"></div><div class=\"flx-abs\" style=\"left:196.0px;top:112.0px;white-space:nowrap;font-size:10.7px;line-height:12.1px;font-weight:600;color:#1e9b52;letter-spacing:0.0px\">Connected Account</div><div class=\"flx-abs\" style=\"left:49.0px;top:165.2px;width:290.4px;height:174.8px;border-radius:23.4px;box-sizing:border-box;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);box-shadow:0 26px 54px -18px rgba(0,172,228,.38),0 4px 14px rgba(27,27,60,.06)\"></div><div class=\"flx-abs\" style=\"left:52.6px;top:168.7px;width:283.3px;height:167.8px;border-radius:19.5px;box-sizing:border-box;background:#ffffff;overflow:hidden;\"></div><div class=\"flx-abs\" style=\"left:73.5px;top:189.7px;white-space:nowrap;font-size:16.9px;line-height:18.6px;font-weight:600;color:#1b1b3c;letter-spacing:-0.27px\">User-Provided Information</div><div class=\"flx-abs\" style=\"left:73.5px;top:228.5px;width:241.3px;height:37.1px;border-radius:10.7px;box-sizing:border-box;background:#ffffff;border:0.9px solid #d5dbe5;\"></div><div class=\"flx-abs flx-gr flx-skg flx-s5\"><div class=\"flx-abs flx-sk\" style=\"left:86.6px;top:242.0px;width:96px;height:11px\"></div></div><div class=\"flx-abs\" style=\"left:84.1px;top:222.9px;width:48.4px;height:11.3px;border-radius:0.0px;box-sizing:border-box;background:#ffffff;\"></div><div class=\"flx-abs\" style=\"left:87.3px;top:223.2px;white-space:nowrap;font-size:9.8px;line-height:11.3px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Full Name</div><div class=\"flx-abs flx-f5 flx-f5a\" style=\"left:86.6px;top:240.6px;white-space:nowrap;font-size:12.9px;line-height:13.7px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Rachel Raine</div><div class=\"flx-abs\" style=\"left:73.5px;top:278.5px;width:241.3px;height:37.1px;border-radius:10.7px;box-sizing:border-box;background:#ffffff;border:0.9px solid #d5dbe5;\"></div><div class=\"flx-abs flx-gr flx-skg flx-s5\"><div class=\"flx-abs flx-sk\" style=\"left:86.6px;top:292.0px;width:170px;height:11px\"></div></div><div class=\"flx-abs\" style=\"left:84.1px;top:272.9px;width:41.6px;height:11.3px;border-radius:0.0px;box-sizing:border-box;background:#ffffff;\"></div><div class=\"flx-abs\" style=\"left:87.3px;top:273.2px;white-space:nowrap;font-size:9.8px;line-height:11.3px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Address</div><div class=\"flx-abs flx-f5 flx-f5b\" style=\"left:86.6px;top:290.4px;white-space:nowrap;font-size:12.9px;line-height:13.7px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">123, Main St, Anytown, Canada</div><div class=\"flx-abs flx-gr flx-fmb\" style=\"transform-origin:194.1px 385.4px\"><div class=\"flx-abs\" style=\"left:134.0px;top:369.3px;width:120.2px;height:32.2px;border-radius:10.7px;box-sizing:border-box;background:#00ace4;box-shadow:0 7px 16px -7px rgba(0,172,228,0.7);\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:143.3px;top:377.3px;width:16.3px;height:16.3px;color:#ffffff;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><polygon points=\"13 2 3 14 12 14 11 22 21 10 12 10 13 2\"/></svg><div class=\"flx-abs\" style=\"left:165.2px;top:377.4px;white-space:nowrap;font-size:14.2px;line-height:16.2px;font-weight:600;color:#ffffff;letter-spacing:0.0px\">FieldMatch</div></div><div class=\"flx-abs\" style=\"left:368.7px;top:92.0px;width:303.3px;height:316.7px;border-radius:23.4px;box-sizing:border-box;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);box-shadow:0 26px 54px -18px rgba(0,172,228,.38),0 4px 14px rgba(27,27,60,.06)\"></div><div class=\"flx-abs\" style=\"left:372.3px;top:95.6px;width:296.2px;height:312.0px;border-radius:19.5px;box-sizing:border-box;background:#ffffff;overflow:hidden;\"></div><div class=\"flx-abs flx-gr flx-ld5\"><div class=\"flx-abs flx-spn\" style=\"left:502.4px;top:233.6px;width:36px;height:36px;border-radius:50%;border:3.5px solid #d9eef8;border-top-color:#00ACE4;box-sizing:border-box;animation-duration:.9s\"></div></div><div class=\"flx-abs flx-gr flx-rc flx-mv\"><div class=\"flx-abs flx-gr flx-rcf\"><div class=\"flx-abs\" style=\"left:489.4px;top:116.5px;width:61.9px;height:23.3px\"><svg style=\"width:100%;height:100%;display:block\" width=\"49\" height=\"21\" viewBox=\"0 0 49 21\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\"> <path d=\"M15.9092 11.0787V9.6651H17.0751C17.0835 7.75818 17.935 6.80382 19.6294 6.802C19.8544 6.80308 20.0788 6.8259 20.2994 6.87012V8.18429C20.177 8.16898 20.0538 8.16003 19.9305 8.1575C19.7635 8.14139 19.595 8.16044 19.4358 8.21342C19.2766 8.2664 19.1304 8.35216 19.0064 8.46513C18.8185 8.6705 18.7246 9.07057 18.7246 9.66535H20.2996V11.079H18.7241V16.5162H17.0746V11.079L15.9092 11.0787Z\" fill=\"#1B1B3C\"/> <path d=\"M21.8938 16.516V7.05762H23.5429V16.516H21.8938Z\" fill=\"#1B1B3C\"/> <path d=\"M25.2935 16.5162V9.66528H26.9434V16.5162H25.2935Z\" fill=\"#1B1B3C\"/> <path d=\"M25.2935 8.59501V7.02441H26.9435V8.59501H25.2935Z\" fill=\"#1B1B3C\"/> <path d=\"M28.7974 16.5159V10.3084C29.7719 9.81542 30.8487 9.55833 31.9409 9.55786C32.8971 9.55786 33.6445 9.80669 34.1831 10.3043C34.7218 10.8037 34.9913 11.5009 34.9913 12.3999V16.5157H33.3422V12.2596C33.3457 12.105 33.3286 11.9506 33.2913 11.8006C33.2497 11.6602 33.1816 11.5292 33.0905 11.4146C32.9633 11.2637 32.7906 11.1581 32.5983 11.1136C32.3118 11.0393 32.0163 11.0055 31.7204 11.013C31.2929 11.0154 30.8664 11.0556 30.446 11.1331V16.5164L28.7974 16.5159Z\" fill=\"#1B1B3C\"/> <path d=\"M36.6384 16.516V7.09766H38.2886V12.1782L40.5946 9.66496H42.7799L39.7965 12.7149L43.0945 16.5158H41.01L38.744 13.8143L38.2884 14.2781V16.5163L36.6384 16.516Z\" fill=\"#1B1B3C\"/> <path d=\"M43.6624 11.6979C43.646 11.3942 43.7036 11.0912 43.8304 10.8148C43.9571 10.5384 44.1492 10.2969 44.39 10.1113C44.9154 9.72949 45.5535 9.53472 46.2025 9.55803C46.8586 9.5516 47.5047 9.72041 48.0738 10.047V11.3017C47.5773 11.0753 47.0364 10.9627 46.4908 10.9721C45.7049 10.9721 45.3113 11.165 45.3103 11.5508C45.3142 11.6513 45.3483 11.7484 45.408 11.8293C45.4678 11.9103 45.5505 11.9714 45.6454 12.0048C45.9073 12.1284 46.1812 12.225 46.4626 12.2933C46.7919 12.3794 47.1137 12.4921 47.4248 12.6302C47.7601 12.7855 48.0437 13.0337 48.242 13.3456C48.4806 13.7304 48.5986 14.1779 48.5807 14.6305C48.5841 14.9064 48.5224 15.1793 48.4007 15.427C48.2789 15.6747 48.1005 15.8902 47.8799 16.0561C47.3471 16.4553 46.6916 16.656 46.0266 16.6237C45.2662 16.6307 44.5173 16.4385 43.8543 16.0663V14.6048C44.4242 14.9977 45.0996 15.2087 45.7918 15.21C46.265 15.21 46.5735 15.1549 46.7169 15.0448C46.7896 14.9856 46.8469 14.9098 46.8841 14.8237C46.9213 14.7377 46.9373 14.644 46.9307 14.5506C46.9268 14.4456 46.8928 14.344 46.8329 14.2578C46.773 14.1715 46.6897 14.1042 46.5928 14.0638C46.3329 13.9269 46.0589 13.8188 45.7755 13.7415C45.4565 13.6486 45.1371 13.5406 44.817 13.415C44.4934 13.2853 44.2109 13.0704 43.9997 12.793C43.7657 12.4771 43.6467 12.0907 43.6624 11.6979Z\" fill=\"#1B1B3C\"/> <path d=\"M11.8539 10.3439C11.2658 9.6044 10.6373 8.89791 9.97147 8.22762C11.2993 6.89413 12.4459 5.73703 12.4686 5.71433C12.6142 5.56241 12.6941 5.35929 12.691 5.14892C12.6879 4.93855 12.6021 4.73787 12.4521 4.59031C12.3021 4.44275 12.1001 4.36018 11.8897 4.36049C11.6793 4.36081 11.4774 4.44396 11.3279 4.59197C11.3052 4.61467 10.1722 5.75678 8.85756 7.07733C8.45529 6.66666 8.04027 6.24805 7.6296 5.83579C8.6305 4.84396 9.54904 3.94613 10.1445 3.36996C10.2952 3.22136 10.3809 3.01913 10.3829 2.80749C10.385 2.59585 10.3032 2.392 10.1554 2.24054C10.0075 2.08908 9.80566 2.0023 9.59403 1.9992C9.3824 1.99609 9.17815 2.07691 9.02594 2.22397C8.91697 2.32998 7.83301 3.37993 6.4943 4.7057C5.15718 3.38016 4.07272 2.32998 3.96421 2.22397C3.88895 2.15053 3.80002 2.09265 3.70239 2.05359C3.60475 2.01454 3.50038 1.99511 3.39523 1.9964C3.29008 1.99768 3.18617 2.01965 3.08951 2.06108C2.99286 2.1025 2.90535 2.16256 2.8319 2.23782C2.75846 2.31308 2.70058 2.40206 2.66153 2.4997C2.62248 2.59734 2.60305 2.70171 2.60434 2.80686C2.60562 2.91201 2.62753 3.01589 2.66896 3.11255C2.71039 3.2092 2.7705 3.29674 2.84576 3.37018C3.44077 3.94635 4.3592 4.84395 5.36011 5.83601C4.94967 6.24804 4.53521 6.66644 4.13225 7.07689C2.81693 5.75679 1.68528 4.61467 1.66258 4.59219C1.58916 4.516 1.50128 4.45512 1.40419 4.41306C1.3071 4.371 1.20272 4.34861 1.09692 4.34716C0.991123 4.34572 0.886084 4.36524 0.787881 4.40464C0.689679 4.44403 0.600199 4.50251 0.52473 4.57667C0.449261 4.65084 0.389253 4.73922 0.34815 4.83672C0.307047 4.93422 0.285702 5.0389 0.2853 5.14471C0.284898 5.25052 0.305462 5.35536 0.345822 5.45317C0.386183 5.55098 0.445504 5.63984 0.520407 5.71457C0.544243 5.73728 1.68999 6.89504 3.01757 8.22784C2.35171 8.89821 1.72322 9.60469 1.13494 10.3441C0.403223 11.3566 0.00668564 12.5727 0.000976562 13.822C0.0069609 15.5385 0.691576 17.183 1.90544 18.3967C3.11931 19.6104 4.7639 20.2948 6.48044 20.3005C6.4818 20.3005 6.48273 20.3005 6.48454 20.3005H6.50472C6.50472 20.3005 6.50702 20.3005 6.50793 20.3005C8.22449 20.2948 9.86916 19.6105 11.083 18.3968C12.2969 17.1831 12.9815 15.5385 12.9874 13.822C12.9826 12.5726 12.5861 11.3562 11.8539 10.3439ZM6.4943 18.706C5.19713 18.7015 3.95459 18.1834 3.03841 17.2651C2.12224 16.3468 1.60698 15.103 1.60549 13.8058C1.60573 13.7925 1.60523 13.7792 1.60394 13.7659C1.62334 12.8684 1.91559 11.9981 2.44183 11.2708C2.9765 10.6043 3.54629 9.96677 4.14877 9.3609C4.56829 9.78019 4.97995 10.1922 5.35634 10.5666C5.30564 10.6163 5.25781 10.6629 5.21301 10.7062C3.56102 12.3105 3.51859 13.6608 3.51905 13.8061C3.52009 14.5913 3.83095 15.3444 4.3841 15.9018C4.93724 16.4591 5.68802 16.7757 6.47324 16.7827C6.47755 16.7827 6.48134 16.7827 6.48543 16.7827H6.50571C6.50889 16.7827 6.51317 16.7827 6.5168 16.7827C7.30172 16.7761 8.05235 16.46 8.60561 15.9032C9.15886 15.3464 9.47007 14.5937 9.47165 13.8088C9.47165 13.6599 9.43026 12.3105 7.77713 10.7053C7.73286 10.6621 7.68476 10.6144 7.63414 10.5656C8.01053 10.1915 8.42195 9.7795 8.84193 9.3602C9.44416 9.96638 10.0139 10.6039 10.549 11.2701C11.0741 11.9959 11.3662 12.8642 11.3863 13.7598C11.3863 13.775 11.3863 13.7908 11.3863 13.8051C11.3849 15.103 10.8692 16.3474 9.95229 17.2659C9.03539 18.1844 7.79213 18.7022 6.4943 18.706ZM6.65802 11.8501C7.80149 12.9604 7.86667 13.8049 7.86803 13.8051C7.87062 14.1692 7.72847 14.5194 7.47286 14.7787C7.21725 15.038 6.86902 15.1851 6.50494 15.1877C6.14086 15.1903 5.79075 15.0481 5.53148 14.7925C5.27221 14.5369 5.12504 14.1888 5.12245 13.8247C5.12245 13.8156 5.18126 12.9679 6.33268 11.8496C6.3824 11.8015 6.43754 11.7475 6.49452 11.6907C6.55218 11.7484 6.6074 11.8024 6.6578 11.8508L6.65802 11.8501ZM6.4943 9.44012C6.11178 9.05896 5.69161 8.63898 5.26301 8.21061C5.6621 7.80379 6.07792 7.3838 6.49563 6.9661C6.91243 7.3838 7.32817 7.80357 7.72681 8.21061C7.2982 8.63944 6.87796 9.05963 6.49408 9.44079L6.4943 9.44012Z\" fill=\"#00ACE4\"/> </svg> </div><div class=\"flx-abs\" style=\"left:494.6px;top:153.9px;width:51.6px;height:51.6px;border-radius:999.0px;box-sizing:border-box;background:linear-gradient(150deg,#7FD3F0,#00ACE4);\"></div><div class=\"flx-abs\" style=\"left:508.8px;top:169.4px;white-space:nowrap;font-size:19.5px;line-height:21.0px;font-weight:600;color:#ffffff;letter-spacing:0.0px\">RR</div><div class=\"flx-abs\" style=\"top:215.4px;width:173.0px;left:433.9px;text-align:center;white-space:nowrap;font-size:16.9px;line-height:18.6px;font-weight:600;color:#1b1b3c;letter-spacing:-0.27px\">Rachel Raine</div><div class=\"flx-abs\" style=\"top:238.6px;width:173.0px;left:433.9px;text-align:center;white-space:nowrap;font-size:11.1px;line-height:12.1px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">123, Main St, Anytown, Canada</div></div></div><div class=\"flx-abs flx-gr flx-ck\" style=\"transform-origin:520.4px 284.7px\"><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:502.6px;top:266.9px;width:35.5px;height:35.5px\"><circle cx=\"12\" cy=\"12\" r=\"12\" fill=\"#27AE60\"/><path d=\"M6.6 12.3l3.7 3.7 7.1-7.4\" fill=\"none\" stroke=\"#fff\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg></div><div class=\"flx-abs flx-gr flx-mp\" style=\"transform-origin:520.4px 325px\"><div class=\"flx-abs\" style=\"left:454.5px;top:313.7px;width:131.8px;height:22.5px;border-radius:999.0px;box-sizing:border-box;background:#e7f6ee;\"></div><div class=\"flx-abs\" style=\"left:480.3px;top:319.1px;white-space:nowrap;font-size:11.1px;line-height:12.1px;font-weight:600;color:#1e9b52;letter-spacing:0.0px\">Match Confirmed</div></div><div class=\"flx-abs flx-gr flx-bn\"><div class=\"flx-abs\" style=\"left:372.3px;top:350.3px;width:296.2px;height:58.1px;border-radius:0 0 19.5px 19.5px;box-sizing:border-box;background:#e6f6fc;\"></div><div class=\"flx-abs\" style=\"left:442.6px;top:363.6px;white-space:nowrap;font-size:13.3px;line-height:15.4px;font-weight:600;color:#0c8dbd;letter-spacing:0.0px\">Verification Successful</div><div class=\"flx-abs\" style=\"left:442.6px;top:381.6px;white-space:nowrap;font-size:11.1px;line-height:12.1px;font-weight:500;color:#2b9cc8;letter-spacing:0.0px\">Identity &amp; Ownership Verified</div></div> </div> </div>";
  var CSS=":host{all:initial;display:block;contain:layout paint style;} .flx-instant-bank-verification { all: initial; --flx-s: 1; --flx-tx: 0px; --flx-ty: 0px; display: block; position: relative; box-sizing: border-box; width: var(--flx-width, 100%); max-width: var(--flx-max-width, 720px); height: var(--flx-height, auto); aspect-ratio: 720 / 500; overflow: hidden; contain: layout paint style; color: var(--flx-text, #1B1B3C); font-family: var(--flx-font-family, 'Flinks Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif); line-height: normal; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-size-adjust: 100%; -webkit-text-size-adjust: 100%; } .flx-instant-bank-verification:not([data-flx-ready]) { visibility: hidden; } .flx-instant-bank-verification *, .flx-instant-bank-verification *::before, .flx-instant-bank-verification *::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid transparent; outline: 0; background: none; box-shadow: none; font: inherit; color: inherit; letter-spacing: inherit; word-spacing: normal; text-transform: none; text-shadow: none; text-decoration: none; transition: none; animation: none; } .flx-instant-bank-verification div, .flx-instant-bank-verification p { display: block; } .flx-instant-bank-verification span, .flx-instant-bank-verification strong, .flx-instant-bank-verification em, .flx-instant-bank-verification b { display: inline; } .flx-instant-bank-verification b, .flx-instant-bank-verification strong { font-weight: 700; } .flx-instant-bank-verification em { font-style: italic; } .flx-instant-bank-verification svg { display: block; max-width: none; max-height: none; } .flx-instant-bank-verification .flx-scaler { position: absolute; left: 0; top: 0; width: 720px; height: 500px; transform-origin: 0 0; transform: translate(var(--flx-tx), var(--flx-ty)) scale(var(--flx-s)); } .flx-instant-bank-verification .flx-stage { position: relative; width: 720px; height: 500px; border-radius: 24px; overflow: hidden; color: var(--flx-text, #1B1B3C); background: var(--flx-bg, #EAFAFF); } .flx-instant-bank-verification.is-static *, .flx-instant-bank-verification.is-static *::before { transition: none !important; animation: none !important; } .flx-instant-bank-verification [data-flx=\"canvas\"] { position:absolute;left:0;top:0;transform-origin:0 0;background:#EAFAFF;border-radius:24px;overflow:hidden } .flx-instant-bank-verification .flx-abs { position:absolute } .flx-instant-bank-verification .flx-gb { padding:4px;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);border-radius:24px;box-shadow:0 22px 44px -16px rgba(0,172,228,.5) } .flx-instant-bank-verification .flx-in { background:#fff;border-radius:20px;overflow:hidden;position:relative } .flx-instant-bank-verification svg.flx-i { width:1em;height:1em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round } .flx-instant-bank-verification .flx-abs { position:absolute } .flx-instant-bank-verification .flx-gr { position:absolute;left:0;top:0;width:720px;height:500px;pointer-events:none } .flx-instant-bank-verification .flx-gr>* { pointer-events:none } .flx-instant-bank-verification .flx-spn { animation:flx-ib-spin 1.1s linear infinite } @keyframes flx-ib-spin {to{transform:rotate(360deg)}} .flx-instant-bank-verification .flx-pl, .flx-instant-bank-verification .flx-rb, .flx-instant-bank-verification .flx-cb { transition:background .35s,border-color .35s } .flx-instant-bank-verification .flx-rb i, .flx-instant-bank-verification .flx-cb i { transition:transform .35s cubic-bezier(.3,1.5,.5,1),opacity .3s } .flx-instant-bank-verification .flx-sp.flx-sel .flx-pl { background:#EAF7FD!important;border-color:#00ACE4!important } .flx-instant-bank-verification .flx-rb i { transform:scale(0) } .flx-instant-bank-verification .flx-sp.flx-sel .flx-rb { border-color:#00ACE4!important } .flx-instant-bank-verification .flx-sp.flx-sel .flx-rb i { transform:scale(1) } .flx-instant-bank-verification .flx-cb svg { opacity:0;transform:scale(.4);transition:transform .35s cubic-bezier(.3,1.5,.5,1),opacity .25s } .flx-instant-bank-verification .flx-sp.flx-sel .flx-cb { background:#00ACE4!important;border-color:#00ACE4!important } .flx-instant-bank-verification .flx-sp.flx-sel .flx-cb svg { opacity:1;transform:none } .flx-instant-bank-verification .flx-an.flx-fx, .flx-instant-bank-verification .flx-an.flx-fx:not(.flx-v) { transition-duration:.28s,.28s!important;transition-timing-function:ease!important } .flx-instant-bank-verification .flx-sk { background:linear-gradient(90deg,#edf0f5 25%,#f8f9fc 50%,#edf0f5 75%);background-size:200% 100%;animation:flx-ib-sh 1.3s linear infinite;border-radius:6px } @keyframes flx-ib-sh {to{background-position:-200% 0}} .flx-instant-bank-verification .flx-ph, .flx-instant-bank-verification .flx-ty, .flx-instant-bank-verification .flx-f5 { transition:opacity .25s } .flx-instant-bank-verification .flx-dt { position:absolute;left:0;top:0;width:5.6px;height:5.6px;margin:0;border-radius:50%;background:#00ACE4;opacity:0;offset-rotate:0deg;z-index:0!important;pointer-events:none } .flx-instant-bank-verification .flx-an.flx-an-f { transform:none } .flx-instant-bank-verification .flx-cb1 { transition:top 1.3s cubic-bezier(.45,0,.2,1),height 1.3s cubic-bezier(.45,0,.2,1),left 1.3s cubic-bezier(.45,0,.2,1),width 1.3s cubic-bezier(.45,0,.2,1) } .flx-instant-bank-verification .flx-an.flx-ff, .flx-instant-bank-verification .flx-an.flx-ff:not(.flx-v) { transition-duration:.18s,.18s!important;transition-timing-function:ease-out!important } .flx-instant-bank-verification .flx-an.flx-fs, .flx-instant-bank-verification .flx-an.flx-fs:not(.flx-v) { transition-duration:.65s,.65s!important;transition-timing-function:ease-in-out!important } .flx-instant-bank-verification .flx-launch { transition:transform .4s cubic-bezier(.3,.7,.3,1) } .flx-instant-bank-verification .flx-launch.flx-press { transform:scale(.975) } .flx-instant-bank-verification .flx-stp { background:#f1f3f8!important;transition:background .6s ease } .flx-instant-bank-verification .flx-status.flx-on .flx-stp { background:#e7f6ee!important } .flx-instant-bank-verification .flx-stt.flx-n { transition:opacity .2s ease } .flx-instant-bank-verification .flx-stt.flx-g { transition:opacity .4s ease .2s;opacity:0 } .flx-instant-bank-verification .flx-status.flx-on .flx-stt.flx-g { opacity:1 } .flx-instant-bank-verification .flx-status.flx-on .flx-stt.flx-n { opacity:0 } .flx-instant-bank-verification .flx-abs.flx-gr.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-instant-bank-verification .flx-sv, .flx-instant-bank-verification .flx-a .flx-sv .flx-ck { transition:background .4s,box-shadow .4s } .flx-instant-bank-verification .flx-pbtn { transition:transform .16s ease } .flx-instant-bank-verification .flx-press { transform:scale(.95) } .flx-instant-bank-verification .flx-an { opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.8,.25,1);will-change:opacity,transform;backface-visibility:hidden } .flx-instant-bank-verification .flx-an-r { transform:translateX(56px) } .flx-instant-bank-verification .flx-an-l { transform:translateX(-48px) } .flx-instant-bank-verification .flx-an-dn { transform:translateY(-26px) } .flx-instant-bank-verification .flx-an-pop { transform:scale(.55) } .flx-instant-bank-verification .flx-an-grow { opacity:1;transform:scaleY(0);transform-origin:50% 100% } .flx-instant-bank-verification .flx-an.flx-an-pop { transition:opacity .35s ease,transform .45s cubic-bezier(.3,1.5,.5,1) } .flx-instant-bank-verification .flx-an.flx-v { opacity:1;transform:none } .flx-instant-bank-verification .flx-big, .flx-instant-bank-verification .flx-amt .flx-big, .flx-instant-bank-verification .flx-sum b { font-variant-numeric:tabular-nums } .flx-instant-bank-verification .flx-tick { transition:background .35s,box-shadow .35s,color .35s } .flx-instant-bank-verification .flx-tick svg { transition:opacity .3s,transform .4s cubic-bezier(.3,1.6,.5,1) } .flx-instant-bank-verification .flx-tick.flx-pend { background:#fff;box-shadow:inset 0 0 0 2px #C5CCDA;color:transparent } .flx-instant-bank-verification .flx-tick.flx-pend svg { opacity:0;transform:scale(.3) } @keyframes flx-ib-pulse {50%{box-shadow:inset 0 0 0 2px var(--accent),0 0 0 6px rgba(0,172,228,.2)}} .flx-instant-bank-verification .flx-tick.flx-hold.flx-pulse { animation:flx-ib-pulse 1.4s ease-in-out infinite } .flx-instant-bank-verification .flx-prog i { transition:width 1s cubic-bezier(.4,0,.2,1) } .flx-instant-bank-verification .flx-hubsvg path { opacity:0;transition:opacity .6s ease } .flx-instant-bank-verification .flx-hubsvg.flx-on path { opacity:1 } .flx-instant-bank-verification .flx-abs.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-instant-bank-verification .flx-an.flx-an-slow { transition:opacity .9s ease,transform 1.3s cubic-bezier(.2,.8,.25,1) } .flx-instant-bank-verification .flx-an:not(.flx-v) { transition-timing-function:ease-in,cubic-bezier(.8,.2,1,.25) } .flx-instant-bank-verification .flx-an.flx-an-pop:not(.flx-v) { transition-timing-function:ease-in,ease-in } .flx-instant-bank-verification .flx-pbtn.flx-off { background:#C9D2E0!important;color:#fff;transition:background .4s } .flx-instant-bank-verification .flx-nt *, .flx-instant-bank-verification .flx-nt *::after { transition:none!important;animation:none!important } .flx-instant-bank-verification .flx-abs.flx-a .flx-rows, .flx-instant-bank-verification .flx-abs.flx-a .flx-pbtn.flx-xp { max-height:300px;overflow:hidden;transition:max-height .9s cubic-bezier(.4,0,.2,1),margin .9s cubic-bezier(.4,0,.2,1),opacity .5s ease,transform .6s cubic-bezier(.2,.8,.25,1) } .flx-instant-bank-verification .flx-abs.flx-a.flx-col .flx-rows, .flx-instant-bank-verification .flx-abs.flx-a.flx-col .flx-pbtn.flx-xp { max-height:0!important;margin-top:0!important;opacity:0 } .flx-instant-bank-verification [data-flx=\"cur\"] { position:absolute;left:0;top:0;width:22px;height:26px;z-index:60;opacity:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(27,27,60,.3)) } .flx-instant-bank-verification [data-flx=\"cur\"] svg { display:block;transition:transform .15s } .flx-instant-bank-verification [data-flx=\"cur\"].flx-clk svg { transform:scale(.8) } .flx-instant-bank-verification [data-flx=\"cur\"]::after { content:\"\";position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;border:2px solid rgba(0,172,228,.75);opacity:0 } .flx-instant-bank-verification [data-flx=\"cur\"].flx-clk::after { animation:flx-ib-rip .5s ease-out } @keyframes flx-ib-rip {0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}} .flx-instant-bank-verification .flx-dot { position:absolute;left:0;top:0;width:9px;height:9px;margin:0;border-radius:50%;background:var(--flx-accent);box-shadow:0 0 0 5px rgba(0,172,228,.18);offset-rotate:0deg;offset-anchor:50% 50%;opacity:0;pointer-events:none;z-index:1 } .flx-instant-bank-verification .flx-dot.flx-go { animation:flx-ib-travel 1.7s ease-in-out infinite } @keyframes flx-ib-travel {0%{offset-distance:0%;opacity:0}12%{opacity:1}88%{opacity:1}100%{offset-distance:100%;opacity:0}}";
  if(!window.customElements||customElements.get(TAG))return;
  function px(v){return /^d+(.d+)?$/.test(v)?v+'px':v;}
  class FlinksEl extends HTMLElement{
    connectedCallback(){
      if(this._flx)return;
      var sr=this.shadowRoot||this.attachShadow({mode:'open'});
      sr.innerHTML='<style>'+CSS+'</style>'+MARKUP;
      var r=sr.querySelector('.'+ROOT), a=this.getAttribute.bind(this);
      if(this.hasAttribute('width'))this.style.setProperty('--flx-width',px(a('width')));
      if(this.hasAttribute('height'))this.style.setProperty('--flx-height',px(a('height')));
      if(this.hasAttribute('max-width'))this.style.setProperty('--flx-max-width',px(a('max-width')));
      ['autoplay','static','font','font-base'].forEach(function(k){ if(this.hasAttribute(k))r.setAttribute('data-'+k,a(k)); },this);
      if(this.hasAttribute('respect-reduced-motion'))r.setAttribute('data-respect-reduced-motion',a('respect-reduced-motion'));
      this._flx=window.FlinksAnimations['instant-bank-verification'].mount(r);
    }
    disconnectedCallback(){ if(this._flx){ this._flx.destroy(); this._flx=null; } }
    play(){ this._flx&&this._flx.play(); }
    pause(){ this._flx&&this._flx.pause(); }
  }
  customElements.define(TAG,FlinksEl);
})();
