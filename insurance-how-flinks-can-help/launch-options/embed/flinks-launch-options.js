/*! Flinks launch-options – single-file embed (Shadow DOM web component <flinks-launch-options>) */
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

/* ===== Flinks · Launch options (Insurance, card 04) — animation logic. Sequence/timings 1:1 with original-insurance/a4.html ===== */
(function () {
  function build(c, h) {
    var ct, b, rows, btn, seg;
    return {
      len: 6200,
      init: function () {
        ct = ct || h.ctr('.abs.a'); h.C0(ct); h.cur();
        b = h.pre('.abs.b', 'an an-slow')[0]; rows = h.pre('.abs.b .m', 'an an-slow'); btn = h.q('.a .pbtn'); seg = h.$('.a .steps span')[2]; seg.classList.remove('flx-on'); h.curHide();
      },
      steps: [[400, function () { h.curTo(btn, 900, [110, 90]); }], [1500, function () { h.click(btn); seg.classList.add('flx-on'); }], [1900, function () { h.curHide(); }],
        [1850, function () { h.C1(ct); }], [1900, function () { h.V(b); }], [3000, function () { h.V(rows, 300); }]],
      out: function () { h.C0(ct); h.Hd(b); seg.classList.remove('flx-on'); },
      fin: function () { seg.classList.remove('flx-on'); }
    };
  }
  function setup(c) { c.h = FlinksHH(c); c.cfg = build(c, c.h); }
  function reset(c) { c.h.begin(); c.cfg.init(); }
  function final(c) { c.h.finish(); c.cfg.fin(); }
  function run(c) { c.h.run(c.cfg, reset); }
  window.FlinksAnimations.register('launch-options', 'flx-launch-options', { setup: setup, reset: reset, final: final, run: run });
})();


