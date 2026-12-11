/*! Flinks retrieve-financial-data – single-file embed (Shadow DOM web component <flinks-retrieve-financial-data>) */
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

/* ===== Flinks · Retrieve key financial data (The Flinks difference, card 04) — animation logic. Sequence/timings 1:1 with original-flinksdiff/a4.html ===== */
(function () {
  function build(c, h) {
    var f = FlinksFD(c, h), vd, wt, rv, sk;
    var PL = 'M88.4 95.6V116.5H201.4V185', PR = 'M88.4 95.6V116.5H523.5V185';
    function ver(k) { var w = h.$('.wt')[k]; w.classList.add('flx-ff'); h.Hd(w); f.T(170, function () { h.V(h.$('.vd')[k]); }); }
    function rev(k) { sk[k].classList.add('flx-ff'); h.Hd(sk[k]); f.T(170, function () { h.V(rv[k]); }); }
    function both(e) { e.classList.add('flx-an', 'flx-an-f', 'flx-v'); e.style.transitionDelay = '0ms'; }
    var steps = [];
    for (var k = 0; k < 12; k++) (function (k) { steps.push([400 + 850 * k, function () { f.fire(h.$('.dl')[k % 4], PL, 850); }]); })(k);
    for (var j = 0; j < 15; j++) (function (j) { steps.push([400 + 700 * j, function () { f.fire(h.$('.dr')[j % 5], PR, 1400); }]); })(j);
    steps.push([1250, function () { ver(0); }], [2100, function () { ver(1); }], [2950, function () { ver(2); }], [3800, function () { ver(3); }],
      [5150, function () { rev(0); }], [5850, function () { rev(1); }], [6550, function () { rev(2); }], [7250, function () { rev(3); }], [7950, function () { rev(4); }],
      [10950, function () { out(); }]);
    function out() {
      f.fxH(rv); f.fxH(vd);
      sk.forEach(function (w) { w.classList.remove('flx-ff'); }); f.fxV(sk);
      wt.forEach(function (w) { w.classList.remove('flx-ff'); }); f.fxV(wt);
    }
    return {
      len: 11900,
      init: function () {
        h.cur(); h.curHide(); f.nofx(); f.nodots(); f.clr();
        vd = h.pre('.vd', 'an an-pop'); wt = h.$('.wt'); wt.forEach(both);
        rv = h.pre('.rv', 'an an-f'); sk = h.$('.skg'); sk.forEach(both);
      },
      steps: steps,
      out: out,
      fin: function () { f.reset(); h.$('.wt,.skg').forEach(function (w) { w.classList.remove('flx-ff', 'flx-an-f'); }); }
    };
  }
  function setup(c) { c.h = FlinksHH(c); c.cfg = build(c, c.h); }
  function reset(c) { c.h.begin(); c.cfg.init(); }
  function final(c) { c.h.finish(); c.cfg.fin(); }
  function run(c) { c.h.run(c.cfg, reset); }
  window.FlinksAnimations.register('retrieve-financial-data', 'flx-retrieve-financial-data', { setup: setup, reset: reset, final: final, run: run });
})();


