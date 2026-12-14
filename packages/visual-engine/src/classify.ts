import { rectsIntersect } from "./regions";
import type { CompareResult, DetectedFinding, DomSnapshot, Severity } from "./types";

export interface ChangePolicy {
  /** Below this changed-area % (non-critical areas) a diff is treated as no actionable change. */
  ignoreBelowPercent: number;
  /** At or above this changed-area % a diff requires review. */
  reviewAbovePercent: number;
}

export const DEFAULT_CHANGE_POLICY: ChangePolicy = { ignoreBelowPercent: 0.1, reviewAbovePercent: 1 };

export type DiffState =
  | "NO_CHANGE"
  | "CHANGED"
  | "NEEDS_REVIEW"
  | "INCOMPATIBLE"
  | "NO_BASELINE"
  | "CAPTURE_FAILED"
  | "UNSTABLE"
  | "ALL_MASKED";

export const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1, INFO: 0 };

export interface Classification {
  diffState: DiffState;
  findings: DetectedFinding[];
  criticalRegionTouched: boolean;
}

/**
 * Combine pixel comparison and DOM findings into a diff state plus the visual-change finding.
 * Small pixel changes that touch a critical element still require review.
 */
export function classifyComparison(
  result: CompareResult,
  domFindings: DetectedFinding[],
  current: DomSnapshot | null,
  policy: ChangePolicy = DEFAULT_CHANGE_POLICY,
): Classification {
  const findings: DetectedFinding[] = [...domFindings];
  if (result.allMasked) {
    return { diffState: "ALL_MASKED", findings, criticalRegionTouched: false };
  }
  const pct = result.changedPercent ?? 0;
  const criticalEls = (current?.elements ?? []).filter((e) => e.visible && e.critical);
  const touched = criticalEls.filter((e) => result.regions.some((r) => rectsIntersect(r, e.rect)));
  const criticalRegionTouched = touched.length > 0 && result.changedPixels > 0;

  let visualSeverity: Severity | null = null;
  if (pct >= policy.reviewAbovePercent) visualSeverity = "MEDIUM";
  else if (pct >= policy.ignoreBelowPercent) visualSeverity = "LOW";
  else if (result.changedPixels > 0) visualSeverity = "INFO";
  if (criticalRegionTouched && (visualSeverity === null || SEVERITY_RANK[visualSeverity] < SEVERITY_RANK.MEDIUM)) {
    visualSeverity = "MEDIUM";
  }

  if (result.changedPixels > 0 && (pct >= policy.ignoreBelowPercent || criticalRegionTouched)) {
    findings.push({
      type: "VISUAL_CHANGE",
      severity: visualSeverity ?? "LOW",
      title: `${pct.toFixed(3)}% of comparable pixels changed in ${result.regions.length} region(s)`,
      description:
        `${result.changedPixels.toLocaleString("en-US")} of ${result.comparablePixels.toLocaleString("en-US")} comparable pixels changed` +
        (result.dimensionChanged
          ? `; page height changed from ${result.baseline.height}px to ${result.current.height}px (${result.bandChangedPixels.toLocaleString("en-US")} px in added/removed band)`
          : "") +
        (criticalRegionTouched ? `; changes touch critical element(s): ${touched.slice(0, 3).map((t) => t.selector).join(", ")}` : "") +
        ". A visual change is not automatically a defect.",
      preExisting: false,
      evidenceStrength: "PIXEL",
      rect: result.regions[0],
      evidence: {
        changedPixels: result.changedPixels,
        comparablePixels: result.comparablePixels,
        maskedPixels: result.maskedPixels,
        changedPercent: result.changedPercent,
        regions: result.regions.length,
        criticalTouched: touched.slice(0, 5).map((t) => t.selector),
      },
    });
  }

  const actionable = findings.filter((f) => !f.preExisting);
  const needsReview =
    pct >= policy.reviewAbovePercent ||
    criticalRegionTouched ||
    result.dimensionChanged ||
    actionable.some((f) => SEVERITY_RANK[f.severity] >= SEVERITY_RANK.MEDIUM);

  let diffState: DiffState;
  if (needsReview) diffState = "NEEDS_REVIEW";
  else if (pct >= policy.ignoreBelowPercent || actionable.length > 0) diffState = "CHANGED";
  else diffState = "NO_CHANGE";

  return { diffState, findings, criticalRegionTouched };
}
