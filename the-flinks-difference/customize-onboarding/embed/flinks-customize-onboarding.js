/*! Flinks customize-onboarding – single-file embed (Shadow DOM web component <flinks-customize-onboarding>) */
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

/* ===== Flinks · Customize onboarding (The Flinks difference, card 02) — animation logic. Sequence/timings 1:1 with original-flinksdiff/a2.html ===== */
(function () {
  function build(c, h) {
    var f = FlinksFD(c, h), pn, pk, bks, PN0;
    function unsel() { h.$('.bk,.hd').forEach(function (e) { e.classList.remove('flx-sel'); }); }
    return {
      len: 12600,
      init: function () {
        h.cur(); h.curHide(); f.nofx(); f.nofs();
        pn = h.$('.panel')[0]; if (PN0 === undefined) PN0 = pn.style.transform;
        pn.style.transform = 'translate(133px,0px) scale(1.1631)'; unsel();
        pk = h.pre('.pick', 'an an-slow')[0]; bks = h.pre('.bk1,.bk2,.bk3,.bk4', 'an an-slow');
      },
      steps: [[600, function () { h.curTo(h.$('.bk .pl')[0], 1000, [120, 100]); }],
        [1700, function () { h.click(h.$('.bk')[0]); h.$('.bk')[0].classList.add('flx-sel'); }],
        [2500, function () { h.curTo(h.$('.hd .pl')[0], 800); }],
        [3400, function () { h.click(h.$('.hd')[0]); h.$('.hd')[0].classList.add('flx-sel'); }],
        [4000, function () { h.curHide(); }],
        [4600, function () { pn.style.transform = 'translate(0px,0px) scale(1)'; h.V(pk); }],
        [5300, function () { h.V(bks, 260); }],
        [9700, function () { f.fsH(bks); }], [9900, function () { f.fsH(pk); }],
        [10600, function () { pn.style.transform = 'translate(133px,0px) scale(1.1631)'; unsel(); }]],
      out: function () { pn.style.transform = 'translate(133px,0px) scale(1.1631)'; f.fsH(bks); f.fsH(pk); unsel(); },
      fin: function () { f.reset(); unsel(); if (pn && PN0 !== undefined) pn.style.transform = PN0; }
    };
  }
  function setup(c) { c.h = FlinksHH(c); c.cfg = build(c, c.h); }
  function reset(c) { c.h.begin(); c.cfg.init(); }
  function final(c) { c.h.finish(); c.cfg.fin(); }
  function run(c) { c.h.run(c.cfg, reset); }
  window.FlinksAnimations.register('customize-onboarding', 'flx-customize-onboarding', { setup: setup, reset: reset, final: final, run: run });
})();


