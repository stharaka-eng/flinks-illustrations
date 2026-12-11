/*! Flinks reliable-connectivity – single-file embed (Shadow DOM web component <flinks-reliable-connectivity>) */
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

/* ===== Flinks · Reliable connectivity (The Flinks difference, card 01) — animation logic. Sequence/timings 1:1 with original-flinksdiff/a1.html ===== */
(function () {
  function build(c, h) {
    var f = FlinksFD(c, h), rows, pl, ru, tp, co, ci, O, TP0;
    function sm() { co.style.left = '225px'; co.style.width = '270px'; ci.style.left = '229.5px'; ci.style.width = '261px'; tp.style.transform = 'translate(125px,102.2px)'; }
    function wide() { co.style.left = O[4]; co.style.width = O[5]; ci.style.left = O[6]; ci.style.width = O[7]; tp.style.transform = 'translate(0px,102.2px)'; }
    function tall() { co.style.top = O[0]; co.style.height = O[1]; ci.style.top = O[2]; ci.style.height = O[3]; tp.style.transform = 'translate(0px,0px)'; }
    function flat() { co.style.top = '190.8px'; co.style.height = '118.5px'; ci.style.top = '195.2px'; ci.style.height = '109.6px'; tp.style.transform = 'translate(0px,102.2px)'; }
    return {
      len: 12100,
      init: function () {
        h.cur(); h.curHide(); f.nofx();
        co = h.$('.co')[0]; ci = h.$('.ci')[0]; tp = h.$('.top1')[0];
        if (!O) { O = [co.style.top, co.style.height, ci.style.top, ci.style.height, co.style.left, co.style.width, ci.style.left, ci.style.width]; TP0 = tp.style.transform; }
        flat(); sm();
        pl = h.pre('.pill', 'an an-pop')[0]; ru = h.pre('.rule', 'an an-f')[0]; rows = h.pre('.r1,.r2,.r3', 'an an-slow');
      },
      steps: [[800, wide], [2300, function () { h.V(pl); }], [3300, tall], [4200, function () { h.V(ru); }], [4700, function () { h.V(rows, 320); }],
        [8500, function () { f.fxH(rows); f.fxH(ru); }], [8900, flat], [10300, function () { f.fxH(pl); }], [10650, sm]],
      out: function () { flat(); sm(); f.fxH(rows); f.fxH(pl); f.fxH(ru); },
      fin: function () {
        f.reset();
        if (O) { co.style.top = O[0]; co.style.height = O[1]; ci.style.top = O[2]; ci.style.height = O[3]; co.style.left = O[4]; co.style.width = O[5]; ci.style.left = O[6]; ci.style.width = O[7]; tp.style.transform = TP0; }
      }
    };
  }
  function setup(c) { c.h = FlinksHH(c); c.cfg = build(c, c.h); }
  function reset(c) { c.h.begin(); c.cfg.init(); }
  function final(c) { c.h.finish(); c.cfg.fin(); }
  function run(c) { c.h.run(c.cfg, reset); }
  window.FlinksAnimations.register('reliable-connectivity', 'flx-reliable-connectivity', { setup: setup, reset: reset, final: final, run: run });
})();


