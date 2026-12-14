/**
 * Browser-side DOM evidence collector.
 *
 * Kept as a plain JavaScript string (not a TS function) so that bundlers/transpilers
 * (tsx/esbuild keepNames helpers) cannot inject non-serialisable code into page.evaluate.
 * It never reads input values and stores at most 80 characters of visible text per element.
 */
export const COLLECTOR_VERSION = "sbvg-dom/1.0.0";

export const DOM_COLLECTOR_JS = String.raw`(function collect(opts) {
  var VERSION = "${COLLECTOR_VERSION}";
  var vw = window.innerWidth, vh = window.innerHeight;
  var sx0 = window.scrollX, sy0 = window.scrollY;
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  var de = document.documentElement;

  function safeAll(sel) {
    try { return Array.prototype.slice.call(document.querySelectorAll(sel)); } catch (e) { return []; }
  }
  function safeMatches(el, sel) {
    try { return !!el.closest(sel); } catch (e) { return false; }
  }
  function cssEsc(s) { return (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/[^a-zA-Z0-9_-]/g, "\\$&"); }
  function sigOf(el) {
    if (!el || el.nodeType !== 1) return "";
    var tid = el.getAttribute("data-testid");
    if (tid) return '[data-testid="' + tid.replace(/"/g, '\\"') + '"]';
    if (el.id) return "#" + cssEsc(el.id);
    var parts = [];
    var cur = el, depth = 0;
    while (cur && cur.nodeType === 1 && cur !== document.body && depth < 5) {
      var t = cur.getAttribute("data-testid");
      if (t) { parts.unshift('[data-testid="' + t.replace(/"/g, '\\"') + '"]'); break; }
      if (cur.id) { parts.unshift("#" + cssEsc(cur.id)); break; }
      var tag = cur.tagName.toLowerCase();
      var parent = cur.parentElement;
      if (parent) {
        var same = Array.prototype.filter.call(parent.children, function (c) { return c.tagName === cur.tagName; });
        if (same.length > 1) tag += ":nth-of-type(" + (same.indexOf(cur) + 1) + ")";
      }
      parts.unshift(tag);
      cur = parent; depth++;
    }
    return parts.join(" > ");
  }
  function docRect(el) {
    var r = el.getBoundingClientRect();
    return { x: Math.round(r.left + window.scrollX), y: Math.round(r.top + window.scrollY), width: Math.round(r.width), height: Math.round(r.height) };
  }
  function isVisible(el, cs, r) {
    return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity || "1") > 0;
  }
  var INTERACTIVE = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"]';
  function isInteractive(el) { try { return el.matches(INTERACTIVE); } catch (e) { return false; } }

  var ordered = [];
  var seen = new Set();
  function add(el, prio) { if (!seen.has(el)) { seen.add(el); ordered.push({ el: el, prio: prio }); } }

  var requiredInfo = (opts.requiredSelectors || []).map(function (sel) {
    var m = safeAll(sel);
    var vis = 0;
    m.forEach(function (el) {
      var cs = getComputedStyle(el); var r = el.getBoundingClientRect();
      if (isVisible(el, cs, r)) vis++;
      add(el, 0);
    });
    return { selector: sel, matched: m.length, visibleMatched: vis };
  });
  (opts.criticalSelectors || []).forEach(function (sel) { safeAll(sel).forEach(function (el) { add(el, 1); }); });
  safeAll(INTERACTIVE).forEach(function (el) { add(el, 2); });
  safeAll("header, nav, main, footer, section, form, h1, h2, h3, img, [data-testid]").forEach(function (el) { add(el, 3); });
  var all = document.body ? document.body.getElementsByTagName("*") : [];
  for (var i = 0; i < all.length && i < 4000; i++) {
    var p = getComputedStyle(all[i]).position;
    if (p === "fixed" || p === "sticky") add(all[i], 2);
  }
  ordered.sort(function (a, b) { return a.prio - b.prio; });
  var truncated = ordered.length > opts.maxElements;
  ordered = ordered.slice(0, opts.maxElements);

  var reqSet = new Set();
  (opts.requiredSelectors || []).forEach(function (s) { safeAll(s).forEach(function (el) { reqSet.add(el); }); });
  var critSet = new Set();
  (opts.criticalSelectors || []).forEach(function (s) { safeAll(s).forEach(function (el) { critSet.add(el); }); });

  var elements = ordered.map(function (o) {
    var el = o.el;
    var cs = getComputedStyle(el);
    var r = el.getBoundingClientRect();
    var tag = el.tagName.toLowerCase();
    var text;
    if (tag === "input" || tag === "textarea" || tag === "select") {
      text = (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("name") || "").slice(0, 80);
    } else {
      text = (el.getAttribute("aria-label") || (el.innerText || "")).replace(/\s+/g, " ").trim().slice(0, 80);
    }
    var item = {
      sig: sigOf(el), selector: sigOf(el), tag: tag,
      role: el.getAttribute("role") || undefined,
      testId: el.getAttribute("data-testid") || undefined,
      text: text || undefined,
      rect: docRect(el),
      visible: isVisible(el, cs, r),
      position: cs.position, zIndex: cs.zIndex, overflowX: cs.overflowX, display: cs.display, opacity: cs.opacity,
      fontSize: cs.fontSize, fontFamily: cs.fontFamily.slice(0, 80), color: cs.color, backgroundColor: cs.backgroundColor,
      interactive: isInteractive(el), critical: critSet.has(el) || reqSet.has(el), required: reqSet.has(el),
      scrollWidth: el.scrollWidth, clientWidth: el.clientWidth
    };
    if (tag === "img") item.brokenImage = el.complete && el.naturalWidth === 0;
    return { el: el, item: item };
  });

  // Hit-testing for interactive / critical elements.
  var hitTargets = elements.filter(function (e) { return e.item.visible && (e.item.interactive || e.item.critical); }).slice(0, opts.maxHitTests);
  hitTargets.forEach(function (e) {
    var dr = e.item.rect;
    var targetTop = Math.max(0, dr.y + dr.height / 2 - vh / 2);
    window.scrollTo({ top: targetTop, left: 0, behavior: "instant" });
    var r = e.el.getBoundingClientRect();
    var pts = [[0.5, 0.5], [0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75]];
    var sampled = 0, covered = 0, centerCovered = false, obstructor = null;
    pts.forEach(function (pt, idx) {
      var px = r.left + r.width * pt[0], py = r.top + r.height * pt[1];
      if (px < 0 || py < 0 || px >= vw || py >= vh) return;
      sampled++;
      var top = document.elementFromPoint(px, py);
      if (top && top !== e.el && !e.el.contains(top) && !top.contains(e.el)) {
        covered++;
        if (idx === 0) centerCovered = true;
        if (!obstructor) obstructor = top;
      }
    });
    var hit = { checked: sampled > 0, coveredFraction: sampled ? covered / sampled : 0, obstructed: false };
    if (obstructor) {
      var host = obstructor;
      // report the nearest positioned ancestor (the real overlay) where possible
      var c = obstructor;
      while (c && c !== document.body) { var pos = getComputedStyle(c).position; if (pos !== "static") { host = c; break; } c = c.parentElement; }
      hit.obstructorSelector = sigOf(host);
      hit.obstructorSig = sigOf(host);
      hit.obstructorIgnored = (opts.ignoreOverlapSelectors || []).some(function (s) { return safeMatches(obstructor, s); });
      hit.obstructed = centerCovered || hit.coveredFraction >= 0.4;
    }
    e.item.hit = hit;
  });
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });

  var masks = (opts.maskSelectors || []).map(function (sel) {
    return { selector: sel, rects: safeAll(sel).filter(function (el) { var cs = getComputedStyle(el); return isVisible(el, cs, el.getBoundingClientRect()); }).map(docRect) };
  });

  var out = {
    collectorVersion: VERSION,
    viewport: { width: vw, height: vh },
    document: { scrollWidth: Math.max(de.scrollWidth, document.body ? document.body.scrollWidth : 0), scrollHeight: Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0), clientWidth: de.clientWidth },
    elements: elements.map(function (e) { return e.item; }),
    required: requiredInfo,
    masks: masks,
    truncated: truncated
  };
  window.scrollTo({ top: sy0, left: sx0, behavior: "instant" });
  return out;
})`;

/** Build an expression string for page.evaluate(). */
export function buildCollectorExpression(opts: unknown): string {
  return `${DOM_COLLECTOR_JS}(${JSON.stringify(opts)})`;
}

export const DEFAULT_CRITICAL_SELECTORS = [
  'button',
  'input[type="submit"]',
  '[role="button"]',
  "[data-cta]",
  "a.cta",
];