(function(){
  var TAG='flinks-launch-options', ROOT='flx-launch-options';
  var MARKUP="<div class=\"flx-launch-options\" role=\"img\" aria-label=\"Animation: the customer picks the Flinks Express hosted flow and its branded steps are shown.\"> <div class=\"flx-scaler\" aria-hidden=\"true\"> <div class=\"flx-stage\" data-flx=\"stage\"><div class=\"flx-canvas\" data-flx=\"canvas\"> <div style=\"position:absolute;left:0;top:0;width:720px;height:500px;transform:translate(0.0px,0.0px)\"><div class=\"flx-abs flx-a\" style=\"\"><div class=\"flx-gb\"><div class=\"flx-in flx-light\"><div class=\"flx-tb2\"><span class=\"flx-dots\"><i></i><i></i><i></i></span><span class=\"flx-url\"><svg class=\"flx-i\" viewBox=\"0 0 24 24\" style=\"stroke-width:2\"><rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"2\"/><path d=\"M8 11V8a4 4 0 018 0v3\"/></svg>Hosted by Flinks</span></div><div class=\"flx-bd\"><div class=\"flx-brand\"><span class=\"flx-av\">N</span><b>Northgate Insurance</b></div><div class=\"flx-ttl\">Verify your bank account</div><div class=\"flx-steps\"><span class=\"flx-on\"></span><span class=\"flx-on\"></span><span></span></div><div class=\"flx-bk flx-on\" style=\"margin-top:14px\"><span class=\"flx-av\" style=\"background:#27AE60\">ME</span><div class=\"flx-nm\">Mega Bank<em>megabank.com</em></div><svg class=\"flx-i\" viewBox=\"0 0 24 24\" style=\"stroke-width:2\"><path d=\"M9 6l6 6-6 6\"/></svg></div><div class=\"flx-pbtn\">Continue</div></div></div></div></div><div class=\"flx-abs flx-b\" style=\"\"><div class=\"flx-gb\"><div class=\"flx-in flx-light\"><div class=\"flx-h\">Policyholders<span class=\"flx-lbl\">Flinks Express</span></div><div class=\"flx-m\"><span class=\"flx-av\" style=\"background:#00ACE4\">AM</span><div class=\"flx-nm\">Alex Morgan</div><span class=\"flx-pill flx-success flx-sm\">Verified</span></div><div class=\"flx-m\"><span class=\"flx-av\" style=\"background:#6F58D6\">JL</span><div class=\"flx-nm\">Jordan Lee</div><span class=\"flx-pill flx-warning flx-sm\">Link sent</span></div><div class=\"flx-m\"><span class=\"flx-av\" style=\"background:#F2994A\">SP</span><div class=\"flx-nm\">Sam Patel</div><span class=\"flx-pill flx-success flx-sm\">Verified</span></div></div></div></div></div> </div></div> </div> </div>";
  var CSS=":host{all:initial;display:block;contain:layout paint style;} .flx-launch-options { all: initial; --flx-s: 1; --flx-tx: 0px; --flx-ty: 0px; display: block; position: relative; box-sizing: border-box; width: var(--flx-width, 100%); max-width: var(--flx-max-width, 720px); height: var(--flx-height, auto); aspect-ratio: 720 / 500; overflow: hidden; contain: layout paint style; color: var(--flx-text, #1B1B3C); font-family: var(--flx-font-family, 'Flinks Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif); line-height: normal; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-size-adjust: 100%; -webkit-text-size-adjust: 100%; } .flx-launch-options:not([data-flx-ready]) { visibility: hidden; } .flx-launch-options *, .flx-launch-options *::before, .flx-launch-options *::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid transparent; outline: 0; background: none; box-shadow: none; font: inherit; color: inherit; letter-spacing: inherit; word-spacing: normal; text-transform: none; text-shadow: none; text-decoration: none; transition: none; animation: none; } .flx-launch-options div, .flx-launch-options p { display: block; } .flx-launch-options span, .flx-launch-options strong, .flx-launch-options em, .flx-launch-options b { display: inline; } .flx-launch-options b, .flx-launch-options strong { font-weight: 700; } .flx-launch-options em { font-style: italic; } .flx-launch-options svg { display: block; max-width: none; max-height: none; } .flx-launch-options .flx-scaler { position: absolute; left: 0; top: 0; width: 720px; height: 500px; transform-origin: 0 0; transform: translate(var(--flx-tx), var(--flx-ty)) scale(var(--flx-s)); } .flx-launch-options .flx-stage { position: relative; width: 720px; height: 500px; border-radius: 24px; overflow: hidden; color: var(--flx-text, #1B1B3C); background: var(--flx-bg, #EAFAFF); } .flx-launch-options.is-static *, .flx-launch-options.is-static *::before { transition: none !important; animation: none !important; } .flx-launch-options .flx-canvas { position:absolute; left:0; top:0; width:720px; height:500px; transform:scale(1.00000); transform-origin:0 0; } .flx-launch-options svg.flx-i { fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; } .flx-launch-options .flx-abs { position:absolute; } .flx-launch-options .flx-gb { padding:var(--flx-gb-w,4.000px); border-radius:var(--flx-gb-outer,24.000px); background:var(--flx-gb-gradient,linear-gradient(160deg, #8FD6F2 0%, #DDF3FB 45%, #A9DFF5 100%)); box-shadow:var(--flx-gb-shadow,0 26px 54px -18px rgba(0,172,228,.38), 0 4px 14px rgba(27,27,60,.06)); } .flx-launch-options .flx-in { position:relative; overflow:hidden; border-radius:var(--flx-gb-inner,20.000px); } .flx-launch-options .flx-in.flx-light { background:var(--flx-white,#FFFFFF); } .flx-launch-options .flx-in.flx-dark { background:var(--flx-text,#1B1B3C); color:#fff; } .flx-launch-options .flx-in.flx-code { background:var(--flx-code-bg,#11132A); color:var(--flx-code-text,#E6E9F5); } .flx-launch-options .flx-badge { width:38px; height:38px; border-radius:50%; background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); display:grid; place-items:center; flex:none; } .flx-launch-options .flx-badge svg { width:20px; height:20px; } .flx-launch-options .flx-pill { display:inline-flex; align-items:center; font-weight:600; font-size:13px; padding:6px 14px; border-radius:999px; color:#fff; white-space:nowrap; flex:none; } .flx-launch-options .flx-pill.flx-danger { background:var(--flx-danger,#E5484D); } .flx-launch-options .flx-pill.flx-warning { background:var(--flx-warning,#F2994A); } .flx-launch-options .flx-pill.flx-success { background:var(--flx-success,#27AE60); } .flx-launch-options .flx-pill.flx-neutral { background:#E8ECF2; color:#4A4F6A; } .flx-launch-options .flx-pill.flx-sm { font-size:11px; padding:3px 10px; } .flx-launch-options .flx-row { display:flex; align-items:center; gap:14px; height:56px; padding:0 16px; background:var(--flx-surface,#F6F8FB); border-radius:14px; font-size:var(--flx-t-item,15px); font-weight:500; } .flx-launch-options .flx-row.flx-sel { background:#E8F6FC; box-shadow:inset 3px 0 0 var(--flx-accent,#00ACE4); } .flx-launch-options .flx-ic { width:36px; height:36px; border-radius:50%; background:var(--flx-danger-soft,#FDECEC); color:var(--flx-danger,#E5484D); display:grid; place-items:center; flex:none; } .flx-launch-options .flx-ic svg { width:18px; height:18px; } .flx-launch-options .flx-ic.flx-accent { background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); } .flx-launch-options .flx-btn { display:flex; align-items:center; justify-content:center; height:48px; border-radius:999px; background:var(--flx-accent,#00ACE4); color:#fff; font-size:15.5px; font-weight:600; } .flx-launch-options .flx-btn.flx-off { background:#9ADBF3; } .flx-launch-options .flx-btn-o { display:inline-block; background:#fff; border:1px solid #D5DBE5; border-radius:10px; padding:7px 13px; font-size:12.5px; font-weight:500; color:var(--flx-text,#1B1B3C); white-space:nowrap; } .flx-launch-options .flx-chip { display:inline-flex; align-items:center; gap:6px; height:30px; padding:0 10px; border-radius:999px; background:#fff; border:1px solid var(--flx-hairline,#E3E7EF); font-size:12px; font-weight:500; white-space:nowrap; } .flx-launch-options .flx-chip i { width:8px; height:8px; border-radius:50%; display:block; } .flx-launch-options .flx-chip.flx-sel { border-color:var(--flx-accent,#00ACE4); background:#EAF7FD; } .flx-launch-options .flx-dots { display:flex; gap:6px; align-items:center; } .flx-launch-options .flx-dots i { width:9px; height:9px; border-radius:50%; background:#D9DEE7; display:block; } .flx-launch-options .flx-tip { background:var(--flx-text,#1B1B3C); color:#fff; font-size:12.5px; line-height:17px; padding:9px 14px; border-radius:10px; } .flx-launch-options .flx-num { position:absolute; right:-9px; top:-10px; width:20px; height:20px; border-radius:50%; background:var(--flx-danger,#E5484D); color:#fff; font-size:11px; font-weight:700; display:grid; place-items:center; z-index:2; box-shadow:0 0 0 2px #fff; } .flx-launch-options .flx-flag { position:relative; } .flx-launch-options .flx-flag::after { content:\"\"; position:absolute; inset:-3px -6px; border-radius:9px; background:rgba(229,72,77,.035); box-shadow:inset 0 0 0 2px var(--flx-danger,#E5484D); pointer-events:none; } .flx-launch-options .flx-spn { width:14px; height:14px; color:#9AA3B5; animation:flx-lx-cb-rot 1.4s linear infinite; } @keyframes flx-lx-cb-rot { to{ transform:rotate(360deg); } } .flx-launch-options .flx-shadow-soft { box-shadow:0 1px 4px rgba(27,27,60,.07); } .flx-launch-options .flx-floating { box-shadow:0 10px 24px -10px rgba(27,27,60,.28), 0 1px 3px rgba(27,27,60,.08); } .flx-launch-options .flx-dz { border:1.5px dashed #B3DDEF; border-radius:18px; background:#F2FAFD; padding:16px 12px; text-align:center; } .flx-launch-options .flx-frow { position:relative; display:flex; align-items:center; gap:12px; height:52px; padding:0 16px; background:#fff; border-radius:16px; box-shadow:0 1px 4px rgba(27,27,60,.07); font-size:15px; font-weight:500; } .flx-launch-options .flx-tb { display:flex; align-items:center; gap:12px; height:38px; padding:0 16px; } .flx-launch-options .flx-tb .flx-dots i { background:#3A3E57; } .flx-launch-options .flx-code { font-family:var(--flx-mono,'Flinks Roboto Mono','Roboto Mono',ui-monospace,Menlo,Consolas,monospace); font-size:12px; line-height:21px; padding:6px 12px 0 8px; color:var(--flx-code-text,#E6E9F5); } .flx-launch-options .flx-code .flx-ln { display:flex; } .flx-launch-options .flx-code .flx-no { width:28px; padding-right:12px; text-align:right; color:var(--flx-code-line,#5B6078); flex:none; user-select:none; } .flx-launch-options .flx-code .flx-tx { white-space:pre; } .flx-launch-options .flx-code .flx-k { color:var(--flx-code-key,#FFFFFF); } .flx-launch-options .flx-code .flx-s { color:var(--flx-code-string,#2DC08E); } .flx-launch-options .flx-code .flx-n { color:var(--flx-code-number,#6DD5F5); } .flx-launch-options .flx-code .flx-m { color:var(--flx-accent,#00ACE4); font-weight:500; } .flx-launch-options .flx-status { display:inline-flex; align-items:center; font-size:11px; font-weight:700; padding:3px 10px; border-radius:999px; color:#fff; } .flx-launch-options .flx-status.flx-s200 { background:var(--flx-success,#27AE60); } .flx-launch-options .flx-status.flx-s202 { background:var(--flx-warning,#F2994A); } .flx-launch-options .flx-nt *, .flx-launch-options .flx-rst, .flx-launch-options .flx-rst * { transition:none !important; } .flx-launch-options .flx-out { opacity:1 !important; transition-delay:0s !important; } .flx-launch-options .flx-pill.flx-sm { font-size:13px; padding:4px 10px; } .flx-launch-options .flx-s .flx-lbl, .flx-launch-options .flx-s .flx-sv .flx-t em, .flx-launch-options .flx-s .flx-st .flx-nm em, .flx-launch-options .flx-s .flx-ax, .flx-launch-options .flx-s .flx-tb2, .flx-launch-options .flx-s .flx-b .flx-lbl { font-size:13px; } .flx-launch-options .flx-tb2 { display:flex; align-items:center; gap:10px; height:38px; padding:0 16px; border-bottom:1px solid #EEF1F6; font-size:13px; font-weight:600; } .flx-launch-options .flx-tb2 .flx-dots i { background:#D9DEE7; } .flx-launch-options .flx-bd { padding:14px 16px 16px; } .flx-launch-options .flx-sv { display:flex; align-items:center; gap:12px; height:56px; padding:0 14px; background:var(--flx-surface,#F6F8FB); border-radius:14px; margin-top:8px; } .flx-launch-options .flx-sv .flx-ic { background:var(--flx-accent-soft,#E6F6FC); color:var(--flx-accent,#00ACE4); width:34px; height:34px; } .flx-launch-options .flx-sv .flx-ic svg { width:17px; height:17px; } .flx-launch-options .flx-sv .flx-t { flex:1; min-width:0; } .flx-launch-options .flx-sv .flx-t b { display:block; font-size:14.5px; font-weight:600; line-height:17px; } .flx-launch-options .flx-sv .flx-t em { display:block; font-style:normal; font-size:12px; color:var(--flx-muted,#6B7088); line-height:14px; } .flx-launch-options .flx-sv > svg.flx-i { width:15px; height:15px; color:#8C93A8; flex:none; } .flx-launch-options .flx-sv.flx-on { background:#E8F6FC; box-shadow:inset 0 0 0 1.5px var(--flx-accent,#00ACE4); } .flx-launch-options .flx-lbl { font-size:11.5px; font-weight:500; letter-spacing:.05em; text-transform:uppercase; color:var(--flx-muted,#6B7088); } .flx-launch-options .flx-big { font-size:30px; line-height:34px; font-weight:600; letter-spacing:-.025em; } .flx-launch-options .flx-pbtn { display:flex; align-items:center; justify-content:center; gap:8px; height:42px; border-radius:999px; background:var(--flx-accent,#00ACE4); color:#fff; font-size:14.5px; font-weight:600; } .flx-launch-options .flx-pbtn.flx-dk { background:var(--flx-text,#1B1B3C); } .flx-launch-options .flx-pbtn svg { width:16px; height:16px; stroke-width:2.4; } .flx-launch-options .flx-gbtn { display:flex; align-items:center; justify-content:center; height:42px; border-radius:999px; background:#fff; border:1px solid #D5DBE5; font-size:14.5px; font-weight:600; } .flx-launch-options .flx-pw { display:inline-flex; align-items:center; gap:7px; background:#fff; border-radius:999px; padding:7px 13px 7px 9px; font-size:12px; font-weight:600; } .flx-launch-options .flx-pw svg { width:15px; height:15px; color:var(--flx-accent,#00ACE4); flex:none; } .flx-launch-options .flx-pw i { width:18px; height:18px; border-radius:50%; background:var(--flx-accent,#00ACE4); display:block; position:relative; } .flx-launch-options .flx-pw i::after { content:\"\"; position:absolute; left:5px; top:4px; width:5px; height:10px; border-left:2.2px solid #fff; border-top:2.2px solid #fff; border-radius:2px 0 0 0; } .flx-launch-options .flx-tick { width:22px; height:22px; border-radius:50%; background:var(--flx-success,#27AE60); color:#fff; display:grid; place-items:center; flex:none; } .flx-launch-options .flx-tick svg { width:12px; height:12px; stroke-width:3.2; } .flx-launch-options .flx-tick.flx-hold { background:#fff; box-shadow:inset 0 0 0 2px var(--flx-accent,#00ACE4); } .flx-launch-options .flx-tick.flx-hold b { width:8px; height:8px; border-radius:50%; background:var(--flx-accent,#00ACE4); } .flx-launch-options .flx-st { display:flex; align-items:center; gap:12px; height:52px; padding:0 14px; background:var(--flx-surface,#F6F8FB); border-radius:14px; margin-top:8px; font-size:14.5px; font-weight:500; } .flx-launch-options .flx-st .flx-nm { flex:1; min-width:0; } .flx-launch-options .flx-st .flx-nm b { display:block; font-weight:600; line-height:16px; } .flx-launch-options .flx-st .flx-nm em { display:block; font-style:normal; font-size:11.5px; color:var(--flx-muted,#6B7088); line-height:14px; } .flx-launch-options .flx-av { width:30px; height:30px; border-radius:50%; display:grid; place-items:center; font-size:12px; font-weight:700; color:#fff; flex:none; } .flx-launch-options .flx-kv { display:flex; justify-content:space-between; align-items:center; height:36px; border-top:1px solid var(--flx-hairline,#E3E7EF); font-size:13px; } .flx-launch-options .flx-kv span { color:var(--flx-muted,#6B7088); } .flx-launch-options .flx-kv b { font-weight:600; } .flx-launch-options .flx-flk { display:inline-flex;align-items:center;gap:5px;font-weight:700;font-size:15.5px;letter-spacing:-.02em;color:var(--flx-text,#1B1B3C) } .flx-launch-options .flx-flk svg { width:16px;height:16px;color:var(--flx-accent,#00ACE4) } .flx-launch-options .flx-sheet .flx-in { padding:18px 18px 18px } .flx-launch-options .flx-sheet .flx-ttl { font-size:17px;font-weight:600;letter-spacing:-.015em;margin-top:12px } .flx-launch-options .flx-srch { display:flex;align-items:center;gap:8px;height:38px;border-radius:12px;background:var(--flx-surface,#F6F8FB);padding:0 12px;margin-top:11px;font-size:13px;color:var(--flx-muted,#6B7088) } .flx-launch-options .flx-srch svg { width:15px;height:15px } .flx-launch-options .flx-bk { display:flex;align-items:center;gap:11px;height:50px;padding:0 12px;border-radius:14px;background:#fff;box-shadow:inset 0 0 0 1px var(--flx-hairline,#E3E7EF);margin-top:8px;font-size:14.5px;font-weight:600 } .flx-launch-options .flx-bk em { display:block;font-style:normal;font-size:11.5px;color:var(--flx-muted,#6B7088);font-weight:500 } .flx-launch-options .flx-bk .flx-nm { flex:1 } .flx-launch-options .flx-bk .flx-av { width:28px;height:28px;font-size:11.5px } .flx-launch-options .flx-bk>svg { width:14px;height:14px;color:#8C93A8 } .flx-launch-options .flx-bk.flx-on { background:#E8F6FC;box-shadow:inset 0 0 0 1.5px var(--flx-accent,#00ACE4) } .flx-launch-options .flx-fld { margin-top:9px } .flx-launch-options .flx-fld span { display:block;font-size:11.5px;color:var(--flx-muted,#6B7088);margin-bottom:4px;font-weight:500 } .flx-launch-options .flx-fld div { height:38px;border-radius:11px;background:var(--flx-surface,#F6F8FB);display:flex;align-items:center;padding:0 12px;font-size:13px;font-weight:500 } .flx-launch-options .flx-pol { margin-top:10px;padding:12px 14px;border-radius:14px;background:var(--flx-surface,#F6F8FB) } .flx-launch-options .flx-pol .flx-kv { height:30px;font-size:13px } .flx-launch-options .flx-a { left:48px;top:44px;width:330px;z-index:1 } .flx-launch-options .flx-a .flx-tb2 .flx-url { flex:1;display:flex;align-items:center;gap:6px;height:24px;border-radius:999px;background:var(--flx-surface,#F6F8FB);padding:0 10px;font-size:12px;color:var(--flx-muted,#6B7088);font-weight:500 } .flx-launch-options .flx-a .flx-tb2 .flx-url svg { width:11px;height:11px } .flx-launch-options .flx-a .flx-brand { display:flex;align-items:center;gap:10px } .flx-launch-options .flx-a .flx-brand .flx-av { width:30px;height:30px;background:var(--flx-text,#1B1B3C) } .flx-launch-options .flx-a .flx-brand b { font-size:15.5px;font-weight:600 } .flx-launch-options .flx-a .flx-ttl { font-size:17px;font-weight:600;letter-spacing:-.015em;margin-top:14px } .flx-launch-options .flx-a .flx-steps { display:flex;gap:6px;margin-top:12px } .flx-launch-options .flx-a .flx-steps span { flex:1;height:5px;border-radius:3px;background:#DDE3EC } .flx-launch-options .flx-a .flx-steps span.flx-on { background:var(--flx-accent,#00ACE4) } .flx-launch-options .flx-a .flx-pbtn { margin-top:14px;height:40px } .flx-launch-options .flx-b { left:372px;top:152px;width:320px;z-index:2 } .flx-launch-options .flx-b .flx-in { padding:18px 18px 18px } .flx-launch-options .flx-b .flx-h { display:flex;align-items:center;justify-content:space-between;font-size:15.5px;font-weight:600 } .flx-launch-options .flx-b .flx-m { display:flex;align-items:center;gap:12px;height:54px;padding:0 14px;border-radius:14px;background:var(--flx-surface,#F6F8FB);margin-top:9px } .flx-launch-options .flx-b .flx-m .flx-nm { flex:1;font-size:14.5px;font-weight:600;line-height:17px } .flx-launch-options .flx-b .flx-m .flx-nm em { display:block;font-style:normal;font-size:12px;color:var(--flx-muted,#6B7088);font-weight:500 } .flx-launch-options .flx-b .flx-m .flx-av { width:30px;height:30px;font-size:11.5px } .flx-launch-options .flx-tb2 { padding:0 16px;font-size:12px;font-weight:500;color:var(--flx-muted,#6B7088) } .flx-launch-options .flx-in:has(>.flx-tb2) { padding:4px } .flx-launch-options .flx-bd { display:flex;flex-direction:column;padding:14px 16px 16px } .flx-launch-options .flx-bd>* { margin-top:0!important } .flx-launch-options .flx-pill { line-height:16px } .flx-launch-options .flx-pill.flx-sm { font-size:13px;padding:4px 10px } .flx-launch-options .flx-sv .flx-t b { line-height:18px;margin-bottom:1px } .flx-launch-options .flx-sv .flx-t em { line-height:15px } .flx-launch-options .flx-sv .flx-ic svg.flx-ix { width:24px;height:24px;fill:currentColor;stroke:none } .flx-launch-options .flx-bk .flx-nm { line-height:18px } .flx-launch-options .flx-bk .flx-nm em { margin-top:1px;line-height:14px } .flx-launch-options .flx-flk { display:block;line-height:0 } .flx-launch-options .flx-flk svg.flx-lg { width:51.33px;height:19.34px } .flx-launch-options svg.flx-sx { width:15px;height:15px;flex:none } .flx-launch-options .flx-a { left:55px;top:51px;width:330px } .flx-launch-options .flx-a .flx-bd { gap:13px } .flx-launch-options .flx-a .flx-tb2 .flx-url { font-size:12px;gap:6px } .flx-launch-options .flx-a .flx-brand b { font-size:15.5px;line-height:19px } .flx-launch-options .flx-a .flx-ttl { margin:0;font-size:17px;line-height:21px;letter-spacing:-.3px } .flx-launch-options .flx-a .flx-steps { margin:0 } .flx-launch-options .flx-a .flx-bk { margin:0 } .flx-launch-options .flx-a .flx-pbtn { height:40px } .flx-launch-options .flx-b { left:337px;top:184px;width:320px } .flx-launch-options .flx-b .flx-in { padding:22px;display:flex;flex-direction:column;gap:9px } .flx-launch-options .flx-b .flx-m { margin:0;height:54px } .flx-launch-options .flx-sv, .flx-launch-options .flx-a .flx-sv .flx-ck { transition:background .4s,box-shadow .4s } .flx-launch-options .flx-pbtn { transition:transform .16s ease } .flx-launch-options .flx-press { transform:scale(.95) } .flx-launch-options .flx-an { opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.8,.25,1);will-change:opacity,transform;backface-visibility:hidden } .flx-launch-options .flx-an-r { transform:translateX(56px) } .flx-launch-options .flx-an-l { transform:translateX(-48px) } .flx-launch-options .flx-an-dn { transform:translateY(-26px) } .flx-launch-options .flx-an-pop { transform:scale(.55) } .flx-launch-options .flx-an-grow { opacity:1;transform:scaleY(0);transform-origin:50% 100% } .flx-launch-options .flx-an.flx-an-pop { transition:opacity .35s ease,transform .45s cubic-bezier(.3,1.5,.5,1) } .flx-launch-options .flx-an.flx-v { opacity:1;transform:none } .flx-launch-options .flx-big, .flx-launch-options .flx-amt .flx-big, .flx-launch-options .flx-sum b { font-variant-numeric:tabular-nums } .flx-launch-options .flx-tick { transition:background .35s,box-shadow .35s,color .35s } .flx-launch-options .flx-tick svg { transition:opacity .3s,transform .4s cubic-bezier(.3,1.6,.5,1) } .flx-launch-options .flx-tick.flx-pend { background:#fff;box-shadow:inset 0 0 0 2px #C5CCDA;color:transparent } .flx-launch-options .flx-tick.flx-pend svg { opacity:0;transform:scale(.3) } @keyframes flx-lx-pulse {50%{box-shadow:inset 0 0 0 2px var(--accent),0 0 0 6px rgba(0,172,228,.2)}} .flx-launch-options .flx-tick.flx-hold.flx-pulse { animation:flx-lx-pulse 1.4s ease-in-out infinite } .flx-launch-options .flx-prog i { transition:width 1s cubic-bezier(.4,0,.2,1) } .flx-launch-options .flx-hubsvg path { opacity:0;transition:opacity .6s ease } .flx-launch-options .flx-hubsvg.flx-on path { opacity:1 } .flx-launch-options .flx-abs.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-launch-options .flx-an.flx-an-slow { transition:opacity .9s ease,transform 1.3s cubic-bezier(.2,.8,.25,1) } .flx-launch-options .flx-an:not(.flx-v) { transition-timing-function:ease-in,cubic-bezier(.8,.2,1,.25) } .flx-launch-options .flx-an.flx-an-pop:not(.flx-v) { transition-timing-function:ease-in,ease-in } .flx-launch-options .flx-pbtn.flx-off { background:#C9D2E0!important;color:#fff;transition:background .4s } .flx-launch-options .flx-nt *, .flx-launch-options .flx-nt *::after { transition:none!important;animation:none!important } .flx-launch-options .flx-abs.flx-a .flx-rows, .flx-launch-options .flx-abs.flx-a .flx-pbtn.flx-xp { max-height:300px;overflow:hidden;transition:max-height .9s cubic-bezier(.4,0,.2,1),margin .9s cubic-bezier(.4,0,.2,1),opacity .5s ease,transform .6s cubic-bezier(.2,.8,.25,1) } .flx-launch-options .flx-abs.flx-a.flx-col .flx-rows, .flx-launch-options .flx-abs.flx-a.flx-col .flx-pbtn.flx-xp { max-height:0!important;margin-top:0!important;opacity:0 } .flx-launch-options [data-flx=\"cur\"] { position:absolute;left:0;top:0;width:22px;height:26px;z-index:60;opacity:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(27,27,60,.3)) } .flx-launch-options [data-flx=\"cur\"] svg { display:block;transition:transform .15s } .flx-launch-options [data-flx=\"cur\"].flx-clk svg { transform:scale(.8) } .flx-launch-options [data-flx=\"cur\"]::after { content:\"\";position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;border:2px solid rgba(0,172,228,.75);opacity:0 } .flx-launch-options [data-flx=\"cur\"].flx-clk::after { animation:flx-lx-rip .5s ease-out } @keyframes flx-lx-rip {0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}} .flx-launch-options .flx-dot { position:absolute;left:0;top:0;width:9px;height:9px;margin:0;border-radius:50%;background:var(--flx-accent,#00ACE4);box-shadow:0 0 0 5px rgba(0,172,228,.18);offset-rotate:0deg;offset-anchor:50% 50%;opacity:0;pointer-events:none;z-index:1 } .flx-launch-options .flx-dot.flx-go { animation:flx-lx-travel 1.7s ease-in-out infinite } @keyframes flx-lx-travel {0%{offset-distance:0%;opacity:0}12%{opacity:1}88%{opacity:1}100%{offset-distance:100%;opacity:0}}";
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
      this._flx=window.FlinksAnimations['launch-options'].mount(r);
    }
    disconnectedCallback(){ if(this._flx){ this._flx.destroy(); this._flx=null; } }
    play(){ this._flx&&this._flx.play(); }
    pause(){ this._flx&&this._flx.pause(); }
  }
  customElements.define(TAG,FlinksEl);
})();
