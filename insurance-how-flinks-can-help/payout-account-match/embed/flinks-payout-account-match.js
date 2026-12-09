/*! Flinks payout-account-match – single-file embed (Shadow DOM web component <flinks-payout-account-match>) */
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

/* ===== Flinks · Payout account match (Insurance, card 03) — animation logic. Sequence/timings 1:1 with original-insurance/a3.html ===== */
(function () {
  function build(c, h) {
    var ct, b, rows, btn;
    return {
      len: 7000,
      init: function () {
        ct = ct || h.ctr('.abs.a'); h.C0(ct); h.cur();
        b = h.pre('.abs.b', 'an an-slow')[0]; rows = h.pre('.abs.b .m', 'an an-slow'); btn = h.q('.abs.b .pbtn'); h.curHide();
      },
      steps: [[900, function () { h.C1(ct); }], [950, function () { h.V(b); }], [2100, function () { h.V(rows, 350); }],
        [3700, function () { h.curTo(btn, 900, [130, 100]); }], [4800, function () { h.click(btn); }], [5300, function () { h.curHide(); }]],
      out: function () { h.C0(ct); h.Hd(b); },
      fin: function () {}
    };
  }
  function setup(c) { c.h = FlinksHH(c); c.cfg = build(c, c.h); }
  function reset(c) { c.h.begin(); c.cfg.init(); }
  function final(c) { c.h.finish(); c.cfg.fin(); }
  function run(c) { c.h.run(c.cfg, reset); }
  window.FlinksAnimations.register('payout-account-match', 'flx-payout-account-match', { setup: setup, reset: reset, final: final, run: run });
})();


