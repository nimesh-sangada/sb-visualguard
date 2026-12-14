import { describe, expect, it } from "vitest";
import { canPromoteComparison, computeReadiness, projectCan } from "../src/index.js";

const ok = { status: "SUCCEEDED" as const };

describe("computeReadiness", () => {
  it("never reports READY just because the run finished with failures", () => {
    const r = computeReadiness({
      kind: "COMPARISON", status: "COMPLETED",
      captures: [ok, { status: "FAILED" }], comparisons: [{ diffState: "NO_CHANGE" }, { diffState: "CAPTURE_FAILED" }], findings: [],
    });
    expect(r.readiness).toBe("INCOMPLETE");
  });

  it("missing baseline / incompatible results are not a pass", () => {
    for (const d of ["NO_BASELINE", "INCOMPATIBLE"] as const) {
      expect(computeReadiness({ kind: "COMPARISON", status: "COMPLETED", captures: [ok], comparisons: [{ diffState: d }], findings: [] }).readiness).toBe("INCOMPLETE");
    }
  });

  it("blocks on unresolved critical finding, then pending review, then ready", () => {
    const base = { kind: "COMPARISON" as const, status: "COMPLETED" as const, captures: [ok, ok], comparisons: [{ diffState: "NEEDS_REVIEW" as const }, { diffState: "CHANGED" as const }] };
    expect(computeReadiness({ ...base, findings: [{ severity: "CRITICAL", reviewState: "OPEN", preExisting: false }] }).readiness).toBe("BLOCKED");
    expect(computeReadiness({ ...base, findings: [{ severity: "CRITICAL", reviewState: "APPROVED", preExisting: false }, { severity: "LOW", reviewState: "OPEN", preExisting: false }] }).readiness).toBe("PENDING_REVIEW");
    expect(computeReadiness({ ...base, findings: [{ severity: "CRITICAL", reviewState: "APPROVED", preExisting: false }, { severity: "LOW", reviewState: "APPROVED", preExisting: false }] }).readiness).toBe("READY");
  });

  it("pre-existing issues do not block", () => {
    expect(computeReadiness({ kind: "COMPARISON", status: "COMPLETED", captures: [ok], comparisons: [{ diffState: "NO_CHANGE" }], findings: [{ severity: "CRITICAL", reviewState: "OPEN", preExisting: true }] }).readiness).toBe("READY");
  });

  it("in-progress runs are IN_PROGRESS", () => {
    expect(computeReadiness({ kind: "COMPARISON", status: "RUNNING", captures: [{ status: "RUNNING" }], comparisons: [], findings: [] }).readiness).toBe("IN_PROGRESS");
  });
});

describe("promotion eligibility", () => {
  it("failed capture cannot be promoted", () => {
    expect(canPromoteComparison({ diffState: "CAPTURE_FAILED", captureStatus: "FAILED", findings: [] }).ok).toBe(false);
  });
  it("unapproved findings block promotion", () => {
    expect(canPromoteComparison({ diffState: "CHANGED", captureStatus: "SUCCEEDED", findings: [{ reviewState: "OPEN", severity: "LOW", preExisting: false }] }).ok).toBe(false);
    expect(canPromoteComparison({ diffState: "CHANGED", captureStatus: "SUCCEEDED", findings: [{ reviewState: "APPROVED", severity: "LOW", preExisting: false }] }).ok).toBe(true);
  });
});

describe("permissions", () => {
  it("developers cannot approve or promote; reviewers can", () => {
    expect(projectCan("DEVELOPER", "finding.approve")).toBe(false);
    expect(projectCan("DEVELOPER", "baseline.promote")).toBe(false);
    expect(projectCan("REVIEWER", "finding.approve")).toBe(true);
    expect(projectCan("VIEWER", "run.create")).toBe(false);
    expect(projectCan(null, "project.view")).toBe(false);
  });
});
