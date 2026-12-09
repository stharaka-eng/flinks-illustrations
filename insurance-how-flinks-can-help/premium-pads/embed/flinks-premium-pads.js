/*! Flinks premium-pads – single-file embed (Shadow DOM web component <flinks-premium-pads>) */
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

/* ===== Flinks · Premium PADs (Insurance, card 01) — animation logic. Sequence/timings 1:1 with original-insurance/a1.html ===== */
(function () {
  function build(c, h) {
    var ct, b, rows, btn;
    return {
      len: 7800,
      init: function () {
        ct = ct || h.ctr('.abs.a'); h.C0(ct); h.cur();
        b = h.pre('.abs.b', 'an an-slow')[0]; rows = h.pre('.abs.b .bk', 'an an-slow'); rows[1].classList.remove('flx-on'); btn = h.q('.a .pbtn'); h.curHide();
      },
      steps: [[400, function () { h.curTo(btn, 900, [110, 90]); }], [1500, function () { h.click(btn); }], [1900, function () { h.curHide(); }],
        [1850, function () { h.C1(ct); }], [1900, function () { h.V(b); }], [3000, function () { h.V(rows, 250); }],
        [4100, function () { h.curTo(rows[1], 1000, [120, 110]); }], [5200, function () { rows[1].classList.add('flx-on'); h.click(); }],
        [6000, function () { h.curHide(); }]],
      out: function () { h.C0(ct); h.Hd(b); rows[1].classList.remove('flx-on'); },
      fin: function () { rows[1].classList.remove('flx-on'); }
    };
  }
  function setup(c) { c.h = FlinksHH(c); c.cfg = build(c, c.h); }
  function reset(c) { c.h.begin(); c.cfg.init(); }
  function final(c) { c.h.finish(); c.cfg.fin(); }
  function run(c) { c.h.run(c.cfg, reset); }
  window.FlinksAnimations.register('premium-pads', 'flx-premium-pads', { setup: setup, reset: reset, final: final, run: run });
})();


