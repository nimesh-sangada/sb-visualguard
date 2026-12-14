import { rectsIntersect } from "./regions";
import type { DetectedFinding, DomElementEvidence, DomSnapshot, Severity } from "./types";

const SHIFT_PX = 8;
const MAX_LIST = 10;

function isFormControlOrCta(e: DomElementEvidence): boolean {
  return e.critical || ["button", "input", "select", "textarea"].includes(e.tag) || e.role === "button";
}

function bySig(snapshot: DomSnapshot | null | undefined): Map<string, DomElementEvidence> {
  const m = new Map<string, DomElementEvidence>();
  if (!snapshot) return m;
  for (const e of snapshot.elements) if (!m.has(e.sig)) m.set(e.sig, e);
  return m;
}

function hasOverflow(s: DomSnapshot): boolean {
  return s.document.scrollWidth > s.viewport.width + 1;
}

/**
 * Heuristic DOM rules, evaluated on the current snapshot and compared with the baseline
 * snapshot so pre-existing problems are labelled separately. Every finding carries the
 * raw geometry / hit-test evidence it was derived from.
 */
export function analyzeDom(current: DomSnapshot, baseline: DomSnapshot | null): DetectedFinding[] {
  const findings: DetectedFinding[] = [];
  const base = bySig(baseline);

  // 1. Required elements missing / not visible
  for (const req of current.required) {
    if (req.visibleMatched > 0) continue;
    const bReq = baseline?.required.find((r) => r.selector === req.selector);
    const pre = !!bReq && bReq.visibleMatched === 0;
    findings.push({
      type: "REQUIRED_ELEMENT_MISSING",
      severity: pre ? "MEDIUM" : "CRITICAL",
      title: `Required element missing: ${req.selector}`,
      description: req.matched > 0
        ? `The configured required selector matched ${req.matched} element(s) but none is visible.`
        : "The configured required selector matched no element on the page.",
      preExisting: pre,
      evidenceStrength: "BROWSER",
      selector: req.selector,
      evidence: { current: req, baseline: bReq ?? null },
    });
  }

  // 2. Obstructed interactive / critical elements (hit-test evidence)
  for (const e of current.elements) {
    if (!e.visible || !e.hit?.checked || !e.hit.obstructed || e.hit.obstructorIgnored) continue;
    const b = base.get(e.sig);
    const pre = !!b?.hit?.obstructed && b.hit.obstructorSig === e.hit.obstructorSig;
    const sev: Severity = pre ? "LOW" : isFormControlOrCta(e) ? "CRITICAL" : "HIGH";
    const obstructor = current.elements.find((x) => x.sig === e.hit!.obstructorSig);
    findings.push({
      type: "ELEMENT_OBSTRUCTED",
      severity: sev,
      title: `${e.hit.obstructorSelector ?? "Another element"} covers ${e.selector}`,
      description: `Hit-testing found another element on top of ${e.tag}${e.text ? ` "${e.text}"` : ""} at ${Math.round(
        e.hit.coveredFraction * 100,
      )}% of sampled points${obstructor && rectsIntersect(obstructor.rect, e.rect) ? "; their bounding boxes intersect" : ""}.`,
      preExisting: pre,
      evidenceStrength: "HIT_TEST",
      selector: e.selector,
      rect: e.rect,
      evidence: {
        element: { selector: e.selector, rect: e.rect, tag: e.tag, text: e.text },
        obstructor: obstructor
          ? { selector: obstructor.selector, rect: obstructor.rect, position: obstructor.position, zIndex: obstructor.zIndex }
          : { selector: e.hit.obstructorSelector },
        coveredFraction: e.hit.coveredFraction,
        baselineObstructed: !!b?.hit?.obstructed,
      },
    });
  }

  // 3. Horizontal overflow
  if (hasOverflow(current)) {
    const pre = !!baseline && hasOverflow(baseline);
    const vw = current.viewport.width;
    const offenders = current.elements
      .filter((e) => e.visible && e.rect.x + e.rect.width > vw + 1 && e.position !== "fixed")
      .sort((a, b) => b.rect.x + b.rect.width - (a.rect.x + a.rect.width))
      .slice(0, 5)
      .map((e) => ({ selector: e.selector, right: e.rect.x + e.rect.width }));
    findings.push({
      type: "HORIZONTAL_OVERFLOW",
      severity: pre ? "LOW" : "HIGH",
      title: `Page is wider than the ${vw}px viewport`,
      description: `Document scroll width is ${current.document.scrollWidth}px, causing horizontal scrolling.`,
      preExisting: pre,
      evidenceStrength: "GEOMETRY",
      evidence: { scrollWidth: current.document.scrollWidth, viewportWidth: vw, offenders },
    });
  }

  // 4. Critical elements off-screen horizontally
  for (const e of current.elements) {
    if (!e.visible || !e.critical) continue;
    const vw = current.viewport.width;
    if (e.rect.x >= 0 && e.rect.x + e.rect.width <= vw + 1) continue;
    const b = base.get(e.sig);
    const pre = !!b && (b.rect.x < 0 || b.rect.x + b.rect.width > (baseline?.viewport.width ?? vw) + 1);
    findings.push({
      type: "OFFSCREEN_ELEMENT",
      severity: pre ? "LOW" : "HIGH",
      title: `Critical element clipped off-screen: ${e.selector}`,
      description: `Element spans x=${e.rect.x}..${e.rect.x + e.rect.width}px but the viewport is ${vw}px wide.`,
      preExisting: pre,
      evidenceStrength: "GEOMETRY",
      selector: e.selector,
      rect: e.rect,
      evidence: { rect: e.rect, viewportWidth: vw },
    });
  }

  // 5. Broken images
  const broken = current.elements.filter((e) => e.brokenImage && e.visible !== false);
  for (const e of broken.slice(0, MAX_LIST)) {
    const pre = !!base.get(e.sig)?.brokenImage;
    findings.push({
      type: "BROKEN_IMAGE",
      severity: pre ? "LOW" : "MEDIUM",
      title: `Image failed to load: ${e.selector}`,
      description: "The browser reported the image as complete with zero natural width.",
      preExisting: pre,
      evidenceStrength: "BROWSER",
      selector: e.selector,
      rect: e.rect,
      evidence: { rect: e.rect },
    });
  }

  // 6. Text overflow (measurable: clipped containers with text)
  const clipped = current.elements.filter(
    (e) =>
      e.visible &&
      !!e.text &&
      (e.overflowX === "hidden" || e.overflowX === "clip") &&
      e.scrollWidth > e.clientWidth + 1 &&
      e.clientWidth > 0,
  );
  for (const e of clipped.slice(0, MAX_LIST)) {
    const b = base.get(e.sig);
    const pre = !!b && b.scrollWidth > b.clientWidth + 1 && (b.overflowX === "hidden" || b.overflowX === "clip");
    findings.push({
      type: "TEXT_OVERFLOW",
      severity: pre ? "INFO" : "MEDIUM",
      title: `Text is clipped in ${e.selector}`,
      description: `Content width ${e.scrollWidth}px exceeds visible width ${e.clientWidth}px with overflow ${e.overflowX}.`,
      preExisting: pre,
      evidenceStrength: "GEOMETRY",
      selector: e.selector,
      rect: e.rect,
      evidence: { scrollWidth: e.scrollWidth, clientWidth: e.clientWidth, overflowX: e.overflowX },
    });
  }

  // 7. Layout shifts of important elements vs baseline (aggregated)
  if (baseline) {
    const shifts: { selector: string; required: boolean; from: DomElementEvidence["rect"]; to: DomElementEvidence["rect"] }[] = [];
    for (const e of current.elements) {
      if (!e.visible) continue;
      if (!(e.required || e.critical || e.interactive || ["header", "nav", "main", "footer", "h1", "form"].includes(e.tag))) continue;
      const b = base.get(e.sig);
      if (!b || !b.visible) continue;
      const d = Math.max(
        Math.abs(b.rect.x - e.rect.x),
        Math.abs(b.rect.y - e.rect.y),
        Math.abs(b.rect.width - e.rect.width),
        Math.abs(b.rect.height - e.rect.height),
      );
      if (d > SHIFT_PX) shifts.push({ selector: e.selector, required: e.required, from: b.rect, to: e.rect });
    }
    if (shifts.length) {
      const anyRequired = shifts.some((s) => s.required);
      findings.push({
        type: "LAYOUT_SHIFT",
        severity: anyRequired ? "MEDIUM" : "LOW",
        title: `${shifts.length} element(s) moved or resized vs baseline`,
        description: `Position/size changed by more than ${SHIFT_PX}px for tracked elements. A change is not automatically a defect.`,
        preExisting: false,
        evidenceStrength: "GEOMETRY",
        selector: shifts[0]!.selector,
        rect: shifts[0]!.to,
        evidence: { thresholdPx: SHIFT_PX, shifts: shifts.slice(0, MAX_LIST), total: shifts.length },
      });
    }
  }

  return findings;
}

/** Mask-selector health warnings (missing / unexpected matches) for a comparison. */
export function maskWarnings(current: DomSnapshot | null, baseline: DomSnapshot | null): string[] {
  const warnings: string[] = [];
  const sels = new Set([...(current?.masks ?? []), ...(baseline?.masks ?? [])].map((m) => m.selector));
  for (const sel of sels) {
    const c = current?.masks.find((m) => m.selector === sel)?.rects.length ?? 0;
    const b = baseline?.masks.find((m) => m.selector === sel)?.rects.length ?? 0;
    if (c === 0 && b === 0) warnings.push(`Mask selector "${sel}" matched nothing in either capture.`);
    else if (c === 0) warnings.push(`Mask selector "${sel}" matched in baseline but not in current capture.`);
    else if (b === 0) warnings.push(`Mask selector "${sel}" matched in current capture but not in baseline.`);
    else if (c !== b) warnings.push(`Mask selector "${sel}" matched ${b} element(s) in baseline and ${c} in current.`);
  }
  return warnings;
}

export function maskRectsFromSnapshots(...snaps: (DomSnapshot | null | undefined)[]) {
  return snaps.flatMap((s) => (s ? s.masks.flatMap((m) => m.rects) : []));
}