(function(){
  var TAG='flinks-customize-onboarding', ROOT='flx-customize-onboarding';
  var MARKUP="<div class=\"flx-customize-onboarding\" role=\"img\" aria-label=\"Animation: a bank and a help option are selected in a panel, then the customized onboarding screen with bank choices is shown.\"> <div class=\"flx-scaler\" aria-hidden=\"true\"> <div class=\"flx-stage\" data-flx=\"stage\"><div class=\"flx-canvas\" data-flx=\"canvas\" style=\"width:720px;height:500px\"><div class=\"flx-abs\" style=\"left:0.0px;top:0.0px;width:720.0px;height:500.0px;border-radius:24.0px;box-sizing:border-box;background:#eafaff;overflow:hidden;\"></div><div class=\"flx-abs flx-gr flx-panel flx-mv\" style=\"transform-origin:227.25px 250.2px\"><div class=\"flx-abs\" style=\"left:54.6px;top:83.0px;width:345.3px;height:334.3px;border-radius:24.1px;box-sizing:border-box;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);box-shadow:0 26px 54px -18px rgba(0,172,228,.38),0 4px 14px rgba(27,27,60,.06)\"></div><div class=\"flx-abs\" style=\"left:58.2px;top:86.7px;width:338.1px;height:327.0px;border-radius:20.1px;box-sizing:border-box;background:#ffffff;overflow:hidden;\"></div><div class=\"flx-abs\" style=\"left:79.8px;top:109.1px;width:29.9px;height:29.9px;border-radius:999.0px;box-sizing:border-box;background:#e6f6fc;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:86.9px;top:116.2px;width:15.7px;height:15.7px;color:#00ace4;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6\"/></svg><div class=\"flx-abs\" style=\"left:117.5px;top:114.5px;white-space:nowrap;font-size:17.4px;line-height:19.1px;font-weight:500;color:#1b1b3c;letter-spacing:-0.27px\">Flinks Connect Widget</div><div class=\"flx-abs\" style=\"left:79.8px;top:155.3px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">Customization Options</div><div class=\"flx-abs\" style=\"left:79.8px;top:174.3px;width:269.4px;white-space:normal;font-size:11.4px;line-height:13.3px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">Select your coverage and data type. You can also customize aspects of the header layout.</div><div class=\"flx-abs\" style=\"left:79.8px;top:217.3px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">Coverage</div><div class=\"flx-abs\" style=\"left:79.8px;top:238.8px;width:86.5px;height:26.6px;border-radius:999.0px;box-sizing:border-box;background:#f6f8fb;border:0.9px solid #e3e7ef;\"></div><div class=\"flx-abs\" style=\"left:92.0px;top:246.6px;width:11.3px;height:11.3px;border-radius:999.0px;box-sizing:border-box;background:#ffffff;border:0.9px solid #b8c0cf;\"></div><div class=\"flx-abs\" style=\"left:110.0px;top:245.7px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:500;color:#98a0b3;letter-spacing:0.0px\">Canada</div><div class=\"flx-abs\" style=\"left:171.1px;top:238.8px;width:112.5px;height:26.6px;border-radius:999.0px;box-sizing:border-box;background:#f6f8fb;border:0.9px solid #e3e7ef;\"></div><div class=\"flx-abs\" style=\"left:183.4px;top:246.6px;width:11.3px;height:11.3px;border-radius:999.0px;box-sizing:border-box;background:#ffffff;border:0.9px solid #b8c0cf;\"></div><div class=\"flx-abs\" style=\"left:201.4px;top:245.7px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:500;color:#98a0b3;letter-spacing:0.0px\">Investments</div><div class=\"flx-abs\" style=\"left:79.8px;top:281.8px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">Institution Type</div><div class=\"flx-abs flx-gr flx-sp flx-bk\" style=\"transform-origin:124.05px 316.6px\"><div class=\"flx-abs flx-pl\" style=\"left:79.8px;top:303.3px;width:88.5px;height:26.6px;border-radius:999.0px;box-sizing:border-box;background:#fff;border:0.9px solid #d5dbe5;\"></div><div class=\"flx-abs flx-rb\" style=\"left:92.0px;top:311.1px;width:11.3px;height:11.3px;border-radius:999.0px;box-sizing:border-box;background:#ffffff;border:0.9px solid #b8c0cf;\"><i style=\"position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#00ace4\"></i></div><div class=\"flx-abs\" style=\"left:110.0px;top:310.1px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Banking</div></div><div class=\"flx-abs\" style=\"left:173.1px;top:303.3px;width:112.5px;height:26.6px;border-radius:999.0px;box-sizing:border-box;background:#ffffff;border:0.9px solid #d5dbe5;\"></div><div class=\"flx-abs\" style=\"left:185.4px;top:311.1px;width:11.3px;height:11.3px;border-radius:999.0px;box-sizing:border-box;background:#ffffff;border:0.9px solid #b8c0cf;\"></div><div class=\"flx-abs\" style=\"left:203.4px;top:310.1px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Investments</div><div class=\"flx-abs\" style=\"left:79.8px;top:346.3px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">Layout</div><div class=\"flx-abs flx-gr flx-sp flx-hd\" style=\"transform-origin:153.55px 381px\"><div class=\"flx-abs flx-pl\" style=\"left:79.8px;top:367.7px;width:147.5px;height:26.6px;border-radius:999.0px;box-sizing:border-box;background:#fff;border:0.9px solid #d5dbe5;\"></div><div class=\"flx-abs flx-cb\" style=\"left:92.0px;top:375.6px;width:11.3px;height:11.3px;border-radius:999.0px;box-sizing:border-box;background:#fff;border:0.9px solid #b8c0cf;border-radius:3.5px;\"><svg viewBox=\"0 0 12 12\" style=\"position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px 0 0 -4px;fill:none;stroke:#fff;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M2.4 6.3l2.5 2.4 4.7-5.1\"/></svg></div><div class=\"flx-abs\" style=\"left:110.0px;top:374.7px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Header icon + text</div></div><div class=\"flx-abs\" style=\"left:232.1px;top:367.7px;width:111.5px;height:26.6px;border-radius:999.0px;box-sizing:border-box;background:#ffffff;border:0.9px solid #d5dbe5;\"></div><div class=\"flx-abs\" style=\"left:244.4px;top:375.6px;width:11.3px;height:11.3px;border-radius:999.0px;box-sizing:border-box;background:#ffffff;border:0.9px solid #b8c0cf;\"></div><div class=\"flx-abs\" style=\"left:262.4px;top:374.7px;white-space:nowrap;font-size:11.9px;line-height:13.2px;font-weight:500;color:#1b1b3c;letter-spacing:0.0px\">Header icon</div></div><div class=\"flx-abs flx-gr flx-pick\"><div class=\"flx-abs\" style=\"left:331.5px;top:56.1px;width:332.5px;height:387.0px;border-radius:24.2px;box-sizing:border-box;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);box-shadow:0 26px 54px -18px rgba(0,172,228,.38),0 4px 14px rgba(27,27,60,.06)\"></div><div class=\"flx-abs\" style=\"left:335.2px;top:59.8px;width:325.2px;height:379.7px;border-radius:20.2px;box-sizing:border-box;background:#ffffff;overflow:hidden;\"></div><div class=\"flx-abs\" style=\"left:355.5px;top:81.9px;white-space:nowrap;font-size:18.3px;line-height:23.4px;font-weight:500;color:#1b1b3c;letter-spacing:-0.36px\">Select your financial institution</div><div class=\"flx-abs\" style=\"left:355.5px;top:118.4px;width:284.6px;height:37.3px;border-radius:14.5px;box-sizing:border-box;background:#ffffff;border:1.2px solid #d5dbe5;\"></div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:369.2px;top:129.4px;width:15.3px;height:15.3px;color:#8a91a6;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round\"><circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"M20 20l-3.5-3.5\"/></svg><div class=\"flx-abs\" style=\"left:392.1px;top:129.0px;white-space:nowrap;font-size:13.7px;line-height:16.0px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">Search 100+ financial institutions</div><svg class=\"flx-abs\" viewBox=\"0 0 24 24\" style=\"left:351.9px;top:164.8px;width:21.8px;height:21.8px;color:#00ACE4;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round\"><rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"2\"/><path d=\"M8 11V8a4 4 0 018 0v3\"/></svg><div class=\"flx-abs\" style=\"left:377.2px;top:168.4px;width:240.5px;white-space:normal;font-size:9.7px;line-height:12.0px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">Flinks is trusted by 1M+ monthly users to securely connect their account.</div><div class=\"flx-abs flx-gr flx-bk1\"><div class=\"flx-abs\" style=\"left:355.5px;top:205.2px;width:283.7px;height:48.8px;border-radius:16.9px;box-sizing:border-box;background:#f6f8fb;\"></div><div class=\"flx-abs\" style=\"left:365.5px;top:214.1px;width:30.6px;height:30.6px\"><svg viewBox=\"0 0 31 31\"><rect width=\"30.6\" height=\"30.6\" rx=\"15.3\" fill=\"#fff\"/><rect x=\".77\" y=\".77\" width=\"29.1\" height=\"29.1\" rx=\"14.5\" fill=\"none\" stroke=\"#F0F1F3\" stroke-width=\"1.53\"/><path d=\"M10.4 12.16l3.79-1.71 2.98 6.62c.47 1.05 0 2.28-1.04 2.75-1.05.47-2.28 0-2.75-1.04z\" fill=\"#008C57\"/><path d=\"M20.39 12.16l-3.79-1.71-2.98 6.62c-.47 1.05 0 2.28 1.04 2.75 1.05.47 2.28 0 2.75-1.04z\" fill=\"#1CD991\"/><path d=\"M5.44 20.08l4.24-9.63h4.49l-4.49 9.63z\" fill=\"#008C57\"/><path d=\"M25.35 20.08l-4.24-9.63h-4.49l4.49 9.63z\" fill=\"#1CD991\"/></svg></div><div class=\"flx-abs\" style=\"left:406.5px;top:214.0px;white-space:nowrap;font-size:13.3px;line-height:17.9px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">Mega Bank</div><div class=\"flx-abs\" style=\"left:406.5px;top:230.3px;white-space:nowrap;font-size:9.7px;line-height:14.1px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">megabank.com</div><svg class=\"flx-abs\" viewBox=\"0 0 4 8\" style=\"left:616.9px;top:225.5px;width:3.9px;height:7.9px;fill:none;stroke:#8a91a6;stroke-width:1.25;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M.7 .7L3.3 4 .7 7.3\"/></svg></div><div class=\"flx-abs flx-gr flx-bk2\"><div class=\"flx-abs\" style=\"left:355.5px;top:259.7px;width:283.7px;height:48.8px;border-radius:16.9px;box-sizing:border-box;background:#f6f8fb;\"></div><div class=\"flx-abs\" style=\"left:365.5px;top:268.6px;width:30.6px;height:30.6px\"><svg viewBox=\"0 0 31 31\"><circle cx=\"15.3\" cy=\"15.3\" r=\"15.3\" fill=\"#F00000\"/><path d=\"M20.89 16.05c.85 1.87.85 3.62 0 5.26-.85 1.63-2.27 2.61-4.26 2.93H7.31l2.93-3.29h5.57c1.1 0 2.16-.44 3.2-1.31 1.04-.88 1.66-2.07 1.88-3.59zM15.31 10.77a4.54 4.54 0 110 9.08 4.54 4.54 0 010-9.08zM23.38 6.38l-2.93 3.29h-5.57c-1.1 0-2.17.44-3.2 1.31-1.04.88-1.66 2.07-1.88 3.59-.85-1.87-.85-3.62 0-5.26.85-1.63 2.27-2.61 4.26-2.93z\" fill=\"#fff\" fill-rule=\"evenodd\"/></svg></div><div class=\"flx-abs\" style=\"left:406.5px;top:268.4px;white-space:nowrap;font-size:13.3px;line-height:17.9px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">Scotiabank</div><div class=\"flx-abs\" style=\"left:406.5px;top:284.8px;white-space:nowrap;font-size:9.7px;line-height:14.1px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">scotiaonline.scotiabank.com</div><svg class=\"flx-abs\" viewBox=\"0 0 4 8\" style=\"left:616.9px;top:280.0px;width:3.9px;height:7.9px;fill:none;stroke:#8a91a6;stroke-width:1.25;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M.7 .7L3.3 4 .7 7.3\"/></svg></div><div class=\"flx-abs flx-gr flx-bk3\"><div class=\"flx-abs\" style=\"left:355.5px;top:314.2px;width:283.7px;height:48.8px;border-radius:16.9px;box-sizing:border-box;background:#f6f8fb;\"></div><div class=\"flx-abs\" style=\"left:365.5px;top:323.1px;width:30.6px;height:30.6px\"><svg viewBox=\"0 0 31 31\"><circle cx=\"15.3\" cy=\"15.3\" r=\"15.3\" fill=\"#364C8E\"/><path d=\"M9.4 21.2l3.1-8.1c.8-2 2.4-3.6 5-3.6 2.4 0 4.2 1.1 4.2 3.3 0 1.8-1.3 3.4-2.6 4.6-1 .9-2.2 1.8-3.8 2.5z\" fill=\"#FBD034\"/><text x=\"15.3\" y=\"25\" text-anchor=\"middle\" font-family=\"Inter,sans-serif\" font-size=\"6\" font-weight=\"700\" fill=\"#fff\">RBC</text></svg></div><div class=\"flx-abs\" style=\"left:408.2px;top:322.9px;white-space:nowrap;font-size:13.3px;line-height:17.9px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">RBC</div><div class=\"flx-abs\" style=\"left:408.2px;top:339.3px;white-space:nowrap;font-size:9.7px;line-height:14.1px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">rbcroyalbank.com</div><svg class=\"flx-abs\" viewBox=\"0 0 4 8\" style=\"left:616.9px;top:334.5px;width:3.9px;height:7.9px;fill:none;stroke:#8a91a6;stroke-width:1.25;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M.7 .7L3.3 4 .7 7.3\"/></svg></div><div class=\"flx-abs flx-gr flx-bk4\"><div class=\"flx-abs\" style=\"left:355.5px;top:368.7px;width:283.7px;height:48.8px;border-radius:16.9px;box-sizing:border-box;background:#f6f8fb;\"></div><div class=\"flx-abs\" style=\"left:365.5px;top:377.6px;width:30.6px;height:30.6px\"><svg viewBox=\"0 0 31 31\"><circle cx=\"15.3\" cy=\"15.3\" r=\"15.3\" fill=\"#35B233\"/><path d=\"M19.55 10.53c3.18 0 4.69 1.32 4.69 4.65 0 4.38-2.26 4.92-5.3 4.92h-5.3v-7.7h2.66v6.34h2.56c1.77 0 2.51-.99 2.51-3.53 0-2.56-.85-3.3-2.64-3.3h-5.87v8.2h-2.64v-8.2H6.38v-1.37z\" fill=\"#fff\" fill-rule=\"evenodd\"/></svg></div><div class=\"flx-abs\" style=\"left:408.2px;top:377.4px;white-space:nowrap;font-size:13.3px;line-height:17.9px;font-weight:600;color:#1b1b3c;letter-spacing:0.0px\">TD</div><div class=\"flx-abs\" style=\"left:408.2px;top:393.8px;white-space:nowrap;font-size:9.7px;line-height:14.1px;font-weight:400;color:#6b7088;letter-spacing:0.0px\">td.ca</div><svg class=\"flx-abs\" viewBox=\"0 0 4 8\" style=\"left:616.9px;top:389.0px;width:3.9px;height:7.9px;fill:none;stroke:#8a91a6;stroke-width:1.25;stroke-linecap:round;stroke-linejoin:round\"><path d=\"M.7 .7L3.3 4 .7 7.3\"/></svg></div></div> </div> </div>";
  var CSS=":host{all:initial;display:block;contain:layout paint style;} .flx-customize-onboarding { all: initial; --flx-s: 1; --flx-tx: 0px; --flx-ty: 0px; display: block; position: relative; box-sizing: border-box; width: var(--flx-width, 100%); max-width: var(--flx-max-width, 720px); height: var(--flx-height, auto); aspect-ratio: 720 / 500; overflow: hidden; contain: layout paint style; color: var(--flx-text, #1B1B3C); font-family: var(--flx-font-family, 'Flinks Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif); line-height: normal; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-size-adjust: 100%; -webkit-text-size-adjust: 100%; } .flx-customize-onboarding:not([data-flx-ready]) { visibility: hidden; } .flx-customize-onboarding *, .flx-customize-onboarding *::before, .flx-customize-onboarding *::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid transparent; outline: 0; background: none; box-shadow: none; font: inherit; color: inherit; letter-spacing: inherit; word-spacing: normal; text-transform: none; text-shadow: none; text-decoration: none; transition: none; animation: none; } .flx-customize-onboarding div, .flx-customize-onboarding p { display: block; } .flx-customize-onboarding span, .flx-customize-onboarding strong, .flx-customize-onboarding em, .flx-customize-onboarding b { display: inline; } .flx-customize-onboarding b, .flx-customize-onboarding strong { font-weight: 700; } .flx-customize-onboarding em { font-style: italic; } .flx-customize-onboarding svg { display: block; max-width: none; max-height: none; } .flx-customize-onboarding .flx-scaler { position: absolute; left: 0; top: 0; width: 720px; height: 500px; transform-origin: 0 0; transform: translate(var(--flx-tx), var(--flx-ty)) scale(var(--flx-s)); } .flx-customize-onboarding .flx-stage { position: relative; width: 720px; height: 500px; border-radius: 24px; overflow: hidden; color: var(--flx-text, #1B1B3C); background: var(--flx-bg, #EAFAFF); } .flx-customize-onboarding.is-static *, .flx-customize-onboarding.is-static *::before { transition: none !important; animation: none !important; } .flx-customize-onboarding [data-flx=\"canvas\"] { position:absolute;left:0;top:0;transform-origin:0 0;background:#EAFAFF;border-radius:24px;overflow:hidden } .flx-customize-onboarding .flx-abs { position:absolute } .flx-customize-onboarding .flx-gb { padding:4px;background:linear-gradient(160deg,#8FD6F2 0%,#DDF3FB 50%,#A9DFF5 100%);border-radius:24px;box-shadow:0 22px 44px -16px rgba(0,172,228,.5) } .flx-customize-onboarding .flx-in { background:#fff;border-radius:20px;overflow:hidden;position:relative } .flx-customize-onboarding svg.flx-i { width:1em;height:1em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round } .flx-customize-onboarding .flx-abs { position:absolute } .flx-customize-onboarding .flx-gr { position:absolute;left:0;top:0;width:720px;height:500px;pointer-events:none } .flx-customize-onboarding .flx-gr>* { pointer-events:none } .flx-customize-onboarding .flx-spn { animation:flx-co-spin 1.1s linear infinite } @keyframes flx-co-spin {to{transform:rotate(360deg)}} .flx-customize-onboarding .flx-pl, .flx-customize-onboarding .flx-rb, .flx-customize-onboarding .flx-cb { transition:background .35s,border-color .35s } .flx-customize-onboarding .flx-rb i, .flx-customize-onboarding .flx-cb i { transition:transform .35s cubic-bezier(.3,1.5,.5,1),opacity .3s } .flx-customize-onboarding .flx-sp.flx-sel .flx-pl { background:#EAF7FD!important;border-color:#00ACE4!important } .flx-customize-onboarding .flx-rb i { transform:scale(0) } .flx-customize-onboarding .flx-sp.flx-sel .flx-rb { border-color:#00ACE4!important } .flx-customize-onboarding .flx-sp.flx-sel .flx-rb i { transform:scale(1) } .flx-customize-onboarding .flx-cb svg { opacity:0;transform:scale(.4);transition:transform .35s cubic-bezier(.3,1.5,.5,1),opacity .25s } .flx-customize-onboarding .flx-sp.flx-sel .flx-cb { background:#00ACE4!important;border-color:#00ACE4!important } .flx-customize-onboarding .flx-sp.flx-sel .flx-cb svg { opacity:1;transform:none } .flx-customize-onboarding .flx-an.flx-fx, .flx-customize-onboarding .flx-an.flx-fx:not(.flx-v) { transition-duration:.28s,.28s!important;transition-timing-function:ease!important } .flx-customize-onboarding .flx-sk { background:linear-gradient(90deg,#edf0f5 25%,#f8f9fc 50%,#edf0f5 75%);background-size:200% 100%;animation:flx-co-sh 1.3s linear infinite;border-radius:6px } @keyframes flx-co-sh {to{background-position:-200% 0}} .flx-customize-onboarding .flx-ph, .flx-customize-onboarding .flx-ty, .flx-customize-onboarding .flx-f5 { transition:opacity .25s } .flx-customize-onboarding .flx-dt { position:absolute;left:0;top:0;width:5.6px;height:5.6px;margin:0;border-radius:50%;background:#00ACE4;opacity:0;offset-rotate:0deg;z-index:0!important;pointer-events:none } .flx-customize-onboarding .flx-an.flx-an-f { transform:none } .flx-customize-onboarding .flx-cb1 { transition:top 1.3s cubic-bezier(.45,0,.2,1),height 1.3s cubic-bezier(.45,0,.2,1),left 1.3s cubic-bezier(.45,0,.2,1),width 1.3s cubic-bezier(.45,0,.2,1) } .flx-customize-onboarding .flx-an.flx-ff, .flx-customize-onboarding .flx-an.flx-ff:not(.flx-v) { transition-duration:.18s,.18s!important;transition-timing-function:ease-out!important } .flx-customize-onboarding .flx-an.flx-fs, .flx-customize-onboarding .flx-an.flx-fs:not(.flx-v) { transition-duration:.65s,.65s!important;transition-timing-function:ease-in-out!important } .flx-customize-onboarding .flx-launch { transition:transform .4s cubic-bezier(.3,.7,.3,1) } .flx-customize-onboarding .flx-launch.flx-press { transform:scale(.975) } .flx-customize-onboarding .flx-stp { background:#f1f3f8!important;transition:background .6s ease } .flx-customize-onboarding .flx-status.flx-on .flx-stp { background:#e7f6ee!important } .flx-customize-onboarding .flx-stt.flx-n { transition:opacity .2s ease } .flx-customize-onboarding .flx-stt.flx-g { transition:opacity .4s ease .2s;opacity:0 } .flx-customize-onboarding .flx-status.flx-on .flx-stt.flx-g { opacity:1 } .flx-customize-onboarding .flx-status.flx-on .flx-stt.flx-n { opacity:0 } .flx-customize-onboarding .flx-abs.flx-gr.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-customize-onboarding .flx-sv, .flx-customize-onboarding .flx-a .flx-sv .flx-ck { transition:background .4s,box-shadow .4s } .flx-customize-onboarding .flx-pbtn { transition:transform .16s ease } .flx-customize-onboarding .flx-press { transform:scale(.95) } .flx-customize-onboarding .flx-an { opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.8,.25,1);will-change:opacity,transform;backface-visibility:hidden } .flx-customize-onboarding .flx-an-r { transform:translateX(56px) } .flx-customize-onboarding .flx-an-l { transform:translateX(-48px) } .flx-customize-onboarding .flx-an-dn { transform:translateY(-26px) } .flx-customize-onboarding .flx-an-pop { transform:scale(.55) } .flx-customize-onboarding .flx-an-grow { opacity:1;transform:scaleY(0);transform-origin:50% 100% } .flx-customize-onboarding .flx-an.flx-an-pop { transition:opacity .35s ease,transform .45s cubic-bezier(.3,1.5,.5,1) } .flx-customize-onboarding .flx-an.flx-v { opacity:1;transform:none } .flx-customize-onboarding .flx-big, .flx-customize-onboarding .flx-amt .flx-big, .flx-customize-onboarding .flx-sum b { font-variant-numeric:tabular-nums } .flx-customize-onboarding .flx-tick { transition:background .35s,box-shadow .35s,color .35s } .flx-customize-onboarding .flx-tick svg { transition:opacity .3s,transform .4s cubic-bezier(.3,1.6,.5,1) } .flx-customize-onboarding .flx-tick.flx-pend { background:#fff;box-shadow:inset 0 0 0 2px #C5CCDA;color:transparent } .flx-customize-onboarding .flx-tick.flx-pend svg { opacity:0;transform:scale(.3) } @keyframes flx-co-pulse {50%{box-shadow:inset 0 0 0 2px var(--accent),0 0 0 6px rgba(0,172,228,.2)}} .flx-customize-onboarding .flx-tick.flx-hold.flx-pulse { animation:flx-co-pulse 1.4s ease-in-out infinite } .flx-customize-onboarding .flx-prog i { transition:width 1s cubic-bezier(.4,0,.2,1) } .flx-customize-onboarding .flx-hubsvg path { opacity:0;transition:opacity .6s ease } .flx-customize-onboarding .flx-hubsvg.flx-on path { opacity:1 } .flx-customize-onboarding .flx-abs.flx-mv { transition:transform 1.3s cubic-bezier(.45,0,.2,1) } .flx-customize-onboarding .flx-an.flx-an-slow { transition:opacity .9s ease,transform 1.3s cubic-bezier(.2,.8,.25,1) } .flx-customize-onboarding .flx-an:not(.flx-v) { transition-timing-function:ease-in,cubic-bezier(.8,.2,1,.25) } .flx-customize-onboarding .flx-an.flx-an-pop:not(.flx-v) { transition-timing-function:ease-in,ease-in } .flx-customize-onboarding .flx-pbtn.flx-off { background:#C9D2E0!important;color:#fff;transition:background .4s } .flx-customize-onboarding .flx-nt *, .flx-customize-onboarding .flx-nt *::after { transition:none!important;animation:none!important } .flx-customize-onboarding .flx-abs.flx-a .flx-rows, .flx-customize-onboarding .flx-abs.flx-a .flx-pbtn.flx-xp { max-height:300px;overflow:hidden;transition:max-height .9s cubic-bezier(.4,0,.2,1),margin .9s cubic-bezier(.4,0,.2,1),opacity .5s ease,transform .6s cubic-bezier(.2,.8,.25,1) } .flx-customize-onboarding .flx-abs.flx-a.flx-col .flx-rows, .flx-customize-onboarding .flx-abs.flx-a.flx-col .flx-pbtn.flx-xp { max-height:0!important;margin-top:0!important;opacity:0 } .flx-customize-onboarding [data-flx=\"cur\"] { position:absolute;left:0;top:0;width:22px;height:26px;z-index:60;opacity:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(27,27,60,.3)) } .flx-customize-onboarding [data-flx=\"cur\"] svg { display:block;transition:transform .15s } .flx-customize-onboarding [data-flx=\"cur\"].flx-clk svg { transform:scale(.8) } .flx-customize-onboarding [data-flx=\"cur\"]::after { content:\"\";position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;border:2px solid rgba(0,172,228,.75);opacity:0 } .flx-customize-onboarding [data-flx=\"cur\"].flx-clk::after { animation:flx-co-rip .5s ease-out } @keyframes flx-co-rip {0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.4)}} .flx-customize-onboarding .flx-dot { position:absolute;left:0;top:0;width:9px;height:9px;margin:0;border-radius:50%;background:var(--flx-accent);box-shadow:0 0 0 5px rgba(0,172,228,.18);offset-rotate:0deg;offset-anchor:50% 50%;opacity:0;pointer-events:none;z-index:1 } .flx-customize-onboarding .flx-dot.flx-go { animation:flx-co-travel 1.7s ease-in-out infinite } @keyframes flx-co-travel {0%{offset-distance:0%;opacity:0}12%{opacity:1}88%{opacity:1}100%{offset-distance:100%;opacity:0}}";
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
      this._flx=window.FlinksAnimations['customize-onboarding'].mount(r);
    }
    disconnectedCallback(){ if(this._flx){ this._flx.destroy(); this._flx=null; } }
    play(){ this._flx&&this._flx.play(); }
    pause(){ this._flx&&this._flx.pause(); }
  }
  customElements.define(TAG,FlinksEl);
})();