(function(){
  var TAG='flinks-premium-pads', ROOT='flx-premium-pads';
  var MARKUP="<div class=\"flx-premium-pads\" role=\"img\" aria-label=\"Animation: a policyholder taps Connect in a policy purchase flow, picks their bank in the Flinks sheet and the selection is confirmed.\"> <div class=\"flx-scaler\" aria-hidden=\"true\"> <div class=\"flx-stage\" data-flx=\"stage\"><div class=\"flx-canvas\" data-flx=\"canvas\"> <div style=\"position:absolute;left:0;top:0;width:720px;height:500px;transform:translate(0.0px,0.0px)\"><div class=\"flx-abs flx-a\" style=\"\"><div class=\"flx-gb\"><div class=\"flx-in flx-light\"><div class=\"flx-tb2\"><span class=\"flx-dots\"><i></i><i></i><i></i></span>Northgate Insurance</div><div class=\"flx-bd\"><div class=\"flx-hh\">Review and pay</div><div class=\"flx-pol\"><div class=\"flx-kv\" style=\"border:0\"><span>Policy</span><b>Term life, 20 years</b></div><div class=\"flx-kv\"><span>Coverage</span><b>$ 250,000</b></div><div class=\"flx-kv\"><span>Monthly premium</span><b>$ 64.20</b></div></div><div class=\"flx-sv flx-on\"><span class=\"flx-ic\"><svg class=\"flx-ix\" viewBox=\"0 0 24 24\"><g fill=\"currentColor\"><path d=\"M21 11.7499H3C2.04 11.7499 1.25 10.9599 1.25 9.99985V6.67988C1.25 5.99988 1.71998 5.30988 2.34998 5.05988L11.35 1.45991C11.73 1.30991 12.27 1.30991 12.65 1.45991L21.65 5.05988C22.28 5.30988 22.75 6.00988 22.75 6.67988V9.99985C22.75 10.9599 21.96 11.7499 21 11.7499ZM12 2.83991C11.96 2.83991 11.92 2.83986 11.9 2.84986L2.90997 6.4499C2.84997 6.4799 2.75 6.60988 2.75 6.67988V9.99985C2.75 10.1399 2.86 10.2499 3 10.2499H21C21.14 10.2499 21.25 10.1399 21.25 9.99985V6.67988C21.25 6.60988 21.16 6.4799 21.09 6.4499L12.09 2.84986C12.07 2.83986 12.04 2.83991 12 2.83991Z\"/><path d=\"M22 22.7498H2C1.59 22.7498 1.25 22.4098 1.25 21.9998V18.9998C1.25 18.0398 2.04 17.2498 3 17.2498H21C21.96 17.2498 22.75 18.0398 22.75 18.9998V21.9998C22.75 22.4098 22.41 22.7498 22 22.7498ZM2.75 21.2498H21.25V18.9998C21.25 18.8598 21.14 18.7498 21 18.7498H3C2.86 18.7498 2.75 18.8598 2.75 18.9998V21.2498Z\"/><path d=\"M4 18.75C3.59 18.75 3.25 18.41 3.25 18V11C3.25 10.59 3.59 10.25 4 10.25C4.41 10.25 4.75 10.59 4.75 11V18C4.75 18.41 4.41 18.75 4 18.75Z\"/><path d=\"M8.00003 18.75C7.59003 18.75 7.25003 18.41 7.25003 18V11C7.25003 10.59 7.59003 10.25 8.00003 10.25C8.41003 10.25 8.75003 10.59 8.75003 11V18C8.75003 18.41 8.41003 18.75 8.00003 18.75Z\"/><path d=\"M12 18.75C11.59 18.75 11.25 18.41 11.25 18V11C11.25 10.59 11.59 10.25 12 10.25C12.41 10.25 12.75 10.59 12.75 11V18C12.75 18.41 12.41 18.75 12 18.75Z\"/><path d=\"M16 18.75C15.59 18.75 15.25 18.41 15.25 18V11C15.25 10.59 15.59 10.25 16 10.25C16.41 10.25 16.75 10.59 16.75 11V18C16.75 18.41 16.41 18.75 16 18.75Z\"/><path d=\"M20 18.75C19.59 18.75 19.25 18.41 19.25 18V11C19.25 10.59 19.59 10.25 20 10.25C20.41 10.25 20.75 10.59 20.75 11V18C20.75 18.41 20.41 18.75 20 18.75Z\"/><path d=\"M23 22.75H1.00003C0.59003 22.75 0.250031 22.41 0.250031 22C0.250031 21.59 0.59003 21.25 1.00003 21.25H23C23.41 21.25 23.75 21.59 23.75 22C23.75 22.41 23.41 22.75 23 22.75Z\"/><path d=\"M12 9.25C10.76 9.25 9.75003 8.24 9.75003 7C9.75003 5.76 10.76 4.75 12 4.75C13.24 4.75 14.25 5.76 14.25 7C14.25 8.24 13.24 9.25 12 9.25ZM12 6.25C11.59 6.25 11.25 6.59 11.25 7C11.25 7.41 11.59 7.75 12 7.75C12.41 7.75 12.75 7.41 12.75 7C12.75 6.59 12.41 6.25 12 6.25Z\"/></g></svg></span><div class=\"flx-t\"><b>Pay from your bank</b><em>Pre-authorised debit</em></div></div><div class=\"flx-pbtn\">Connect your bank</div></div></div></div></div><div class=\"flx-abs flx-b flx-sheet\" style=\"\"><div class=\"flx-gb\"><div class=\"flx-in flx-light\"><span class=\"flx-flk\"><svg class=\"flx-lg\" width=\"52\" height=\"20\" viewBox=\"0 0 52 20\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M12.5227 8.8153C11.9012 8.03387 11.2371 7.2873 10.5335 6.57899C11.9361 5.16982 13.1478 3.94742 13.172 3.9236C13.25 3.845 13.3117 3.75178 13.3537 3.64928C13.3956 3.54678 13.4171 3.43701 13.4165 3.32626C13.416 3.21551 13.3937 3.10595 13.3508 3.00384C13.3079 2.90174 13.2452 2.80909 13.1664 2.73122C13.0872 2.65323 12.9934 2.59172 12.8903 2.55024C12.7872 2.50876 12.6769 2.48814 12.5658 2.48957C12.4544 2.48922 12.3439 2.51109 12.241 2.55388C12.1381 2.59668 12.0449 2.65955 11.9666 2.73881C11.9421 2.76263 10.7455 3.96985 9.35605 5.36487C8.93109 4.93093 8.49291 4.48871 8.05863 4.05305C9.11602 3.00532 10.0868 2.05632 10.7169 1.44771C10.8775 1.29209 10.9697 1.07906 10.9732 0.855453C10.9768 0.631849 10.8913 0.415986 10.7357 0.255334C10.658 0.175421 10.5653 0.111727 10.4628 0.0679353C10.3603 0.0241439 10.25 0.00112685 10.1385 0.000220632C10.0273 -0.0023149 9.91678 0.0172837 9.81319 0.0578795C9.7096 0.0984752 9.61496 0.159257 9.53506 0.236692C9.41976 0.348542 8.2745 1.45841 6.86015 2.86033C5.44718 1.45945 4.30102 0.349923 4.18641 0.236692C4.10639 0.159237 4.01182 0.0984472 3.90812 0.0578531C3.80441 0.0172591 3.69363 -0.00233018 3.58229 0.000220632C3.47076 0.0011384 3.36054 0.0241564 3.25797 0.0679458C3.1554 0.111735 3.06253 0.175426 2.98473 0.255334C2.82942 0.416163 2.74421 0.632041 2.7479 0.85559C2.75159 1.07914 2.84375 1.29209 3.00429 1.44771C3.63327 2.05632 4.60374 3.00532 5.66251 4.05305C5.22892 4.48837 4.79091 4.93059 4.36526 5.36487C2.97542 3.96985 1.77957 2.76332 1.75541 2.73951C1.677 2.66011 1.58349 2.59711 1.48048 2.5542C1.37747 2.51129 1.26692 2.48932 1.15533 2.48957C1.04403 2.48822 0.933645 2.50908 0.830506 2.55093C0.727367 2.59278 0.633631 2.65477 0.554738 2.73329C0.395978 2.8907 0.306198 3.1047 0.305098 3.32827C0.303997 3.55183 0.391636 3.7667 0.548839 3.92567C0.574385 3.94949 1.78473 5.1719 3.18768 6.58107C2.48405 7.28949 1.81982 8.03605 1.19814 8.81737C0.425061 9.88727 0.00617922 11.1722 0 12.4922C0.00636997 14.306 0.729816 16.0436 2.01247 17.3261C3.29511 18.6086 5.03287 19.3317 6.84666 19.3378C6.84666 19.3378 6.84897 19.3378 6.85105 19.3378H6.87245H6.87633C8.69012 19.3317 10.4279 18.6086 11.7105 17.3261C12.9932 16.0436 13.7166 14.306 13.723 12.4922C13.7172 11.1712 13.2973 9.88529 12.5227 8.8153ZM6.86116 17.6528C5.49038 17.6481 4.17725 17.1006 3.20909 16.1302C2.24093 15.1598 1.69644 13.8454 1.69489 12.4746C1.69489 12.4628 1.69489 12.4452 1.69489 12.4325C1.71531 11.4842 2.02404 10.5646 2.58001 9.79605C3.14495 9.09175 3.74709 8.41808 4.3838 7.77793C4.82706 8.22084 5.26175 8.6565 5.66116 9.05177L5.50996 9.19952C3.76421 10.8945 3.71932 12.3213 3.71966 12.4746C3.72072 13.3043 4.04913 14.1001 4.63361 14.689C5.21808 15.278 6.0114 15.6125 6.8411 15.6198C6.84559 15.6198 6.84942 15.6198 6.85391 15.6198H6.87532H6.88695C7.71617 15.6128 8.50921 15.279 9.09377 14.6908C9.67832 14.1027 10.0072 13.3076 10.0091 12.4784C10.0091 12.321 9.96555 10.8942 8.21876 9.19883L8.06756 9.05108C8.46559 8.65581 8.90029 8.22049 9.34492 7.77758C9.98138 8.41795 10.5836 9.09149 11.149 9.79536C11.7039 10.5622 12.0125 11.4796 12.0338 12.4259C12.0338 12.4421 12.0338 12.4604 12.0338 12.4739C12.032 13.846 11.4863 15.1614 10.5164 16.1319C9.54652 17.1024 8.23137 17.6488 6.8593 17.6514L6.86116 17.6528ZM7.03377 10.4092C8.24202 11.5829 8.31096 12.4746 8.31096 12.4749C8.31043 12.8603 8.15784 13.2299 7.88635 13.5035C7.61487 13.777 7.24654 13.9324 6.86116 13.9359C6.47906 13.9336 6.11315 13.7814 5.84203 13.5122C5.57091 13.2429 5.41615 12.8781 5.41119 12.496C5.41119 12.4867 5.4737 11.5908 6.69024 10.4095C6.74271 10.3588 6.80071 10.3014 6.86284 10.2424C6.9205 10.2997 6.9784 10.3567 7.03191 10.4078L7.03377 10.4092ZM6.86116 7.86285C6.45691 7.46033 6.01296 7.01604 5.55969 6.5638C5.98189 6.13367 6.42271 5.69006 6.86217 5.24888C7.30267 5.69006 7.74214 6.13367 8.1633 6.5638C7.70865 7.01431 7.26459 7.4586 6.8593 7.86112L6.86116 7.86285Z\" fill=\"#00ACE4\"/><path d=\"M16.8082 8.99738V7.50362H18.0399C18.0491 5.48803 18.9486 4.47965 20.7387 4.4785C20.9766 4.47951 21.2139 4.50356 21.4472 4.55031V5.93877C21.3178 5.92252 21.1878 5.91307 21.0575 5.91046C20.881 5.8934 20.7028 5.9135 20.5346 5.96944C20.3663 6.02539 20.2116 6.11596 20.0805 6.2353C19.8819 6.45256 19.7827 6.87522 19.783 7.50328H21.4472V8.99703H19.783V14.7425H18.0399V8.99703L16.8082 8.99738Z\" fill=\"#1B1B3C\"/><path d=\"M23.1279 14.7428V4.74846H24.87V14.7428H23.1279Z\" fill=\"#1B1B3C\"/><path d=\"M26.7269 14.7403V7.50146H28.4698V14.7406L26.7269 14.7403Z\" fill=\"#1B1B3C\"/><path d=\"M26.7269 6.37272V4.71327H28.4698V6.37272H26.7269Z\" fill=\"#1B1B3C\"/><path d=\"M30.4285 14.7407V8.1816C31.4582 7.66027 32.596 7.38829 33.7502 7.3876C34.612 7.3364 35.4606 7.61887 36.1198 8.17642C36.4119 8.46328 36.639 8.80931 36.7863 9.19128C36.9335 9.57325 36.9973 9.98231 36.9734 10.391V14.7407H35.2311V10.2429C35.2348 10.0795 35.2168 9.91641 35.1774 9.75785C35.1334 9.60964 35.0614 9.47124 34.9653 9.35015C34.8308 9.19069 34.6484 9.07904 34.4451 9.03186C34.1424 8.95355 33.8302 8.91788 33.5175 8.92589C33.0659 8.92841 32.6154 8.97092 32.1712 9.05292V14.741L30.4285 14.7407Z\" fill=\"#1B1B3C\"/><path d=\"M38.7103 14.7428V4.79089H40.4537V10.1593L42.8904 7.5036H45.1997L42.0471 10.7265L45.5338 14.7428H43.3317L40.937 11.8875L40.4537 12.3774V14.7428H38.7103Z\" fill=\"#1B1B3C\"/><path d=\"M46.1337 9.65019C46.1164 9.32929 46.1774 9.00899 46.3114 8.71689C46.4454 8.42479 46.6484 8.16966 46.9029 7.97348C47.4582 7.57037 48.1325 7.36474 48.8183 7.38937C49.5117 7.38292 50.1944 7.56168 50.7957 7.90719V9.23316C50.2711 8.99389 49.6995 8.87489 49.123 8.88485C48.2927 8.88485 47.8772 9.08864 47.8765 9.49622C47.8806 9.60254 47.9165 9.70516 47.9797 9.79078C48.0428 9.8764 48.1303 9.94108 48.2307 9.97642C48.5073 10.1069 48.7965 10.209 49.0937 10.2812C49.4416 10.3723 49.7815 10.4914 50.1103 10.6372C50.4643 10.8014 50.7638 11.0636 50.9733 11.3928C51.2256 11.7996 51.3503 12.2726 51.3314 12.7509C51.3349 13.0425 51.2697 13.3308 51.1411 13.5925C51.0124 13.8541 50.8239 14.0818 50.5909 14.2571C50.0275 14.6786 49.3349 14.8903 48.6322 14.8557C47.8289 14.863 47.0377 14.6599 46.3372 14.2668V12.7223C46.9393 13.1376 47.6531 13.3606 48.3846 13.3619C48.7204 13.3966 49.0592 13.3361 49.3622 13.1873C49.4391 13.1247 49.4997 13.0446 49.539 12.9537C49.5784 12.8628 49.5954 12.7638 49.5884 12.665C49.5842 12.554 49.5483 12.4467 49.4849 12.3555C49.4216 12.2643 49.3335 12.1932 49.2311 12.1506C48.9567 12.0058 48.6673 11.8914 48.368 11.8095C48.0304 11.7118 47.6931 11.5975 47.3551 11.4643C47.0136 11.3275 46.7154 11.1008 46.4921 10.8084C46.244 10.4745 46.1175 10.0658 46.1337 9.65019Z\" fill=\"#1B1B3C\"/></svg></span><div class=\"flx-ttl\">Select your institution</div><div class=\"flx-srch\"><svg class=\"flx-sx\" viewBox=\"0 0 15 15\" fill=\"none\"><path d=\"M10.9375 6.875C10.9375 9.11866 9.11866 10.9375 6.875 10.9375C4.63134 10.9375 2.8125 9.11866 2.8125 6.875C2.8125 4.63134 4.63134 2.8125 6.875 2.8125C9.11866 2.8125 10.9375 4.63134 10.9375 6.875Z\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M10 10L12.5 12.5\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>Search 100+ financial institutions</div><div class=\"flx-bk\"><span class=\"flx-av\" style=\"background:#E5484D\">FT</span><div class=\"flx-nm\">FTB<em>ftb.com</em></div><svg class=\"flx-i\" viewBox=\"0 0 24 24\" style=\"stroke-width:2\"><path d=\"M9 6l6 6-6 6\"/></svg></div><div class=\"flx-bk\"><span class=\"flx-av\" style=\"background:#27AE60\">ME</span><div class=\"flx-nm\">Mega Bank<em>megabank.com</em></div><svg class=\"flx-i\" viewBox=\"0 0 24 24\" style=\"stroke-width:2\"><path d=\"M9 6l6 6-6 6\"/></svg></div><div class=\"flx-bk\"><span class=\"flx-av\" style=\"background:#3B6FE0\">PR</span><div class=\"flx-nm\">Prime Bank<em>primebank.com</em></div><svg class=\"flx-i\" viewBox=\"0 0 24 24\" style=\"stroke-width:2\"><path d=\"M9 6l6 6-6 6\"/></svg></div></div></div></div></div> </div></div> </div> </div>";
  var CSS=":host{all:initial;display:block;contain:layout paint style;} .flx-premium-pads { all: initial; --flx-s: 1; --flx-tx: 0px; --flx-ty: 0px; display: block; position: relative; box-sizing: border-box; width: var(--flx-width, 100%); max-width: var(--flx-max-width, 720px); height: var(--flx-height, auto); aspect-ratio: 720 / 500; overflow: hidden; contain: layout paint style; color: var(--flx-text, #1B1B3C); font-family: var(--flx-font-family, 'Flinks Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif); line-height: normal; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-size-adjust: 100%; -webkit-text-size-adjust: 100%; } .flx-premium-pads:not([data-flx-ready]) { visibility: hidden; } .flx-premium-pads *, .flx-premium-pads *::before, .flx-premium-pads *::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid transparent; outline: 0; background: none; box-shadow: none; font: inherit; color: inherit; letter-spacing: inherit; word-spacing: normal; text-transform: none; text-shadow: none; text-decoration: none; transition: none; animation: none; } .flx-premium-pads div, .flx-premium-pads p { display: block; } .flx-premium-pads span, .flx-premium-pads strong, .flx-premium-pads em, .flx-premium-pads b { display: inline; } .flx-premium-pads b, .flx-premium-pads strong { font-weight: 700; } .flx-premium-pads em { font-style: italic; } .flx-premium-pads svg { display: block; max-width: none; max-height: none; } .flx-premium-pads .flx-scaler { position: absolute; left: 0; top: 0; width: 720px; height: 500px; transform-origin: 0 0; transform: translate(var(--flx-tx), var(--flx-ty)) scale(var(--flx-s)); } .flx-premium-pads .flx-stage { position: relative; width: 720px; height: 500px; border-radius: 24px; overflow: hidden; color: var(--flx-text, #1B1B3C); background: var(--flx-bg, #EAFAFF); } .flx-premium-pads.is-static *, .flx-premium-pads.is-static *::before { transition: none !important; animation: none !important; } .flx-premium-pads .flx-canvas { position:absolute; left:0; top:0; width:720px; height:500px; transform:scale(1.00000); transform-origin:0 0; } .flx-premium-pads svg.flx-i { fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; } .flx-premium-pads .flx-abs { position:absolute; } .flx-premium-pads .flx-gb { padding:var(--flx-gb-w,4.000px); border-radius:var(--flx-gb-outer,24.000px); background:var(--flx-gb-gradient,linear-gradient(160deg, #8FD6F2 0%, #DDF3FB 45%, #A9DFF5 100%)); box-shadow:var(--flx-gb-shadow,0 26px 54px -18px rgba(0,172,228,.38), 0 4px 14px rgba(27,27,60,.06)); } .flx-premium-pads .flx-in { position:relative; overflow:hidden; border-radius:var(--flx-gb-inner,20.000px); } .flx-premium-pads .flx-in.flx-light { background:var(--flx-white,#FFFFFF); } .flx-premium-pads .flx-in.flx-dark { background:var(--flx-text,#1B1B3C); color:#fff; } .flx-premium-pads .flx-in.flx-code { background:var(--flx-code-bg,#11132A); color:var(--flx-code-text,#E6E9F5); } .flx-premium-pads .flx-badge { width:38px; height:38px; border-radius:50%; background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); display:grid; place-items:center; flex:none; } .flx-premium-pads .flx-badge svg { width:20px; height:20px; } .flx-premium-pads .flx-pill { display:inline-flex; align-items:center; font-weight:600; font-size:13px; padding:6px 14px; border-radius:999px; color:#fff; white-space:nowrap; flex:none; } .flx-premium-pads .flx-pill.flx-danger { background:var(--flx-danger,#E5484D); } .flx-premium-pads .flx-pill.flx-warning { background:var(--flx-warning,#F2994A); } .flx-premium-pads .flx-pill.flx-success { background:var(--flx-success,#27AE60); } .flx-premium-pads .flx-pill.flx-neutral { background:#E8ECF2; color:#4A4F6A; } .flx-premium-pads .flx-pill.flx-sm { font-size:11px; padding:3px 10px; } .flx-premium-pads .flx-row { display:flex; align-items:center; gap:14px; height:56px; padding:0 16px; background:var(--flx-surface,#F6F8FB); border-radius:14px; font-size:var(--flx-t-item,15px); font-weight:500; } .flx-premium-pads .flx-row.flx-sel { background:#E8F6FC; box-shadow:inset 3px 0 0 var(--flx-accent,#00ACE4); } .flx-premium-pads .flx-ic { width:36px; height:36px; border-radius:50%; background:var(--flx-danger-soft,#FDECEC); color:var(--flx-danger,#E5484D); display:grid; place-items:center; flex:none; } .flx-premium-pads .flx-ic svg { width:18px; height:18px; } .flx-premium-pads .flx-ic.flx-accent { background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); } .flx-premium-pads .flx-btn { display:flex; align-items:center; justify-content:center; height:48px; border-radius:999px; background:var(--flx-accent,#00ACE4); color:#fff; font-size:15.5px; font-weight:600; } .flx-premium-pads .flx-btn.flx-off { background:#9ADBF3; } .flx-premium-pads .flx-btn-o { display:inline-block; background:#fff; border:1px solid #D5DBE5; border-radius:10px; padding:7px 13px; font-size:12.5px; font-weight:500; color:var(--flx-text,#1B1B3C); white-space:nowrap; } .flx-premium-pads .flx-chip { display:inline-flex; align-items:center; gap:6px; height:30px; padding:0 10px; border-radius:999px; background:#fff; border:1px solid var(--flx-hairline,#E3E7EF); font-size:12px; font-weight:500; white-space:nowrap; } .flx-premium-pads .flx-chip i { width:8px; height:8px; border-radius:50%; display:block; } .flx-premium-pads .flx-chip.flx-sel { border-color:var(--flx-accent,#00ACE4); background:#EAF7FD; } .flx-premium-pads .flx-dots { display:flex; gap:6px; align-items:center; } .flx-premium-pads .flx-dots i { width:9px; height:9px; border-radius:50%; background:#D9DEE7; display:block; } .flx-premium-pads .flx-tip { background:var(--flx-text,#1B1B3C); color:#fff; font-size:12.5px; line-height:17px; padding:9px 14px; border-radius:10px; } .flx-premium-pads .flx-num { position:absolute; right:-9px; top:-10px; width:20px; height:20px; border-radius:50%; background:var(--flx-danger,#E5484D); color:#fff; font-size:11px; font-weight:700; display:grid; place-items:center; z-index:2; box-shadow:0 0 0 2px #fff; } .flx-premium-pads .flx-flag { position:relative; } .flx-premium-pads .flx-flag::after { content:\"\"; position:absolute; inset:-3px -6px; border-radius:9px; background:rgba(229,72,77,.035); box-shadow:inset 0 0 0 2px var(--flx-danger,#E5484D); pointer-events:none; } .flx-premium-pads .flx-spn { width:14px; height:14px; color:#9AA3B5; animation:flx-pp-cb-rot 1.4s linear infinite; } @keyframes flx-pp-cb-rot { to{ transform:rotate(360deg); } } .flx-premium-pads .flx-shadow-soft { box-shadow:0 1px 4px rgba(27,27,60,.07); } .flx-premium-pads .flx-floating { box-shadow:0 10px 24px -10px rgba(27,27,60,.28), 0 1px 3px rgba(27,27,60,.08); } .flx-premium-pads .flx-dz { border:1.5px dashed #B3DDEF; border-radius:18px; background:#F2FAFD; padding:16px 12px; text-align:center; } .flx-premium-pads .flx-frow { position:relative; display:flex; align-items:center; gap:12px; height:52px; padding:0 16px; background:#fff; border-radius:16px; box-shadow:0 1px 4px rgba(27,27,60,.07); font-size:15px; font-weight:500; } .flx-premium-pads .flx-tb { display:flex; align-items:center; gap:12px; height:38px; padding:0 16px; } .flx-premium-pads .flx-tb .flx-dots i { background:#3A3E57; } .flx-premium-pads .flx-code { font-family:var(--flx-mono,'Flinks Roboto Mono','Roboto Mono',ui-monospace,Menlo,Consolas,monospace); font-size:12px; line-height:21px; padding:6px 12px 0 8px; color:var(--flx-code-text,#E6E9F5); } .flx-premium-pads .flx-code .flx-ln { display:flex; } .flx-premium-pads .flx-code .flx-no { width:28px; padding-right:12px; text-align:right; color:var(--flx-code-line,#5B6078); flex:none; user-select:none; } .flx-premium-pads .flx-code .flx-tx { white-space:pre; } .flx-premium-pads .flx-code .flx-k { color:var(--flx-code-key,#FFFFFF); } .flx-premium-pads .flx-code .flx-s { color:var(--flx-code-string,#2DC08E); } .flx-premium-pads .flx-code .flx-n { color:var(--flx-code-number,#6DD5F5); } .flx-premium-pads .flx-code .flx-m { color:var(--flx-accent,#00ACE4); font-weight:500; } .flx-premium-pads .flx-status { display:inline-flex; align-items:center; font-size:11px; font-weight:700; padding:3px 10px; border-radius:999px; color:#fff; } .flx-premium-pads .flx-status.flx-s200 { background:var(--flx-success,#27AE60); } .flx-premium-pads .flx-status.flx-s202 { background:var(--flx-warning,#F2994A); } .flx-premium-pads .flx-nt *, .flx-premium-pads .flx-rst, .flx-premium-pads .flx-rst * { transition:none !important; } .flx-premium-pads .flx-out { opacity:1 !important; transition-delay:0s !important; } .flx-premium-pads .flx-pill.flx-sm { font-size:13px; padding:4px 10px; } .flx-premium-pads .flx-s .flx-lbl, .flx-premium-pads .flx-s .flx-sv .flx-t em, .flx-premium-pads .flx-s .flx-st .flx-nm em, .flx-premium-pads .flx-s .flx-ax, .flx-premium-pads .flx-s .flx-tb2, .flx-premium-pads .flx-s .flx-b .flx-lbl { font-size:13px; } .flx-premium-pads .flx-tb2 { display:flex; align-items:center; gap:10px; height:38px; padding:0 16px; border-bottom:1px solid #EEF1F6; font-size:13px; font-weight:600; } .flx-premium-pads .flx-tb2 .flx-dots i { background:#D9DEE7; } .flx-premium-pads .flx-bd { padding:14px 16px 16px; } .flx-premium-pads .flx-sv { display:flex; align-items:center; gap:12px; height:56px; padding:0 14px; background:var(--flx-surface,#F6F8FB); border-radius:14px; margin-top:8px; } .flx-premium-pads .flx-sv .flx-ic { background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); width:34px; height:34px; } .flx-premium-pads .flx-sv .flx-ic svg { width:17px; height:17px; } .flx-premium-pads .flx-sv .flx-t { flex:1; min-width:0; } .flx-premium-pads .flx-sv .flx-t b { display:block; font-size:14.5px; font-weight:600; line-height:17px; } .flx-premium-pads .flx-sv .flx-t em { display:block; font-style:normal; font-size:12px; color:var(--flx-muted,#6B7088); line-height:14px; } .flx-premium-pads .flx-sv > svg.flx-i { width:15px; height:15px; color:#8C93A8; flex:none; } .flx-premium-pads .flx-sv.flx-on { background:#E8F6FC; box-shadow:inset 0 0 0 1.5px var(--flx-accent,#00ACE4); } .flx-premium-pads .flx-lbl { font-size:11.5px; font-weight:500; letter-spacing:.05em; text-transform:uppercase; color:var(--flx-muted,#6B7088); } .flx-premium-pads .flx-big { font-size:30px; line-height:34px; font-weight:600; letter-spacing:-.025em; } .flx-premium-pads .flx-pbtn { display:flex; align-items:center; justify-content:center; gap:8px; height:42px; border-radius:999px; background:var(--flx-accent,#00ACE4); color:#fff; font-size:14.5px; font-weight:600; } .flx-premium-pads .flx-pbtn.flx-dk { background:var(--flx-text,#1B1B3C); } .flx-premium-pads .flx-pbtn svg { width:16px; height:16px; stroke-width:2.4; } .flx-premium-pads .flx-gbtn { display:flex; align-items:center; justify-content:center; height:42px; border-radius:999px; background:#fff; border:1px solid #D5DBE5; font-size:14.5px; font-weight:600; } .flx-premium-pads .flx-pw { display:inline-flex; align-items:center; gap:7px; background:#fff; border-radius:999px; padding:7px 13px 7px 9px; font-size:12px; font-weight:600; } .flx-premium-pads .flx-pw svg { width:15px; height:15px; color:var(--flx-accent,#00ACE4); flex:none; } .flx-premium-pads .flx-pw i { width:18px; height:18px; border-radius:50%; background:var(--flx-accent,#00ACE4); display:block; position:relative; } .flx-premium-pads .flx-pw i::after { content:\"\"; position:absolute; left:5px; top:4px; width:5px; height:10px; border-left:2.2px solid #fff; border-top:2.2px solid #fff; border-radius:2px 0 0 0; } .flx-premium-pads .flx-tick { width:22px; height:22px; border-radius:50%; background:var(--flx-success,#27AE60); color:#fff; display:grid; place-items:center; flex:none; } .flx-premium-pads .flx-tick svg { width:12px; height:12px; stroke-width:3.2; } .flx-premium-pads .flx-tick.flx-hold { background:#fff; box-shadow:inset 0 0 0 2px var(--flx-accent,#00ACE4); } .flx-premium-pads .flx-tick.flx-hold b { width:8px; height:8px; border-radius:50%; background:var(--flx-accent,#00ACE4); } .flx-premium-pads .flx-st { display:flex; align-items:center; gap:12px; height:52px; padding:0 14px; background:var(--flx-surface,#F6F8FB); border-radius:14px; margin-top:8px; font-size:14.5px; font-weight:500; } .flx-premium-pads .flx-st .flx-nm { flex:1; min-width:0; } .flx-premium-pads .flx-st .flx-nm b { display:block; font-weight:600; line-height:16px; } .flx-premium-pads .flx-st .flx-nm em { display:block; font-style:normal; font-size:11.5px; color:var(--flx-muted,#6B7088); line-height:14px; } .flx-premium-pads .flx-av { width:30px; height:30px; border-radius:50%; display:grid; place-items:center; font-size:12px; font-weight:700; color:#fff; flex:none; } .flx-premium-pads .flx-kv { display:flex; justify-content:space-between; align-items:center; height:36px; border-top:1px solid var(--flx-hairline,#E3E7EF); font-size:13px; } .flx-premium-pads .flx-kv span { color:var(--flx-muted,#6B7088); } .flx-premium-pads .flx-kv b { font-weight:600; } .flx-premium-pads .flx-flk { display:inline-flex;align-items:center;gap:5px;font-weight:700;font-size:15.5px;letter-spacing:-.02em;color:var(--flx-text,#1B1B3C) } .flx-premium-pads .flx-flk svg { width:16px;height:16px;color:var(--flx-accent,#00ACE4) } .flx-premium-pads .flx-sheet .flx-in { padding:18px 18px 18px } .flx-premium-pads .flx-sheet .flx-ttl { font-size:17px;font-weight:600;letter-spacing:-.015em;margin-top:12px } .flx-premium-pads .flx-srch { display:flex;align-items:center;gap:8px;height:38px;border-radius:12px;background:var(--flx-surface,#F6F8FB);padding:0 12px;margin-top:11px;font-size:13px;color:var(--flx-muted,#6B7088) } .flx-premium-pads .flx-srch svg { width:15px;height:15px } .flx-premium-pads .flx-bk { display:flex;align-items:center;gap:11px;height:50px;padding:0 12px;border-radius:14px;background:#fff;box-shadow:inset 0 0 0 1px var(--flx-hairline,#E3E7EF);margin-top:8px;font-size:14.5px;font-weight:600 } .flx-premium-pads .flx-bk em { display:block;font-style:normal;font-size:11.5px;color:var(--flx-muted,#6B7088);font-weight:500 } .flx-premium-pads .flx-bk .flx-nm { flex:1 } .flx-premium-pads .flx-bk .flx-av { width:28px;height:28px;font-size:11.5px } .flx-premium-pads .flx-bk>svg { width:14px;height:14px;color:#8C93A8 } .flx-premium-pads .flx-bk.flx-on { background:#E8F6FC;box-shadow:inset 0 0 0 1.5px var(--flx-accent,#00ACE4) } .flx-premium-pads .flx-fld { margin-top:9px } .flx-premium-pads .flx-fld span { display:block;font-size:11.5px;color:var(--flx-muted,#6B7088);margin-bottom:4px;font-weight:500 } .flx-premium-pads .flx-fld div { height:38px;border-radius:11px;background:var(--flx-surface,#F6F8FB);display:flex;align-items:center;padding:0 12px;font-size:13px;font-weight:500 } .flx-premium-pads .flx-pol { margin-top:10px;padding:12px 14px;border-radius:14px;background:var(--flx-surface,#F6F8FB) } .flx-premium-pads .flx-pol .flx-kv { height:30px;font-size:13px } .flx-premium-pads .flx-a { left:46px;top:50px;width:318px;z-index:1 } .flx-premium-pads .flx-a .flx-hh { font-size:15.5px;font-weight:600 } .flx-premium-pads .flx-a .flx-pbtn { margin-top:12px;height:40px } .flx-premium-pads .flx-b { left:352px;top:112px;width:340px;z-index:2 } .flx-premium-pads .flx-b .flx-in { padding:18px 18px 16px } .flx-premium-pads .flx-tb2 { padding:0 16px;font-size:12px;font-weight:500;color:var(--flx-muted,#6B7088) } .flx-premium-pads .flx-in:has(>.flx-tb2) { padding:4px } .flx-premium-pads .flx-bd { display:flex;flex-direction:column;padding:14px 16px 16px } .flx-premium-pads .flx-bd>* { margin-top:0!important } .flx-premium-pads .flx-pill { line-height:16px } .flx-premium-pads .flx-pill.flx-sm { font-size:13px;padding:4px 10px } .flx-premium-pads .flx-sv .flx-t b { line-height:18px;margin-bottom:1px } .flx-premium-pads .flx-sv .flx-t em { line-height:15px } .flx-premium-pads .flx-sv .flx-ic svg.flx-ix { width:24px;height:24px;fill:currentColor;stroke:none } .flx-premium-pads .flx-bk .flx-nm { line-height:18px } .flx-premium-pads .flx-bk .flx-nm em { margin-top:1px;line-height:14px } .flx-premium-pads .flx-flk { display:block;line-height:0 } .flx-premium-pads .flx-flk svg.flx-lg { width:51.33px;height:19.34px } .flx-premium-pads svg.flx-sx { width:15px;height:15px;flex:none } .flx-premium-pads .flx-a { left:51px;top:43px;width:311px } .flx-premium-pads .flx-a .flx-bd { gap:10px } .flx-premium-pads .flx-a .flx-hh { font-size:15.5px;line-height:19px } .flx-premium-pads .flx-a .flx-pol { margin:0;padding:12px 14px } .flx-premium-pads .flx-a .flx-pol .flx-kv { height:30px } .flx-premium-pads .flx-a .flx-pbtn { height:40px } .flx-premium-pads .flx-b { left:328px;top:129px;width:340px } .flx-premium-pads .flx-b .flx-in { padding:20px 22px 22px;display:flex;flex-direction:column;gap:10px } .flx-premium-pads .flx-b .flx-ttl { margin:0;font-size:17px;line-height:21px;letter-spacing:-.3px } .flx-premium-pads .flx-b .flx-srch { margin:0;height:38px;font-size:13px } .flx-premium-pads .flx-b .flx-bk { margin:0 } .flx-premium-pads .flx-sv, .flx-premium-pads .flx-a .flx-sv .flx-ck { transition:background .4s,box-shadow .4s } .flx-premium-pads .flx-pbtn { transition:transform .16s ease } .flx-premium-pads .flx-press { transform:scale(.95) } .flx-premium-pads .flx-an { opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.8,.25,1);will-change:opacity,transform;backface-visibility:hidden } .flx-premium-pads .flx-an-r { transform:translateX(56px) } .flx-premium-pads .flx-an-l { transform:translateX(-48px) } .flx-premium-pads .flx-an-dn { transform:translateY(-26px) } .flx-premium-pads .flx-an-pop { transform:scale(.55) } .flx-premium-pads .flx-an-grow { opacity:1;transform:scaleY(0);transform-origin:50% 100% } .flx-premium-pads .flx-an.flx-an-pop { transition:opacity .35s ease,transform .45s cubic-bezier(.3,1.5,.5,1) } .flx-premium-pads .flx-an.flx-v { opacity:1;transform:none } .flx-premium-pads .flx-big, .flx-premium-pads .flx-amt .flx-big, .flx-premium-pads .flx-sum b { font-variant-numeric:tabular-nums } .flx-premium-pads .flx-tick { transition:background .35s,box-shadow .35s,color .35s } .flx-premium-pads .flx-tick svg { transition:opacity .3s,transform .4s cubic-bezier(.3,1.6,.5,1) } .flx-premium-pads .flx-tick.flx-pend { background:#fff;box-shadow:inset 0 0 0 2px #C5CCDA;color:transparent } .flx-premium-pads .flx-tick.flx-pend svg { opacity:0;transform:scale(.3) } @keyframes flx-pp-pulse {50%{box-shadow:inset 0 0 0 2px var(--accent),0 0 0 6px rgba(0,172,228,.2)}} .flx-premium-pads .flx-tick.flx-hold.flx-pulse { animation:flx-pp-pulse 1.4s ease-in-out infinite } .flx-premium-pads .flx-prog i { transition:width 1s cubic-bezier(.4,0,.2,1) } .flx-premium-pads .flx-hubsvg path { opacity:0;transition:opacity .6s ease } .flx-premium-pads .flx-hubsvg.flx-on path { opacity:1 } .flx-premium-pads .flx-abs.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-premium-pads .flx-an.flx-an-slow { transition:opacity .9s ease,transform 1.3s cubic-bezier(.2,.8,.25,1) } .flx-premium-pads .flx-an:not(.flx-v) { transition-timing-function:ease-in,cubic-bezier(.8,.2,1,.25) } .flx-premium-pads .flx-an.flx-an-pop:not(.flx-v) { transition-timing-function:ease-in,ease-in } .flx-premium-pads .flx-pbtn.flx-off { background:#C9D2E0!important;color:#fff;transition:background .4s } .flx-premium-pads .flx-nt *, .flx-premium-pads .flx-nt *::after { transition:none!important;animation:none!important } .flx-premium-pads .flx-abs.flx-a .flx-rows, .flx-premium-pads .flx-abs.flx-a .flx-pbtn.flx-xp { max-height:300px;overflow:hidden;transition:max-height .9s cubic-bezier(.4,0,.2,1),margin .9s cubic-bezier(.4,0,.2,1),opacity .5s ease,transform .6s cubic-bezier(.2,.8,.25,1) } .flx-premium-pads .flx-abs.flx-a.flx-col .flx-rows, .flx-premium-pads .flx-abs.flx-a.flx-col .flx-pbtn.flx-xp { max-height:0!important;margin-top:0!important;opacity:0 } .flx-premium-pads [data-flx=\"cur\"] { position:absolute;left:0;top:0;width:22px;height:26px;z-index:60;opacity:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(27,27,60,.3)) } .flx-premium-pads [data-flx=\"cur\"] svg { display:block;transition:transform .15s } .flx-premium-pads [data-flx=\"cur\"].flx-clk svg { transform:scale(.8) } .flx-premium-pads [data-flx=\"cur\"]::after { content:\"\";position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;border:2px solid rgba(0,172,228,.75);opacity:0 } .flx-premium-pads [data-flx=\"cur\"].flx-clk::after { animation:flx-pp-rip .5s ease-out } @keyframes flx-pp-rip {0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}} .flx-premium-pads .flx-dot { position:absolute;left:0;top:0;width:9px;height:9px;margin:0;border-radius:50%;background:var(--flx-accent,#00ACE4);box-shadow:0 0 0 5px rgba(0,172,228,.18);offset-rotate:0deg;offset-anchor:50% 50%;opacity:0;pointer-events:none;z-index:1 } .flx-premium-pads .flx-dot.flx-go { animation:flx-pp-travel 1.7s ease-in-out infinite } @keyframes flx-pp-travel {0%{offset-distance:0%;opacity:0}12%{opacity:1}88%{opacity:1}100%{offset-distance:100%;opacity:0}}";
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
      this._flx=window.FlinksAnimations['premium-pads'].mount(r);
    }
    disconnectedCallback(){ if(this._flx){ this._flx.destroy(); this._flx=null; } }
    play(){ this._flx&&this._flx.play(); }
    pause(){ this._flx&&this._flx.pause(); }
  }
  customElements.define(TAG,FlinksEl);
})();