(function(){
  var TAG='flinks-payout-account-match', ROOT='flx-payout-account-match';
  var MARKUP="<div class=\"flx-payout-account-match\" role=\"img\" aria-label=\"Animation: an account holder name and address from the bank are matched against the insurer records before a payout.\"> <div class=\"flx-scaler\" aria-hidden=\"true\"> <div class=\"flx-stage\" data-flx=\"stage\"><div class=\"flx-canvas\" data-flx=\"canvas\"> <div style=\"position:absolute;left:0;top:0;width:720px;height:500px;transform:translate(0.0px,0.0px)\"><div class=\"flx-abs flx-a\" style=\"\"><div class=\"flx-gb\"><div class=\"flx-in flx-light\"><div class=\"flx-tb2\"><span class=\"flx-dots\"><i></i><i></i><i></i></span>Northgate Insurance</div><div class=\"flx-bd\"><div class=\"flx-hh\">Update banking details</div><div class=\"flx-lbl\" style=\"margin-top:12px\">Policyholder record</div><div class=\"flx-pol\"><div class=\"flx-kv\"><span>Name</span><b>Alex Morgan</b></div><div class=\"flx-kv\"><span>Address</span><b>24 Maple Street</b></div></div></div></div></div></div><div class=\"flx-abs flx-b\" style=\"\"><div class=\"flx-gb\"><div class=\"flx-in flx-light\"><div class=\"flx-h\">Account match<span class=\"flx-lbl\">Bank vs your records</span></div><div class=\"flx-m\"><span class=\"flx-tick\"><svg class=\"flx-i\" viewBox=\"0 0 24 24\" style=\"stroke-width:3\"><path d=\"M5 12.5l4.5 4.5L19 7.5\"/></svg></span><div class=\"flx-nm\">Account holder name<em>Alex Morgan</em></div><span class=\"flx-pill flx-success flx-sm\">Match</span></div><div class=\"flx-m\"><span class=\"flx-tick\"><svg class=\"flx-i\" viewBox=\"0 0 24 24\" style=\"stroke-width:3\"><path d=\"M5 12.5l4.5 4.5L19 7.5\"/></svg></span><div class=\"flx-nm\">Address<em>24 Maple Street</em></div><span class=\"flx-pill flx-success flx-sm\">Match</span></div><div class=\"flx-pbtn\">Release payout</div></div></div></div></div> </div></div> </div> </div>";
  var CSS=":host{all:initial;display:block;contain:layout paint style;} .flx-payout-account-match { all: initial; --flx-s: 1; --flx-tx: 0px; --flx-ty: 0px; display: block; position: relative; box-sizing: border-box; width: var(--flx-width, 100%); max-width: var(--flx-max-width, 720px); height: var(--flx-height, auto); aspect-ratio: 720 / 500; overflow: hidden; contain: layout paint style; color: var(--flx-text, #1B1B3C); font-family: var(--flx-font-family, 'Flinks Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif); line-height: normal; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-size-adjust: 100%; -webkit-text-size-adjust: 100%; } .flx-payout-account-match:not([data-flx-ready]) { visibility: hidden; } .flx-payout-account-match *, .flx-payout-account-match *::before, .flx-payout-account-match *::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid transparent; outline: 0; background: none; box-shadow: none; font: inherit; color: inherit; letter-spacing: inherit; word-spacing: normal; text-transform: none; text-shadow: none; text-decoration: none; transition: none; animation: none; } .flx-payout-account-match div, .flx-payout-account-match p { display: block; } .flx-payout-account-match span, .flx-payout-account-match strong, .flx-payout-account-match em, .flx-payout-account-match b { display: inline; } .flx-payout-account-match b, .flx-payout-account-match strong { font-weight: 700; } .flx-payout-account-match em { font-style: italic; } .flx-payout-account-match svg { display: block; max-width: none; max-height: none; } .flx-payout-account-match .flx-scaler { position: absolute; left: 0; top: 0; width: 720px; height: 500px; transform-origin: 0 0; transform: translate(var(--flx-tx), var(--flx-ty)) scale(var(--flx-s)); } .flx-payout-account-match .flx-stage { position: relative; width: 720px; height: 500px; border-radius: 24px; overflow: hidden; color: var(--flx-text, #1B1B3C); background: var(--flx-bg, #EAFAFF); } .flx-payout-account-match.is-static *, .flx-payout-account-match.is-static *::before { transition: none !important; animation: none !important; } .flx-payout-account-match .flx-canvas { position:absolute; left:0; top:0; width:720px; height:500px; transform:scale(1.00000); transform-origin:0 0; } .flx-payout-account-match svg.flx-i { fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; } .flx-payout-account-match .flx-abs { position:absolute; } .flx-payout-account-match .flx-gb { padding:var(--flx-gb-w,4.000px); border-radius:var(--flx-gb-outer,24.000px); background:var(--flx-gb-gradient,linear-gradient(160deg, #8FD6F2 0%, #DDF3FB 45%, #A9DFF5 100%)); box-shadow:var(--flx-gb-shadow,0 26px 54px -18px rgba(0,172,228,.38), 0 4px 14px rgba(27,27,60,.06)); } .flx-payout-account-match .flx-in { position:relative; overflow:hidden; border-radius:var(--flx-gb-inner,20.000px); } .flx-payout-account-match .flx-in.flx-light { background:var(--flx-white,#FFFFFF); } .flx-payout-account-match .flx-in.flx-dark { background:var(--flx-text,#1B1B3C); color:#fff; } .flx-payout-account-match .flx-in.flx-code { background:var(--flx-code-bg,#11132A); color:var(--flx-code-text,#E6E9F5); } .flx-payout-account-match .flx-badge { width:38px; height:38px; border-radius:50%; background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); display:grid; place-items:center; flex:none; } .flx-payout-account-match .flx-badge svg { width:20px; height:20px; } .flx-payout-account-match .flx-pill { display:inline-flex; align-items:center; font-weight:600; font-size:13px; padding:6px 14px; border-radius:999px; color:#fff; white-space:nowrap; flex:none; } .flx-payout-account-match .flx-pill.flx-danger { background:var(--flx-danger,#E5484D); } .flx-payout-account-match .flx-pill.flx-warning { background:var(--flx-warning,#F2994A); } .flx-payout-account-match .flx-pill.flx-success { background:var(--flx-success,#27AE60); } .flx-payout-account-match .flx-pill.flx-neutral { background:#E8ECF2; color:#4A4F6A; } .flx-payout-account-match .flx-pill.flx-sm { font-size:11px; padding:3px 10px; } .flx-payout-account-match .flx-row { display:flex; align-items:center; gap:14px; height:56px; padding:0 16px; background:var(--flx-surface,#F6F8FB); border-radius:14px; font-size:var(--flx-t-item,15px); font-weight:500; } .flx-payout-account-match .flx-row.flx-sel { background:#E8F6FC; box-shadow:inset 3px 0 0 var(--flx-accent,#00ACE4); } .flx-payout-account-match .flx-ic { width:36px; height:36px; border-radius:50%; background:var(--flx-danger-soft,#FDECEC); color:var(--flx-danger,#E5484D); display:grid; place-items:center; flex:none; } .flx-payout-account-match .flx-ic svg { width:18px; height:18px; } .flx-payout-account-match .flx-ic.flx-accent { background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); } .flx-payout-account-match .flx-btn { display:flex; align-items:center; justify-content:center; height:48px; border-radius:999px; background:var(--flx-accent,#00ACE4); color:#fff; font-size:15.5px; font-weight:600; } .flx-payout-account-match .flx-btn.flx-off { background:#9ADBF3; } .flx-payout-account-match .flx-btn-o { display:inline-block; background:#fff; border:1px solid #D5DBE5; border-radius:10px; padding:7px 13px; font-size:12.5px; font-weight:500; color:var(--flx-text,#1B1B3C); white-space:nowrap; } .flx-payout-account-match .flx-chip { display:inline-flex; align-items:center; gap:6px; height:30px; padding:0 10px; border-radius:999px; background:#fff; border:1px solid var(--flx-hairline,#E3E7EF); font-size:12px; font-weight:500; white-space:nowrap; } .flx-payout-account-match .flx-chip i { width:8px; height:8px; border-radius:50%; display:block; } .flx-payout-account-match .flx-chip.flx-sel { border-color:var(--flx-accent,#00ACE4); background:#EAF7FD; } .flx-payout-account-match .flx-dots { display:flex; gap:6px; align-items:center; } .flx-payout-account-match .flx-dots i { width:9px; height:9px; border-radius:50%; background:#D9DEE7; display:block; } .flx-payout-account-match .flx-tip { background:var(--flx-text,#1B1B3C); color:#fff; font-size:12.5px; line-height:17px; padding:9px 14px; border-radius:10px; } .flx-payout-account-match .flx-num { position:absolute; right:-9px; top:-10px; width:20px; height:20px; border-radius:50%; background:var(--flx-danger,#E5484D); color:#fff; font-size:11px; font-weight:700; display:grid; place-items:center; z-index:2; box-shadow:0 0 0 2px #fff; } .flx-payout-account-match .flx-flag { position:relative; } .flx-payout-account-match .flx-flag::after { content:\"\"; position:absolute; inset:-3px -6px; border-radius:9px; background:rgba(229,72,77,.035); box-shadow:inset 0 0 0 2px var(--flx-danger,#E5484D); pointer-events:none; } .flx-payout-account-match .flx-spn { width:14px; height:14px; color:#9AA3B5; animation:flx-pm-cb-rot 1.4s linear infinite; } @keyframes flx-pm-cb-rot { to{ transform:rotate(360deg); } } .flx-payout-account-match .flx-shadow-soft { box-shadow:0 1px 4px rgba(27,27,60,.07); } .flx-payout-account-match .flx-floating { box-shadow:0 10px 24px -10px rgba(27,27,60,.28), 0 1px 3px rgba(27,27,60,.08); } .flx-payout-account-match .flx-dz { border:1.5px dashed #B3DDEF; border-radius:18px; background:#F2FAFD; padding:16px 12px; text-align:center; } .flx-payout-account-match .flx-frow { position:relative; display:flex; align-items:center; gap:12px; height:52px; padding:0 16px; background:#fff; border-radius:16px; box-shadow:0 1px 4px rgba(27,27,60,.07); font-size:15px; font-weight:500; } .flx-payout-account-match .flx-tb { display:flex; align-items:center; gap:12px; height:38px; padding:0 16px; } .flx-payout-account-match .flx-tb .flx-dots i { background:#3A3E57; } .flx-payout-account-match .flx-code { font-family:var(--flx-mono,'Flinks Roboto Mono','Roboto Mono',ui-monospace,Menlo,Consolas,monospace); font-size:12px; line-height:21px; padding:6px 12px 0 8px; color:var(--flx-code-text,#E6E9F5); } .flx-payout-account-match .flx-code .flx-ln { display:flex; } .flx-payout-account-match .flx-code .flx-no { width:28px; padding-right:12px; text-align:right; color:var(--flx-code-line,#5B6078); flex:none; user-select:none; } .flx-payout-account-match .flx-code .flx-tx { white-space:pre; } .flx-payout-account-match .flx-code .flx-k { color:var(--flx-code-key,#FFFFFF); } .flx-payout-account-match .flx-code .flx-s { color:var(--flx-code-string,#2DC08E); } .flx-payout-account-match .flx-code .flx-n { color:var(--flx-code-number,#6DD5F5); } .flx-payout-account-match .flx-code .flx-m { color:var(--flx-accent,#00ACE4); font-weight:500; } .flx-payout-account-match .flx-status { display:inline-flex; align-items:center; font-size:11px; font-weight:700; padding:3px 10px; border-radius:999px; color:#fff; } .flx-payout-account-match .flx-status.flx-s200 { background:var(--flx-success,#27AE60); } .flx-payout-account-match .flx-status.flx-s202 { background:var(--flx-warning,#F2994A); } .flx-payout-account-match .flx-nt *, .flx-payout-account-match .flx-rst, .flx-payout-account-match .flx-rst * { transition:none !important; } .flx-payout-account-match .flx-out { opacity:1 !important; transition-delay:0s !important; } .flx-payout-account-match .flx-pill.flx-sm { font-size:13px; padding:4px 10px; } .flx-payout-account-match .flx-s .flx-lbl, .flx-payout-account-match .flx-s .flx-sv .flx-t em, .flx-payout-account-match .flx-s .flx-st .flx-nm em, .flx-payout-account-match .flx-s .flx-ax, .flx-payout-account-match .flx-s .flx-tb2, .flx-payout-account-match .flx-s .flx-b .flx-lbl { font-size:13px; } .flx-payout-account-match .flx-tb2 { display:flex; align-items:center; gap:10px; height:38px; padding:0 16px; border-bottom:1px solid #EEF1F6; font-size:13px; font-weight:600; } .flx-payout-account-match .flx-tb2 .flx-dots i { background:#D9DEE7; } .flx-payout-account-match .flx-bd { padding:14px 16px 16px; } .flx-payout-account-match .flx-sv { display:flex; align-items:center; gap:12px; height:56px; padding:0 14px; background:var(--flx-surface,#F6F8FB); border-radius:14px; margin-top:8px; } .flx-payout-account-match .flx-sv .flx-ic { background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); width:34px; height:34px; } .flx-payout-account-match .flx-sv .flx-ic svg { width:17px; height:17px; } .flx-payout-account-match .flx-sv .flx-t { flex:1; min-width:0; } .flx-payout-account-match .flx-sv .flx-t b { display:block; font-size:14.5px; font-weight:600; line-height:17px; } .flx-payout-account-match .flx-sv .flx-t em { display:block; font-style:normal; font-size:12px; color:var(--flx-muted,#6B7088); line-height:14px; } .flx-payout-account-match .flx-sv > svg.flx-i { width:15px; height:15px; color:#8C93A8; flex:none; } .flx-payout-account-match .flx-sv.flx-on { background:#E8F6FC; box-shadow:inset 0 0 0 1.5px var(--flx-accent,#00ACE4); } .flx-payout-account-match .flx-lbl { font-size:11.5px; font-weight:500; letter-spacing:.05em; text-transform:uppercase; color:var(--flx-muted,#6B7088); } .flx-payout-account-match .flx-big { font-size:30px; line-height:34px; font-weight:600; letter-spacing:-.025em; } .flx-payout-account-match .flx-pbtn { display:flex; align-items:center; justify-content:center; gap:8px; height:42px; border-radius:999px; background:var(--flx-accent,#00ACE4); color:#fff; font-size:14.5px; font-weight:600; } .flx-payout-account-match .flx-pbtn.flx-dk { background:var(--flx-text,#1B1B3C); } .flx-payout-account-match .flx-pbtn svg { width:16px; height:16px; stroke-width:2.4; } .flx-payout-account-match .flx-gbtn { display:flex; align-items:center; justify-content:center; height:42px; border-radius:999px; background:#fff; border:1px solid #D5DBE5; font-size:14.5px; font-weight:600; } .flx-payout-account-match .flx-pw { display:inline-flex; align-items:center; gap:7px; background:#fff; border-radius:999px; padding:7px 13px 7px 9px; font-size:12px; font-weight:600; } .flx-payout-account-match .flx-pw svg { width:15px; height:15px; color:var(--flx-accent,#00ACE4); flex:none; } .flx-payout-account-match .flx-pw i { width:18px; height:18px; border-radius:50%; background:var(--flx-accent,#00ACE4); display:block; position:relative; } .flx-payout-account-match .flx-pw i::after { content:\"\"; position:absolute; left:5px; top:4px; width:5px; height:10px; border-left:2.2px solid #fff; border-top:2.2px solid #fff; border-radius:2px 0 0 0; } .flx-payout-account-match .flx-tick { width:22px; height:22px; border-radius:50%; background:var(--flx-success,#27AE60); color:#fff; display:grid; place-items:center; flex:none; } .flx-payout-account-match .flx-tick svg { width:12px; height:12px; stroke-width:3.2; } .flx-payout-account-match .flx-tick.flx-hold { background:#fff; box-shadow:inset 0 0 0 2px var(--flx-accent,#00ACE4); } .flx-payout-account-match .flx-tick.flx-hold b { width:8px; height:8px; border-radius:50%; background:var(--flx-accent,#00ACE4); } .flx-payout-account-match .flx-st { display:flex; align-items:center; gap:12px; height:52px; padding:0 14px; background:var(--flx-surface,#F6F8FB); border-radius:14px; margin-top:8px; font-size:14.5px; font-weight:500; } .flx-payout-account-match .flx-st .flx-nm { flex:1; min-width:0; } .flx-payout-account-match .flx-st .flx-nm b { display:block; font-weight:600; line-height:16px; } .flx-payout-account-match .flx-st .flx-nm em { display:block; font-style:normal; font-size:11.5px; color:var(--flx-muted,#6B7088); line-height:14px; } .flx-payout-account-match .flx-av { width:30px; height:30px; border-radius:50%; display:grid; place-items:center; font-size:12px; font-weight:700; color:#fff; flex:none; } .flx-payout-account-match .flx-kv { display:flex; justify-content:space-between; align-items:center; height:36px; border-top:1px solid var(--flx-hairline,#E3E7EF); font-size:13px; } .flx-payout-account-match .flx-kv span { color:var(--flx-muted,#6B7088); } .flx-payout-account-match .flx-kv b { font-weight:600; } .flx-payout-account-match .flx-a { left:48px;top:50px;width:320px;z-index:1 } .flx-payout-account-match .flx-a .flx-hh { font-size:15.5px;font-weight:600 } .flx-payout-account-match .flx-a .flx-pol .flx-kv:first-child { border:0 } .flx-payout-account-match .flx-b { left:340px;top:176px;width:340px;z-index:2 } .flx-payout-account-match .flx-b .flx-in { padding:18px 20px 20px } .flx-payout-account-match .flx-b .flx-h { display:flex;align-items:center;justify-content:space-between;font-size:15.5px;font-weight:600 } .flx-payout-account-match .flx-b .flx-m { display:flex;align-items:center;gap:12px;height:58px;padding:0 14px;border-radius:14px;background:var(--flx-surface,#F6F8FB);margin-top:10px } .flx-payout-account-match .flx-b .flx-m .flx-nm { flex:1;font-size:14.5px;font-weight:600;line-height:17px } .flx-payout-account-match .flx-b .flx-m .flx-nm em { display:block;font-style:normal;font-size:12px;color:var(--flx-muted,#6B7088);font-weight:500 } .flx-payout-account-match .flx-b .flx-m .flx-pill { flex:none } .flx-payout-account-match .flx-b .flx-pbtn { margin-top:14px;height:42px } .flx-payout-account-match .flx-tb2 { padding:0 16px;font-size:12px;font-weight:500;color:var(--flx-muted,#6B7088) } .flx-payout-account-match .flx-in:has(>.flx-tb2) { padding:4px } .flx-payout-account-match .flx-bd { display:flex;flex-direction:column;padding:14px 16px 16px } .flx-payout-account-match .flx-bd>* { margin-top:0!important } .flx-payout-account-match .flx-pill { line-height:16px } .flx-payout-account-match .flx-pill.flx-sm { font-size:13px;padding:4px 10px } .flx-payout-account-match .flx-sv .flx-t b { line-height:18px;margin-bottom:1px } .flx-payout-account-match .flx-sv .flx-t em { line-height:15px } .flx-payout-account-match .flx-sv .flx-ic svg.flx-ix { width:24px;height:24px;fill:currentColor;stroke:none } .flx-payout-account-match .flx-bk .flx-nm { line-height:18px } .flx-payout-account-match .flx-bk .flx-nm em { margin-top:1px;line-height:14px } .flx-payout-account-match .flx-flk { display:block;line-height:0 } .flx-payout-account-match .flx-flk svg.flx-lg { width:51.33px;height:19.34px } .flx-payout-account-match svg.flx-sx { width:15px;height:15px;flex:none } .flx-payout-account-match .flx-a { left:51px;top:57px;width:301px } .flx-payout-account-match .flx-a .flx-bd { gap:11px } .flx-payout-account-match .flx-a .flx-hh { margin:0;font-size:15.5px;line-height:19px } .flx-payout-account-match .flx-a .flx-lbl { margin:0!important;line-height:14px } .flx-payout-account-match .flx-a .flx-pol { margin:0;padding:0;background:none;display:flex;flex-direction:column;gap:11px } .flx-payout-account-match .flx-a .flx-pol .flx-kv { height:36px } .flx-payout-account-match .flx-a .flx-pol .flx-kv:first-child { height:26px;align-items:flex-start } .flx-payout-account-match .flx-b { left:324px;top:185px;width:340px } .flx-payout-account-match .flx-b .flx-in { padding:22px 24px;display:flex;flex-direction:column;gap:12px } .flx-payout-account-match .flx-b .flx-m { margin:0;height:58px } .flx-payout-account-match .flx-b .flx-m .flx-nm { line-height:18px } .flx-payout-account-match .flx-b .flx-m .flx-nm em { margin-top:1px;line-height:15px } .flx-payout-account-match .flx-b .flx-pbtn { margin:0;height:42px } .flx-payout-account-match .flx-sv, .flx-payout-account-match .flx-a .flx-sv .flx-ck { transition:background .4s,box-shadow .4s } .flx-payout-account-match .flx-pbtn { transition:transform .16s ease } .flx-payout-account-match .flx-press { transform:scale(.95) } .flx-payout-account-match .flx-an { opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.8,.25,1);will-change:opacity,transform;backface-visibility:hidden } .flx-payout-account-match .flx-an-r { transform:translateX(56px) } .flx-payout-account-match .flx-an-l { transform:translateX(-48px) } .flx-payout-account-match .flx-an-dn { transform:translateY(-26px) } .flx-payout-account-match .flx-an-pop { transform:scale(.55) } .flx-payout-account-match .flx-an-grow { opacity:1;transform:scaleY(0);transform-origin:50% 100% } .flx-payout-account-match .flx-an.flx-an-pop { transition:opacity .35s ease,transform .45s cubic-bezier(.3,1.5,.5,1) } .flx-payout-account-match .flx-an.flx-v { opacity:1;transform:none } .flx-payout-account-match .flx-big, .flx-payout-account-match .flx-amt .flx-big, .flx-payout-account-match .flx-sum b { font-variant-numeric:tabular-nums } .flx-payout-account-match .flx-tick { transition:background .35s,box-shadow .35s,color .35s } .flx-payout-account-match .flx-tick svg { transition:opacity .3s,transform .4s cubic-bezier(.3,1.6,.5,1) } .flx-payout-account-match .flx-tick.flx-pend { background:#fff;box-shadow:inset 0 0 0 2px #C5CCDA;color:transparent } .flx-payout-account-match .flx-tick.flx-pend svg { opacity:0;transform:scale(.3) } @keyframes flx-pm-pulse {50%{box-shadow:inset 0 0 0 2px var(--accent),0 0 0 6px rgba(0,172,228,.2)}} .flx-payout-account-match .flx-tick.flx-hold.flx-pulse { animation:flx-pm-pulse 1.4s ease-in-out infinite } .flx-payout-account-match .flx-prog i { transition:width 1s cubic-bezier(.4,0,.2,1) } .flx-payout-account-match .flx-hubsvg path { opacity:0;transition:opacity .6s ease } .flx-payout-account-match .flx-hubsvg.flx-on path { opacity:1 } .flx-payout-account-match .flx-abs.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-payout-account-match .flx-an.flx-an-slow { transition:opacity .9s ease,transform 1.3s cubic-bezier(.2,.8,.25,1) } .flx-payout-account-match .flx-an:not(.flx-v) { transition-timing-function:ease-in,cubic-bezier(.8,.2,1,.25) } .flx-payout-account-match .flx-an.flx-an-pop:not(.flx-v) { transition-timing-function:ease-in,ease-in } .flx-payout-account-match .flx-pbtn.flx-off { background:#C9D2E0!important;color:#fff;transition:background .4s } .flx-payout-account-match .flx-nt *, .flx-payout-account-match .flx-nt *::after { transition:none!important;animation:none!important } .flx-payout-account-match .flx-abs.flx-a .flx-rows, .flx-payout-account-match .flx-abs.flx-a .flx-pbtn.flx-xp { max-height:300px;overflow:hidden;transition:max-height .9s cubic-bezier(.4,0,.2,1),margin .9s cubic-bezier(.4,0,.2,1),opacity .5s ease,transform .6s cubic-bezier(.2,.8,.25,1) } .flx-payout-account-match .flx-abs.flx-a.flx-col .flx-rows, .flx-payout-account-match .flx-abs.flx-a.flx-col .flx-pbtn.flx-xp { max-height:0!important;margin-top:0!important;opacity:0 } .flx-payout-account-match [data-flx=\"cur\"] { position:absolute;left:0;top:0;width:22px;height:26px;z-index:60;opacity:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(27,27,60,.3)) } .flx-payout-account-match [data-flx=\"cur\"] svg { display:block;transition:transform .15s } .flx-payout-account-match [data-flx=\"cur\"].flx-clk svg { transform:scale(.8) } .flx-payout-account-match [data-flx=\"cur\"]::after { content:\"\";position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;border:2px solid rgba(0,172,228,.75);opacity:0 } .flx-payout-account-match [data-flx=\"cur\"].flx-clk::after { animation:flx-pm-rip .5s ease-out } @keyframes flx-pm-rip {0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}} .flx-payout-account-match .flx-dot { position:absolute;left:0;top:0;width:9px;height:9px;margin:0;border-radius:50%;background:var(--flx-accent,#00ACE4);box-shadow:0 0 0 5px rgba(0,172,228,.18);offset-rotate:0deg;offset-anchor:50% 50%;opacity:0;pointer-events:none;z-index:1 } .flx-payout-account-match .flx-dot.flx-go { animation:flx-pm-travel 1.7s ease-in-out infinite } @keyframes flx-pm-travel {0%{offset-distance:0%;opacity:0}12%{opacity:1}88%{opacity:1}100%{offset-distance:100%;opacity:0}}";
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
      this._flx=window.FlinksAnimations['payout-account-match'].mount(r);
    }
    disconnectedCallback(){ if(this._flx){ this._flx.destroy(); this._flx=null; } }
    play(){ this._flx&&this._flx.play(); }
    pause(){ this._flx&&this._flx.pause(); }
  }
  customElements.define(TAG,FlinksEl);
})();