(function(){
  var TAG='flinks-retrieve-financial-data', ROOT='flx-retrieve-financial-data';
  var MARKUP="<div class=\"flx-retrieve-financial-data\" role=\"img\" aria-label=\"Animation: data points travel from the bank to Flinks, which verifies and returns key financial data.\"> <div class=\"flx-scaler\" aria-hidden=\"true\"> <div class=\"flx-stage\" data-flx=\"stage\"><div class=\"flx-canvas\" data-flx=\"canvas\" style=\"width:720px;height:500px\"><div class=\"flx-abs\" style=\"left:0.0px;top:0.0px;width:720.0px;height:500.0px;border-radius:24.0px;box-sizing:border-box;background:#eafaff;overflow:hidden;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 720 500\" style=\"left:0;top:0;width:720px;height:500px;z-index:0\" fill=\"none\" stroke=\"#8FD6F2\" stroke-width=\"2.2\" stroke-linejoin=\"round\"><path d=\"M88.4 95.6V116.5H201.4V149\"/><path d=\"M201.4 116.5H523.5V149\"/></svg><i class=\"flx-dt flx-dl\"></i><i class=\"flx-dt flx-dl\"></i><i class=\"flx-dt flx-dl\"></i><i class=\"flx-dt flx-dl\"></i><i class=\"flx-dt flx-dr\"></i><i class=\"flx-dt flx-dr\"></i><i class=\"flx-dt flx-dr\"></i><i class=\"flx-dt flx-dr\"></i><i class=\"flx-dt flx-dr\"></i><div class=\"flx-abs\" style=\"left:41.8px;top:63.0px;width:124.0px;height:32.5px;border-radius:10.7px;box-sizing:border-box;background:#00ace4;box-shadow:0 7px 16px -7px rgba(0,172,228,0.7);\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:57.4px;top:71.1px;width:17.1px;height:17.1px;color:#ffffff;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><polyline points=\"16 18 22 12 16 6\"/><polyline points=\"8 6 2 12 8 18\"/></svg><div class=\"flx-abs\" style=\"left:79.8px;top:71.4px;white-space:nowrap;font-size:14.3px;line-height:16.3px;font-weight:600;color:#ffffff;letter-spacing:0.0px\">Flinks API</div><div class=\"flx-abs\" style=\"left:37.0px;top:145.0px;width:316.9px;height:270.4px;border-radius:23.6px;box-sizing:border-box;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);box-shadow:0 26px 54px -18px rgba(0,172,228,.38),0 4px 14px rgba(27,27,60,.06)\"></div><div class=\"flx-abs\" style=\"left:40.6px;top:148.6px;width:309.7px;height:263.3px;border-radius:19.7px;box-sizing:border-box;background:#ffffff;overflow:hidden;\"></div><div class=\"flx-abs\" style=\"left:61.7px;top:169.8px;white-space:nowrap;font-size:17.0px;line-height:18.7px;font-weight:600;color:#1b1b3c;letter-spacing:-0.27px\">Account Information</div><div class=\"flx-abs\" style=\"left:61.7px;top:203.4px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Name</div><div class=\"flx-abs\" style=\"left:61.7px;top:218.3px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Rachel Raine</div><div class=\"flx-abs flx-gr flx-wt flx-wt9\"><div class=\"flx-abs\" style=\"left:229.5px;top:203.0px;width:99.7px;height:22.7px;border-radius:999.0px;box-sizing:border-box;background:#f1f3f8;\"></div><svg class=\"flx-abs flx-spn\" viewBox=\"0 0 24 24\" style=\"left:239.0px;top:207.1px;width:15.0px;height:15.0px;color:#9aa3b5;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\" stroke-dasharray=\"0.1 4.4\"/></svg><div class=\"flx-abs\" style=\"left:258.6px;top:208.4px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#7c849b;letter-spacing:0.0px\">Verifying...</div></div><div class=\"flx-abs flx-gr flx-vd flx-vd1\" style=\"transform-origin:295.7px 214.4px\"><div class=\"flx-abs\" style=\"left:262.2px;top:203.0px;width:67.0px;height:22.7px;border-radius:999.0px;box-sizing:border-box;background:#e7f6ee;\"></div><div class=\"flx-abs\" style=\"left:274.2px;top:208.7px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:600;color:#1e9b52;letter-spacing:0.0px\">Verified</div></div><div class=\"flx-abs\" style=\"left:61.7px;top:248.9px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Date of Birth</div><div class=\"flx-abs\" style=\"left:61.7px;top:263.9px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Nov 02, 1984</div><div class=\"flx-abs flx-gr flx-wt flx-wt13\"><div class=\"flx-abs\" style=\"left:229.5px;top:248.5px;width:99.7px;height:22.7px;border-radius:999.0px;box-sizing:border-box;background:#f1f3f8;\"></div><svg class=\"flx-abs flx-spn\" viewBox=\"0 0 24 24\" style=\"left:239.0px;top:252.6px;width:15.0px;height:15.0px;color:#9aa3b5;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\" stroke-dasharray=\"0.1 4.4\"/></svg><div class=\"flx-abs\" style=\"left:258.6px;top:253.9px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#7c849b;letter-spacing:0.0px\">Verifying...</div></div><div class=\"flx-abs flx-gr flx-vd flx-vd2\" style=\"transform-origin:295.7px 259.9px\"><div class=\"flx-abs\" style=\"left:262.2px;top:248.5px;width:67.0px;height:22.7px;border-radius:999.0px;box-sizing:border-box;background:#e7f6ee;\"></div><div class=\"flx-abs\" style=\"left:274.2px;top:254.2px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:600;color:#1e9b52;letter-spacing:0.0px\">Verified</div></div><div class=\"flx-abs\" style=\"left:61.7px;top:294.3px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Phone Number</div><div class=\"flx-abs\" style=\"left:61.7px;top:309.2px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">+1 (325) 640-9631</div><div class=\"flx-abs flx-gr flx-wt flx-wt17\"><div class=\"flx-abs\" style=\"left:229.5px;top:293.9px;width:99.7px;height:22.7px;border-radius:999.0px;box-sizing:border-box;background:#f1f3f8;\"></div><svg class=\"flx-abs flx-spn\" viewBox=\"0 0 24 24\" style=\"left:239.0px;top:298.0px;width:15.0px;height:15.0px;color:#9aa3b5;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\" stroke-dasharray=\"0.1 4.4\"/></svg><div class=\"flx-abs\" style=\"left:258.6px;top:299.3px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#7c849b;letter-spacing:0.0px\">Verifying...</div></div><div class=\"flx-abs flx-gr flx-vd flx-vd3\" style=\"transform-origin:295.7px 305.3px\"><div class=\"flx-abs\" style=\"left:262.2px;top:293.9px;width:67.0px;height:22.7px;border-radius:999.0px;box-sizing:border-box;background:#e7f6ee;\"></div><div class=\"flx-abs\" style=\"left:274.2px;top:299.6px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:600;color:#1e9b52;letter-spacing:0.0px\">Verified</div></div><div class=\"flx-abs\" style=\"left:61.7px;top:339.7px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Address</div><div class=\"flx-abs\" style=\"left:61.7px;top:352.6px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">100 Rosecliffe Rd,</div><div class=\"flx-abs\" style=\"left:61.7px;top:368.8px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Toronto, ON</div><div class=\"flx-abs flx-gr flx-vd flx-vd4\" style=\"transform-origin:295.7px 363.7px\"><div class=\"flx-abs\" style=\"left:262.2px;top:352.3px;width:67.0px;height:22.7px;border-radius:999.0px;box-sizing:border-box;background:#e7f6ee;\"></div><div class=\"flx-abs\" style=\"left:274.2px;top:358.0px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:600;color:#1e9b52;letter-spacing:0.0px\">Verified</div></div><div class=\"flx-abs flx-gr flx-wt flx-wta\"><div class=\"flx-abs\" style=\"left:229.5px;top:352.3px;width:99.7px;height:22.7px;border-radius:999.0px;box-sizing:border-box;background:#f1f3f8;\"></div><svg class=\"flx-abs flx-spn\" viewBox=\"0 0 24 24\" style=\"left:239.0px;top:356.4px;width:15.0px;height:15.0px;color:#9aa3b5;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\" stroke-dasharray=\"0.1 4.4\"/></svg><div class=\"flx-abs\" style=\"left:258.6px;top:357.7px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#7c849b;letter-spacing:0.0px\">Verifying...</div></div><div class=\"flx-abs\" style=\"left:370.0px;top:145.0px;width:313.0px;height:270.0px;border-radius:23.6px;box-sizing:border-box;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);box-shadow:0 26px 54px -18px rgba(0,172,228,.38),0 4px 14px rgba(27,27,60,.06)\"></div><div class=\"flx-abs\" style=\"left:373.5px;top:148.6px;width:305.8px;height:263.0px;border-radius:19.7px;box-sizing:border-box;background:#ffffff;overflow:hidden;\"></div><div class=\"flx-abs flx-gr flx-skg flx-sk0\"><div class=\"flx-abs\" style=\"left:394.7px;top:195.5px;width:97.5px;height:22.7px;border-radius:999px;background:#f1f3f8\"></div><svg class=\"flx-abs flx-spn\" viewBox=\"0 0 24 24\" style=\"left:404.2px;top:199.6px;width:15.0px;height:15.0px;color:#9aa3b5;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><circle cx=\"12\" cy=\"12\" r=\"8.5\" stroke-dasharray=\"0.1 4.4\"/></svg><div class=\"flx-abs\" style=\"left:423.8px;top:200.9px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#7c849b\">Fetching...</div></div><div class=\"flx-abs flx-gr flx-skg flx-sk1\"><div class=\"flx-abs flx-sk\" style=\"left:591.07px;top:242.5px;width:67px;height:22.7px;border-radius:999px\"></div></div><div class=\"flx-abs flx-gr flx-skg flx-sk2\"><div class=\"flx-abs flx-sk\" style=\"left:591.07px;top:279.9px;width:67px;height:22.7px;border-radius:999px\"></div></div><div class=\"flx-abs flx-gr flx-skg flx-sk3\"><div class=\"flx-abs flx-sk\" style=\"left:591.07px;top:317.3px;width:67px;height:22.7px;border-radius:999px\"></div></div><div class=\"flx-abs flx-gr flx-skg flx-sk4\"><div class=\"flx-abs flx-sk\" style=\"left:591.07px;top:354.7px;width:67px;height:22.7px;border-radius:999px\"></div></div><div class=\"flx-abs\" style=\"left:394.7px;top:176.4px;white-space:nowrap;font-size:11.2px;line-height:12.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Current Balance</div><div class=\"flx-abs flx-gr flx-rv flx-rv0\"><div class=\"flx-abs\" style=\"left:394.7px;top:191.2px;white-space:nowrap;font-size:28.6px;line-height:31.7px;font-weight:600;color:#1b1b3c;letter-spacing:-0.54px\">$5,379.55</div></div><div class=\"flx-abs\" style=\"left:394.7px;top:234.6px;width:263.4px;height:1.0px;border-radius:0.0px;box-sizing:border-box;background:#e3e7ef;\"></div><div class=\"flx-abs\" style=\"left:394.7px;top:241.1px;width:26.0px;height:26.0px;border-radius:999.0px;box-sizing:border-box;background:#e6f6fc;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:400.7px;top:247.5px;width:13.8px;height:13.8px;color:#00ace4;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round\"><circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21c0-4 3.6-6 8-6s8 2 8 6\"/></svg><div class=\"flx-abs\" style=\"left:430.4px;top:247.2px;white-space:nowrap;font-size:12.5px;line-height:13.8px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">Account Type</div><div class=\"flx-abs flx-gr flx-rv flx-rv1\"><div class=\"flx-abs\" style=\"left:597.1px;top:246.3px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Checking</div></div><div class=\"flx-abs\" style=\"left:394.7px;top:271.9px;width:263.4px;height:1.0px;border-radius:0.0px;box-sizing:border-box;background:#e3e7ef;\"></div><div class=\"flx-abs\" style=\"left:394.7px;top:278.5px;width:26.0px;height:26.0px;border-radius:999.0px;box-sizing:border-box;background:#e6f6fc;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:400.3px;top:284.2px;width:14.6px;height:14.6px;color:#00ace4;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z\"/><path d=\"M14 3v5h5\"/><path d=\"M9 13h6M9 17h6\"/></svg><div class=\"flx-abs\" style=\"left:430.4px;top:284.6px;white-space:nowrap;font-size:12.5px;line-height:13.8px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">Account Number</div><div class=\"flx-abs flx-gr flx-rv flx-rv2\"><div class=\"flx-abs\" style=\"left:584.1px;top:283.8px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">482917364</div></div><div class=\"flx-abs\" style=\"left:394.7px;top:309.3px;width:263.4px;height:1.0px;border-radius:0.0px;box-sizing:border-box;background:#e3e7ef;\"></div><div class=\"flx-abs\" style=\"left:394.7px;top:315.9px;width:26.0px;height:26.0px;border-radius:999.0px;box-sizing:border-box;background:#e6f6fc;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:400.4px;top:321.5px;width:14.6px;height:14.6px;color:#00ace4;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M3 10l9-6 9 6\"/><path d=\"M5 10v8M9.5 10v8M14.5 10v8M19 10v8\"/><path d=\"M3 20h18\"/></svg><div class=\"flx-abs\" style=\"left:430.4px;top:322.0px;white-space:nowrap;font-size:12.5px;line-height:13.8px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">Branch Number</div><div class=\"flx-abs flx-gr flx-rv flx-rv3\"><div class=\"flx-abs\" style=\"left:617.1px;top:321.1px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">01234</div></div><div class=\"flx-abs\" style=\"left:394.7px;top:346.7px;width:263.4px;height:1.0px;border-radius:0.0px;box-sizing:border-box;background:#e3e7ef;\"></div><div class=\"flx-abs\" style=\"left:394.7px;top:353.2px;width:26.0px;height:26.0px;border-radius:999.0px;box-sizing:border-box;background:#e6f6fc;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:400.4px;top:358.9px;width:14.6px;height:14.6px;color:#00ace4;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M3 10l9-6 9 6\"/><path d=\"M5 10v8M9.5 10v8M14.5 10v8M19 10v8\"/><path d=\"M3 20h18\"/></svg><div class=\"flx-abs\" style=\"left:430.4px;top:359.4px;white-space:nowrap;font-size:12.5px;line-height:13.8px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">Institution Number</div><div class=\"flx-abs flx-gr flx-rv flx-rv4\"><div class=\"flx-abs\" style=\"left:633.1px;top:358.6px;white-space:nowrap;font-size:13.4px;line-height:15.5px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">987</div></div> </div> </div>";
  var CSS=":host{all:initial;display:block;contain:layout paint style;} .flx-retrieve-financial-data { all: initial; --flx-s: 1; --flx-tx: 0px; --flx-ty: 0px; display: block; position: relative; box-sizing: border-box; width: var(--flx-width, 100%); max-width: var(--flx-max-width, 720px); height: var(--flx-height, auto); aspect-ratio: 720 / 500; overflow: hidden; contain: layout paint style; color: var(--flx-text, #1B1B3C); font-family: var(--flx-font-family, 'Flinks Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif); line-height: normal; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-size-adjust: 100%; -webkit-text-size-adjust: 100%; } .flx-retrieve-financial-data:not([data-flx-ready]) { visibility: hidden; } .flx-retrieve-financial-data *, .flx-retrieve-financial-data *::before, .flx-retrieve-financial-data *::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid transparent; outline: 0; background: none; box-shadow: none; font: inherit; color: inherit; letter-spacing: inherit; word-spacing: normal; text-transform: none; text-shadow: none; text-decoration: none; transition: none; animation: none; } .flx-retrieve-financial-data div, .flx-retrieve-financial-data p { display: block; } .flx-retrieve-financial-data span, .flx-retrieve-financial-data strong, .flx-retrieve-financial-data em, .flx-retrieve-financial-data b { display: inline; } .flx-retrieve-financial-data b, .flx-retrieve-financial-data strong { font-weight: 700; } .flx-retrieve-financial-data em { font-style: italic; } .flx-retrieve-financial-data svg { display: block; max-width: none; max-height: none; } .flx-retrieve-financial-data .flx-scaler { position: absolute; left: 0; top: 0; width: 720px; height: 500px; transform-origin: 0 0; transform: translate(var(--flx-tx), var(--flx-ty)) scale(var(--flx-s)); } .flx-retrieve-financial-data .flx-stage { position: relative; width: 720px; height: 500px; border-radius: 24px; overflow: hidden; color: var(--flx-text, #1B1B3C); background: var(--flx-bg, #EAFAFF); } .flx-retrieve-financial-data.is-static *, .flx-retrieve-financial-data.is-static *::before { transition: none !important; animation: none !important; } .flx-retrieve-financial-data [data-flx=\"canvas\"] { position:absolute;left:0;top:0;transform-origin:0 0;background:#EAFAFF;border-radius:24px;overflow:hidden } .flx-retrieve-financial-data .flx-abs { position:absolute } .flx-retrieve-financial-data .flx-gb { padding:4px;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);border-radius:24px;box-shadow:0 22px 44px -16px rgba(0,172,228,.5) } .flx-retrieve-financial-data .flx-in { background:#fff;border-radius:20px;overflow:hidden;position:relative } .flx-retrieve-financial-data svg.flx-i { width:1em;height:1em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round } .flx-retrieve-financial-data .flx-abs { position:absolute } .flx-retrieve-financial-data .flx-gr { position:absolute;left:0;top:0;width:720px;height:500px;pointer-events:none } .flx-retrieve-financial-data .flx-gr>* { pointer-events:none } .flx-retrieve-financial-data .flx-spn { animation:flx-rf-spin 1.1s linear infinite } @keyframes flx-rf-spin {to{transform:rotate(360deg)}} .flx-retrieve-financial-data .flx-pl, .flx-retrieve-financial-data .flx-rb, .flx-retrieve-financial-data .flx-cb { transition:background .35s,border-color .35s } .flx-retrieve-financial-data .flx-rb i, .flx-retrieve-financial-data .flx-cb i { transition:transform .35s cubic-bezier(.3,1.5,.5,1),opacity .3s } .flx-retrieve-financial-data .flx-sp.flx-sel .flx-pl { background:#EAF7FD!important;border-color:#00ACE4!important } .flx-retrieve-financial-data .flx-rb i { transform:scale(0) } .flx-retrieve-financial-data .flx-sp.flx-sel .flx-rb { border-color:#00ACE4!important } .flx-retrieve-financial-data .flx-sp.flx-sel .flx-rb i { transform:scale(1) } .flx-retrieve-financial-data .flx-cb svg { opacity:0;transform:scale(.4);transition:transform .35s cubic-bezier(.3,1.5,.5,1),opacity .25s } .flx-retrieve-financial-data .flx-sp.flx-sel .flx-cb { background:#00ACE4!important;border-color:#00ACE4!important } .flx-retrieve-financial-data .flx-sp.flx-sel .flx-cb svg { opacity:1;transform:none } .flx-retrieve-financial-data .flx-an.flx-fx, .flx-retrieve-financial-data .flx-an.flx-fx:not(.flx-v) { transition-duration:.28s,.28s!important;transition-timing-function:ease!important } .flx-retrieve-financial-data .flx-sk { background:linear-gradient(90deg,#edf0f5 25%,#f8f9fc 50%,#edf0f5 75%);background-size:200% 100%;animation:flx-rf-sh 1.3s linear infinite;border-radius:6px } @keyframes flx-rf-sh {to{background-position:-200% 0}} .flx-retrieve-financial-data .flx-ph, .flx-retrieve-financial-data .flx-ty, .flx-retrieve-financial-data .flx-f5 { transition:opacity .25s } .flx-retrieve-financial-data .flx-dt { position:absolute;left:0;top:0;width:5.6px;height:5.6px;margin:0;border-radius:50%;background:#00ACE4;opacity:0;offset-rotate:0deg;z-index:0!important;pointer-events:none } .flx-retrieve-financial-data .flx-an.flx-an-f { transform:none } .flx-retrieve-financial-data .flx-cb1 { transition:top 1.3s cubic-bezier(.45,0,.2,1),height 1.3s cubic-bezier(.45,0,.2,1),left 1.3s cubic-bezier(.45,0,.2,1),width 1.3s cubic-bezier(.45,0,.2,1) } .flx-retrieve-financial-data .flx-an.flx-ff, .flx-retrieve-financial-data .flx-an.flx-ff:not(.flx-v) { transition-duration:.18s,.18s!important;transition-timing-function:ease-out!important } .flx-retrieve-financial-data .flx-an.flx-fs, .flx-retrieve-financial-data .flx-an.flx-fs:not(.flx-v) { transition-duration:.65s,.65s!important;transition-timing-function:ease-in-out!important } .flx-retrieve-financial-data .flx-launch { transition:transform .4s cubic-bezier(.3,.7,.3,1) } .flx-retrieve-financial-data .flx-launch.flx-press { transform:scale(.975) } .flx-retrieve-financial-data .flx-stp { background:#f1f3f8!important;transition:background .6s ease } .flx-retrieve-financial-data .flx-status.flx-on .flx-stp { background:#e7f6ee!important } .flx-retrieve-financial-data .flx-stt.flx-n { transition:opacity .2s ease } .flx-retrieve-financial-data .flx-stt.flx-g { transition:opacity .4s ease .2s;opacity:0 } .flx-retrieve-financial-data .flx-status.flx-on .flx-stt.flx-g { opacity:1 } .flx-retrieve-financial-data .flx-status.flx-on .flx-stt.flx-n { opacity:0 } .flx-retrieve-financial-data .flx-abs.flx-gr.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-retrieve-financial-data .flx-sv, .flx-retrieve-financial-data .flx-a .flx-sv .flx-ck { transition:background .4s,box-shadow .4s } .flx-retrieve-financial-data .flx-pbtn { transition:transform .16s ease } .flx-retrieve-financial-data .flx-press { transform:scale(.95) } .flx-retrieve-financial-data .flx-an { opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.8,.25,1);will-change:opacity,transform;backface-visibility:hidden } .flx-retrieve-financial-data .flx-an-r { transform:translateX(56px) } .flx-retrieve-financial-data .flx-an-l { transform:translateX(-48px) } .flx-retrieve-financial-data .flx-an-dn { transform:translateY(-26px) } .flx-retrieve-financial-data .flx-an-pop { transform:scale(.55) } .flx-retrieve-financial-data .flx-an-grow { opacity:1;transform:scaleY(0);transform-origin:50% 100% } .flx-retrieve-financial-data .flx-an.flx-an-pop { transition:opacity .35s ease,transform .45s cubic-bezier(.3,1.5,.5,1) } .flx-retrieve-financial-data .flx-an.flx-v { opacity:1;transform:none } .flx-retrieve-financial-data .flx-big, .flx-retrieve-financial-data .flx-amt .flx-big, .flx-retrieve-financial-data .flx-sum b { font-variant-numeric:tabular-nums } .flx-retrieve-financial-data .flx-tick { transition:background .35s,box-shadow .35s,color .35s } .flx-retrieve-financial-data .flx-tick svg { transition:opacity .3s,transform .4s cubic-bezier(.3,1.6,.5,1) } .flx-retrieve-financial-data .flx-tick.flx-pend { background:#fff;box-shadow:inset 0 0 0 2px #C5CCDA;color:transparent } .flx-retrieve-financial-data .flx-tick.flx-pend svg { opacity:0;transform:scale(.3) } @keyframes flx-rf-pulse {50%{box-shadow:inset 0 0 0 2px var(--accent),0 0 0 6px rgba(0,172,228,.2)}} .flx-retrieve-financial-data .flx-tick.flx-hold.flx-pulse { animation:flx-rf-pulse 1.4s ease-in-out infinite } .flx-retrieve-financial-data .flx-prog i { transition:width 1s cubic-bezier(.4,0,.2,1) } .flx-retrieve-financial-data .flx-hubsvg path { opacity:0;transition:opacity .6s ease } .flx-retrieve-financial-data .flx-hubsvg.flx-on path { opacity:1 } .flx-retrieve-financial-data .flx-abs.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-retrieve-financial-data .flx-an.flx-an-slow { transition:opacity .9s ease,transform 1.3s cubic-bezier(.2,.8,.25,1) } .flx-retrieve-financial-data .flx-an:not(.flx-v) { transition-timing-function:ease-in,cubic-bezier(.8,.2,1,.25) } .flx-retrieve-financial-data .flx-an.flx-an-pop:not(.flx-v) { transition-timing-function:ease-in,ease-in } .flx-retrieve-financial-data .flx-pbtn.flx-off { background:#C9D2E0!important;color:#fff;transition:background .4s } .flx-retrieve-financial-data .flx-nt *, .flx-retrieve-financial-data .flx-nt *::after { transition:none!important;animation:none!important } .flx-retrieve-financial-data .flx-abs.flx-a .flx-rows, .flx-retrieve-financial-data .flx-abs.flx-a .flx-pbtn.flx-xp { max-height:300px;overflow:hidden;transition:max-height .9s cubic-bezier(.4,0,.2,1),margin .9s cubic-bezier(.4,0,.2,1),opacity .5s ease,transform .6s cubic-bezier(.2,.8,.25,1) } .flx-retrieve-financial-data .flx-abs.flx-a.flx-col .flx-rows, .flx-retrieve-financial-data .flx-abs.flx-a.flx-col .flx-pbtn.flx-xp { max-height:0!important;margin-top:0!important;opacity:0 } .flx-retrieve-financial-data [data-flx=\"cur\"] { position:absolute;left:0;top:0;width:22px;height:26px;z-index:60;opacity:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(27,27,60,.3)) } .flx-retrieve-financial-data [data-flx=\"cur\"] svg { display:block;transition:transform .15s } .flx-retrieve-financial-data [data-flx=\"cur\"].flx-clk svg { transform:scale(.8) } .flx-retrieve-financial-data [data-flx=\"cur\"]::after { content:\"\";position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;border:2px solid rgba(0,172,228,.75);opacity:0 } .flx-retrieve-financial-data [data-flx=\"cur\"].flx-clk::after { animation:flx-rf-rip .5s ease-out } @keyframes flx-rf-rip {0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}} .flx-retrieve-financial-data .flx-dot { position:absolute;left:0;top:0;width:9px;height:9px;margin:0;border-radius:50%;background:var(--flx-accent);box-shadow:0 0 0 5px rgba(0,172,228,.18);offset-rotate:0deg;offset-anchor:50% 50%;opacity:0;pointer-events:none;z-index:1 } .flx-retrieve-financial-data .flx-dot.flx-go { animation:flx-rf-travel 1.7s ease-in-out infinite } @keyframes flx-rf-travel {0%{offset-distance:0%;opacity:0}12%{opacity:1}88%{opacity:1}100%{offset-distance:100%;opacity:0}}";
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
      this._flx=window.FlinksAnimations['retrieve-financial-data'].mount(r);
    }
    disconnectedCallback(){ if(this._flx){ this._flx.destroy(); this._flx=null; } }
    play(){ this._flx&&this._flx.play(); }
    pause(){ this._flx&&this._flx.pause(); }
  }
  customElements.define(TAG,FlinksEl);
})();
