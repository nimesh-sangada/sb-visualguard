import { BLOCKING_SEVERITIES, type CaptureStatus, type DiffStateT, type Readiness, type ReviewState, type RunKind, type RunStatus, type SeverityT } from "./enums";

export interface ReadinessInput {
  kind: RunKind;
  status: RunStatus;
  captures: { status: CaptureStatus }[];
  comparisons: { diffState: DiffStateT }[];
  findings: { severity: SeverityT; reviewState: ReviewState; preExisting: boolean }[];
}

export interface ReadinessResult {
  readiness: Readiness;
  reasons: string[];
  counts: {
    captures: number;
    succeeded: number;
    failed: number;
    canceled: number;
    pending: number;
    unchanged: number;
    changed: number;
    nonPass: number;
    blockingOpen: number;
    awaitingReview: number;
  };
}

/** Diff states that can never be approved into a pass: they need a recapture or a new baseline. */
export const HARD_NON_PASS: DiffStateT[] = ["INCOMPATIBLE", "NO_BASELINE", "CAPTURE_FAILED"];
const RESOLVED: ReviewState[] = ["APPROVED", "RESOLVED"];

export function findingNeedsReview(f: { severity: SeverityT; preExisting: boolean }): boolean {
  return !f.preExisting && f.severity !== "INFO";
}

/**
 * Release readiness is derived from policy — never from "the job finished":
 * all required captures succeeded, no hard non-pass diffs, no unresolved blocking findings,
 * and every reviewable finding has a review decision.
 */
export function computeReadiness(input: ReadinessInput): ReadinessResult {
  const c = input.captures;
  const counts = {
    captures: c.length,
    succeeded: c.filter((x) => x.status === "SUCCEEDED").length,
    failed: c.filter((x) => x.status === "FAILED").length,
    canceled: c.filter((x) => x.status === "CANCELED").length,
    pending: c.filter((x) => x.status === "QUEUED" || x.status === "RUNNING").length,
    unchanged: input.comparisons.filter((x) => x.diffState === "NO_CHANGE").length,
    changed: input.comparisons.filter((x) => x.diffState === "CHANGED" || x.diffState === "NEEDS_REVIEW").length,
    nonPass: input.comparisons.filter((x) => HARD_NON_PASS.includes(x.diffState) || x.diffState === "UNSTABLE" || x.diffState === "ALL_MASKED").length,
    blockingOpen: input.findings.filter((f) => !f.preExisting && BLOCKING_SEVERITIES.includes(f.severity) && !RESOLVED.includes(f.reviewState)).length,
    awaitingReview: input.findings.filter((f) => findingNeedsReview(f) && !RESOLVED.includes(f.reviewState)).length,
  };
  const reasons: string[] = [];

  if (input.kind === "BASELINE") {
    if (counts.pending > 0 || input.status === "QUEUED" || input.status === "RUNNING") return { readiness: "IN_PROGRESS", reasons: ["Baseline capture in progress."], counts };
    if (counts.failed || counts.canceled) reasons.push(`${counts.failed + counts.canceled} capture(s) did not succeed and cannot become baseline items.`);
    return { readiness: "NOT_APPLICABLE", reasons, counts };
  }

  if (input.status === "QUEUED" || input.status === "RUNNING" || counts.pending > 0) {
    return { readiness: "IN_PROGRESS", reasons: [`${counts.pending} capture(s) still queued or running.`], counts };
  }
  if (input.status === "CANCELED") reasons.push("Run was canceled.");
  if (counts.failed) reasons.push(`${counts.failed} required capture(s) failed.`);
  if (counts.canceled) reasons.push(`${counts.canceled} capture(s) canceled.`);
  const hard = input.comparisons.filter((x) => HARD_NON_PASS.includes(x.diffState));
  if (hard.length) reasons.push(`${hard.length} result(s) could not be compared (${[...new Set(hard.map((h) => h.diffState))].join(", ")}).`);
  if (reasons.length) return { readiness: "INCOMPLETE", reasons, counts };

  if (counts.blockingOpen) {
    return { readiness: "BLOCKED", reasons: [`${counts.blockingOpen} unresolved blocking finding(s).`], counts };
  }
  if (counts.awaitingReview) {
    return { readiness: "PENDING_REVIEW", reasons: [`${counts.awaitingReview} finding(s) awaiting a review decision.`], counts };
  }
  return { readiness: "READY", reasons: ["All captures succeeded and every finding has been reviewed."], counts };
}

/** A comparison's current capture can be promoted only when it succeeded and its findings are all approved/resolved. */
export function canPromoteComparison(cmp: {
  diffState: DiffStateT;
  captureStatus: CaptureStatus;
  findings: { reviewState: ReviewState; severity: SeverityT; preExisting: boolean }[];
}): { ok: boolean; reason?: string } {
  if (cmp.captureStatus !== "SUCCEEDED") return { ok: false, reason: "Capture did not succeed." };
  if (HARD_NON_PASS.includes(cmp.diffState)) return { ok: false, reason: `Result is ${cmp.diffState}.` };
  if (cmp.diffState === "UNSTABLE") return { ok: false, reason: "Unstable captures cannot become baselines." };
  const open = cmp.findings.filter((f) => findingNeedsReview(f) && !RESOLVED.includes(f.reviewState));
  if (open.length) return { ok: false, reason: `${open.length} finding(s) not approved.` };
  const rejected = cmp.findings.some((f) => f.reviewState === "CHANGES_REQUESTED");
  if (rejected) return { ok: false, reason: "Changes were requested." };
  return { ok: true };
}