(function(){
  var TAG='flinks-reliable-connectivity', ROOT='flx-reliable-connectivity';
  var MARKUP="<div class=\"flx-reliable-connectivity\" role=\"img\" aria-label=\"Animation: a new bank account is connected, and the account holder details (phone, address, email, bank, account number, transit) fill in.\"> <div class=\"flx-scaler\" aria-hidden=\"true\"> <div class=\"flx-stage\" data-flx=\"stage\"><div class=\"flx-canvas\" data-flx=\"canvas\" style=\"width:720px;height:500px\"><div class=\"flx-abs\" style=\"left:0.0px;top:0.0px;width:720.0px;height:500.0px;border-radius:24.0px;box-sizing:border-box;background:#eafaff;overflow:hidden;\"></div><div class=\"flx-abs flx-cb1 flx-co\" style=\"left:100.0px;top:88.6px;width:520.0px;height:323.9px;border-radius:29.6px;box-sizing:border-box;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);box-shadow:0 26px 54px -18px rgba(0,172,228,.38),0 4px 14px rgba(27,27,60,.06)\"></div><div class=\"flx-abs flx-cb1 flx-ci\" style=\"left:104.5px;top:93.0px;width:511.0px;height:314.6px;border-radius:24.7px;box-sizing:border-box;background:#ffffff;overflow:hidden;\"></div><div class=\"flx-abs flx-gr flx-top1 flx-mv\"><img class=\"flx-abs\" alt=\"\" src=\"data:image/jpeg;base64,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\" style=\"left:130.9px;top:118.7px;width:57.2px;height:58.3px;border-radius:50%;object-fit:cover;display:block\"><div class=\"flx-abs\" style=\"left:201.5px;top:136.2px;white-space:nowrap;font-size:21.3px;line-height:23.4px;font-weight:600;color:#1b1b3c;letter-spacing:-0.34px\">Aliyah Wilson</div><div class=\"flx-abs flx-gr flx-pill\" style=\"transform-origin:483px 147.9px\"><div class=\"flx-abs\" style=\"left:372.8px;top:128.7px;width:220.3px;height:38.4px;border-radius:999.0px;box-sizing:border-box;background:#e7f6ee;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:389.3px;top:141.2px;width:13.3px;height:13.3px;color:#1e9b52;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M5 12.5l4.5 4.5L19 7.5\"/></svg><div class=\"flx-abs\" style=\"left:409.1px;top:140.3px;white-space:nowrap;font-size:14.0px;line-height:15.2px;font-weight:600;color:#1e9b52;letter-spacing:0.0px\">New account connected</div></div></div><div class=\"flx-abs flx-gr flx-rule\"><div class=\"flx-abs\" style=\"left:130.9px;top:197.4px;width:462.1px;height:1.0px;border-radius:0.0px;box-sizing:border-box;background:#e3e7ef;\"></div></div><div class=\"flx-abs flx-gr flx-r1\"><div class=\"flx-abs\" style=\"left:130.9px;top:219.2px;white-space:nowrap;font-size:14.0px;line-height:15.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Phone number</div><div class=\"flx-abs\" style=\"left:453.7px;top:219.2px;white-space:nowrap;font-size:14.0px;line-height:15.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Bank</div><div class=\"flx-abs\" style=\"left:130.9px;top:239.8px;white-space:nowrap;font-size:16.8px;line-height:19.4px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">(236) 959-9483</div><div class=\"flx-abs\" style=\"left:454.1px;top:239.8px;white-space:nowrap;font-size:16.8px;line-height:19.4px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Mega Bank</div></div><div class=\"flx-abs flx-gr flx-r2\"><div class=\"flx-abs\" style=\"left:130.9px;top:280.3px;white-space:nowrap;font-size:14.0px;line-height:15.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Address</div><div class=\"flx-abs\" style=\"left:454.3px;top:280.3px;white-space:nowrap;font-size:14.0px;line-height:15.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Account number</div><div class=\"flx-abs\" style=\"left:130.9px;top:300.9px;white-space:nowrap;font-size:16.8px;line-height:19.4px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">1659 Rivers Ave, TX</div><div class=\"flx-abs\" style=\"left:454.1px;top:300.9px;white-space:nowrap;font-size:16.8px;line-height:19.4px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">3820492</div></div><div class=\"flx-abs flx-gr flx-r3\"><div class=\"flx-abs\" style=\"left:130.9px;top:341.4px;white-space:nowrap;font-size:14.0px;line-height:15.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Email</div><div class=\"flx-abs\" style=\"left:454.5px;top:341.4px;white-space:nowrap;font-size:14.0px;line-height:15.2px;font-weight:500;color:#6b7088;letter-spacing:0.0px\">Transit</div><div class=\"flx-abs\" style=\"left:130.9px;top:362.0px;white-space:nowrap;font-size:16.8px;line-height:19.4px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">a.wilson@email.com</div><div class=\"flx-abs\" style=\"left:453.6px;top:362.0px;white-space:nowrap;font-size:16.8px;line-height:19.4px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">0291</div></div> </div> </div>";
  var CSS=":host{all:initial;display:block;contain:layout paint style;} .flx-reliable-connectivity { all: initial; --flx-s: 1; --flx-tx: 0px; --flx-ty: 0px; display: block; position: relative; box-sizing: border-box; width: var(--flx-width, 100%); max-width: var(--flx-max-width, 720px); height: var(--flx-height, auto); aspect-ratio: 720 / 500; overflow: hidden; contain: layout paint style; color: var(--flx-text, #1B1B3C); font-family: var(--flx-font-family, 'Flinks Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif); line-height: normal; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-size-adjust: 100%; -webkit-text-size-adjust: 100%; } .flx-reliable-connectivity:not([data-flx-ready]) { visibility: hidden; } .flx-reliable-connectivity *, .flx-reliable-connectivity *::before, .flx-reliable-connectivity *::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid transparent; outline: 0; background: none; box-shadow: none; font: inherit; color: inherit; letter-spacing: inherit; word-spacing: normal; text-transform: none; text-shadow: none; text-decoration: none; transition: none; animation: none; } .flx-reliable-connectivity div, .flx-reliable-connectivity p { display: block; } .flx-reliable-connectivity span, .flx-reliable-connectivity strong, .flx-reliable-connectivity em, .flx-reliable-connectivity b { display: inline; } .flx-reliable-connectivity b, .flx-reliable-connectivity strong { font-weight: 700; } .flx-reliable-connectivity em { font-style: italic; } .flx-reliable-connectivity svg { display: block; max-width: none; max-height: none; } .flx-reliable-connectivity .flx-scaler { position: absolute; left: 0; top: 0; width: 720px; height: 500px; transform-origin: 0 0; transform: translate(var(--flx-tx), var(--flx-ty)) scale(var(--flx-s)); } .flx-reliable-connectivity .flx-stage { position: relative; width: 720px; height: 500px; border-radius: 24px; overflow: hidden; color: var(--flx-text, #1B1B3C); background: var(--flx-bg, #EAFAFF); } .flx-reliable-connectivity.is-static *, .flx-reliable-connectivity.is-static *::before { transition: none !important; animation: none !important; } .flx-reliable-connectivity [data-flx=\"canvas\"] { position:absolute;left:0;top:0;transform-origin:0 0;background:#EAFAFF;border-radius:24px;overflow:hidden } .flx-reliable-connectivity .flx-abs { position:absolute } .flx-reliable-connectivity .flx-gb { padding:4px;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);border-radius:24px;box-shadow:0 22px 44px -16px rgba(0,172,228,.5) } .flx-reliable-connectivity .flx-in { background:#fff;border-radius:20px;overflow:hidden;position:relative } .flx-reliable-connectivity svg.flx-i { width:1em;height:1em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round } .flx-reliable-connectivity .flx-abs { position:absolute } .flx-reliable-connectivity .flx-gr { position:absolute;left:0;top:0;width:720px;height:500px;pointer-events:none } .flx-reliable-connectivity .flx-gr>* { pointer-events:none } .flx-reliable-connectivity .flx-spn { animation:flx-rc-spin 1.1s linear infinite } @keyframes flx-rc-spin {to{transform:rotate(360deg)}} .flx-reliable-connectivity .flx-pl, .flx-reliable-connectivity .flx-rb, .flx-reliable-connectivity .flx-cb { transition:background .35s,border-color .35s } .flx-reliable-connectivity .flx-rb i, .flx-reliable-connectivity .flx-cb i { transition:transform .35s cubic-bezier(.3,1.5,.5,1),opacity .3s } .flx-reliable-connectivity .flx-sp.flx-sel .flx-pl { background:#EAF7FD!important;border-color:#00ACE4!important } .flx-reliable-connectivity .flx-rb i { transform:scale(0) } .flx-reliable-connectivity .flx-sp.flx-sel .flx-rb { border-color:#00ACE4!important } .flx-reliable-connectivity .flx-sp.flx-sel .flx-rb i { transform:scale(1) } .flx-reliable-connectivity .flx-cb svg { opacity:0;transform:scale(.4);transition:transform .35s cubic-bezier(.3,1.5,.5,1),opacity .25s } .flx-reliable-connectivity .flx-sp.flx-sel .flx-cb { background:#00ACE4!important;border-color:#00ACE4!important } .flx-reliable-connectivity .flx-sp.flx-sel .flx-cb svg { opacity:1;transform:none } .flx-reliable-connectivity .flx-an.flx-fx, .flx-reliable-connectivity .flx-an.flx-fx:not(.flx-v) { transition-duration:.28s,.28s!important;transition-timing-function:ease!important } .flx-reliable-connectivity .flx-sk { background:linear-gradient(90deg,#edf0f5 25%,#f8f9fc 50%,#edf0f5 75%);background-size:200% 100%;animation:flx-rc-sh 1.3s linear infinite;border-radius:6px } @keyframes flx-rc-sh {to{background-position:-200% 0}} .flx-reliable-connectivity .flx-ph, .flx-reliable-connectivity .flx-ty, .flx-reliable-connectivity .flx-f5 { transition:opacity .25s } .flx-reliable-connectivity .flx-dt { position:absolute;left:0;top:0;width:5.6px;height:5.6px;margin:0;border-radius:50%;background:#00ACE4;opacity:0;offset-rotate:0deg;z-index:0!important;pointer-events:none } .flx-reliable-connectivity .flx-an.flx-an-f { transform:none } .flx-reliable-connectivity .flx-cb1 { transition:top 1.3s cubic-bezier(.45,0,.2,1),height 1.3s cubic-bezier(.45,0,.2,1),left 1.3s cubic-bezier(.45,0,.2,1),width 1.3s cubic-bezier(.45,0,.2,1) } .flx-reliable-connectivity .flx-an.flx-ff, .flx-reliable-connectivity .flx-an.flx-ff:not(.flx-v) { transition-duration:.18s,.18s!important;transition-timing-function:ease-out!important } .flx-reliable-connectivity .flx-an.flx-fs, .flx-reliable-connectivity .flx-an.flx-fs:not(.flx-v) { transition-duration:.65s,.65s!important;transition-timing-function:ease-in-out!important } .flx-reliable-connectivity .flx-launch { transition:transform .4s cubic-bezier(.3,.7,.3,1) } .flx-reliable-connectivity .flx-launch.flx-press { transform:scale(.975) } .flx-reliable-connectivity .flx-stp { background:#f1f3f8!important;transition:background .6s ease } .flx-reliable-connectivity .flx-status.flx-on .flx-stp { background:#e7f6ee!important } .flx-reliable-connectivity .flx-stt.flx-n { transition:opacity .2s ease } .flx-reliable-connectivity .flx-stt.flx-g { transition:opacity .4s ease .2s;opacity:0 } .flx-reliable-connectivity .flx-status.flx-on .flx-stt.flx-g { opacity:1 } .flx-reliable-connectivity .flx-status.flx-on .flx-stt.flx-n { opacity:0 } .flx-reliable-connectivity .flx-abs.flx-gr.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-reliable-connectivity .flx-sv, .flx-reliable-connectivity .flx-a .flx-sv .flx-ck { transition:background .4s,box-shadow .4s } .flx-reliable-connectivity .flx-pbtn { transition:transform .16s ease } .flx-reliable-connectivity .flx-press { transform:scale(.95) } .flx-reliable-connectivity .flx-an { opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.8,.25,1);will-change:opacity,transform;backface-visibility:hidden } .flx-reliable-connectivity .flx-an-r { transform:translateX(56px) } .flx-reliable-connectivity .flx-an-l { transform:translateX(-48px) } .flx-reliable-connectivity .flx-an-dn { transform:translateY(-26px) } .flx-reliable-connectivity .flx-an-pop { transform:scale(.55) } .flx-reliable-connectivity .flx-an-grow { opacity:1;transform:scaleY(0);transform-origin:50% 100% } .flx-reliable-connectivity .flx-an.flx-an-pop { transition:opacity .35s ease,transform .45s cubic-bezier(.3,1.5,.5,1) } .flx-reliable-connectivity .flx-an.flx-v { opacity:1;transform:none } .flx-reliable-connectivity .flx-big, .flx-reliable-connectivity .flx-amt .flx-big, .flx-reliable-connectivity .flx-sum b { font-variant-numeric:tabular-nums } .flx-reliable-connectivity .flx-tick { transition:background .35s,box-shadow .35s,color .35s } .flx-reliable-connectivity .flx-tick svg { transition:opacity .3s,transform .4s cubic-bezier(.3,1.6,.5,1) } .flx-reliable-connectivity .flx-tick.flx-pend { background:#fff;box-shadow:inset 0 0 0 2px #C5CCDA;color:transparent } .flx-reliable-connectivity .flx-tick.flx-pend svg { opacity:0;transform:scale(.3) } @keyframes flx-rc-pulse {50%{box-shadow:inset 0 0 0 2px var(--accent),0 0 0 6px rgba(0,172,228,.2)}} .flx-reliable-connectivity .flx-tick.flx-hold.flx-pulse { animation:flx-rc-pulse 1.4s ease-in-out infinite } .flx-reliable-connectivity .flx-prog i { transition:width 1s cubic-bezier(.4,0,.2,1) } .flx-reliable-connectivity .flx-hubsvg path { opacity:0;transition:opacity .6s ease } .flx-reliable-connectivity .flx-hubsvg.flx-on path { opacity:1 } .flx-reliable-connectivity .flx-abs.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-reliable-connectivity .flx-an.flx-an-slow { transition:opacity .9s ease,transform 1.3s cubic-bezier(.2,.8,.25,1) } .flx-reliable-connectivity .flx-an:not(.flx-v) { transition-timing-function:ease-in,cubic-bezier(.8,.2,1,.25) } .flx-reliable-connectivity .flx-an.flx-an-pop:not(.flx-v) { transition-timing-function:ease-in,ease-in } .flx-reliable-connectivity .flx-pbtn.flx-off { background:#C9D2E0!important;color:#fff;transition:background .4s } .flx-reliable-connectivity .flx-nt *, .flx-reliable-connectivity .flx-nt *::after { transition:none!important;animation:none!important } .flx-reliable-connectivity .flx-abs.flx-a .flx-rows, .flx-reliable-connectivity .flx-abs.flx-a .flx-pbtn.flx-xp { max-height:300px;overflow:hidden;transition:max-height .9s cubic-bezier(.4,0,.2,1),margin .9s cubic-bezier(.4,0,.2,1),opacity .5s ease,transform .6s cubic-bezier(.2,.8,.25,1) } .flx-reliable-connectivity .flx-abs.flx-a.flx-col .flx-rows, .flx-reliable-connectivity .flx-abs.flx-a.flx-col .flx-pbtn.flx-xp { max-height:0!important;margin-top:0!important;opacity:0 } .flx-reliable-connectivity [data-flx=\"cur\"] { position:absolute;left:0;top:0;width:22px;height:26px;z-index:60;opacity:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(27,27,60,.3)) } .flx-reliable-connectivity [data-flx=\"cur\"] svg { display:block;transition:transform .15s } .flx-reliable-connectivity [data-flx=\"cur\"].flx-clk svg { transform:scale(.8) } .flx-reliable-connectivity [data-flx=\"cur\"]::after { content:\"\";position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;border:2px solid rgba(0,172,228,.75);opacity:0 } .flx-reliable-connectivity [data-flx=\"cur\"].flx-clk::after { animation:flx-rc-rip .5s ease-out } @keyframes flx-rc-rip {0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}} .flx-reliable-connectivity .flx-dot { position:absolute;left:0;top:0;width:9px;height:9px;margin:0;border-radius:50%;background:var(--flx-accent);box-shadow:0 0 0 5px rgba(0,172,228,.18);offset-rotate:0deg;offset-anchor:50% 50%;opacity:0;pointer-events:none;z-index:1 } .flx-reliable-connectivity .flx-dot.flx-go { animation:flx-rc-travel 1.7s ease-in-out infinite } @keyframes flx-rc-travel {0%{offset-distance:0%;opacity:0}12%{opacity:1}88%{opacity:1}100%{offset-distance:100%;opacity:0}}";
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
      this._flx=window.FlinksAnimations['reliable-connectivity'].mount(r);
    }
    disconnectedCallback(){ if(this._flx){ this._flx.destroy(); this._flx=null; } }
    play(){ this._flx&&this._flx.play(); }
    pause(){ this._flx&&this._flx.pause(); }
  }
  customElements.define(TAG,FlinksEl);
})();
