import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { s } from "@sbvg/db";
import { createHarness, type Harness } from "./harness.js";
import { createRun, getRunDetail, cancelRun, retryRun } from "../../src/server/services/runs.js";
import { approveBaseline, promoteBaseline, activateBaselineVersion } from "../../src/server/services/baselines.js";
import { assignFinding, commentOnFinding, reviewComparison, reviewFinding } from "../../src/server/services/review.js";
import { artifactAccess, getComparisonDetail, readSignedArtifact } from "../../src/server/services/artifacts.js";
import { getRunReport, reportToCsv, createShareLink, getSharedReport } from "../../src/server/services/reports.js";
import { getOverview } from "../../src/server/services/dashboard.js";
import { getProjectDetail, updateCaptureSettings, upsertDevice } from "../../src/server/services/projects.js";
import { processCaptureJob } from "../../../worker/src/processor.js";

let h: Harness;
const st = (e: unknown) => (e as { status?: number }).status;
async function expectStatus(p: Promise<unknown>, status: number) {
  const err = await p.then(() => null, (e) => e);
  expect(err, `expected HTTP ${status}`).not.toBeNull();
  expect(st(err)).toBe(status);
  return err as Error & { details?: unknown };
}

beforeAll(async () => {
  h = await createHarness();
}, 120_000);
afterAll(async () => h?.close());

describe("end-to-end workflow: baseline → comparison → review → rerun → promote", () => {
  const state: Record<string, string> = {};

  it("captures a 3 pages × 3 devices baseline with the real worker", async () => {
    await h.setVariant("good");
    const pm = await h.as("pm@visualguard.local");
    const run = await createRun(h.ctx, pm, h.seed.projectId, { kind: "BASELINE", environmentId: h.seed.environmentId, releaseLabel: "baseline" });
    expect(run.totalJobs).toBe(9);
    const processed = await h.drain();
    expect(processed).toHaveLength(9);
    const d = await getRunDetail(h.ctx, pm, run.id);
    expect(d.run.status).toBe("COMPLETED");
    expect(d.cells.every((c) => c.job.status === "SUCCEEDED" && c.job.stable === true)).toBe(true);
    expect(d.readiness.readiness).toBe("NOT_APPLICABLE");
    state.baselineRun = run.id;
  });

  it("comparison is refused before any baseline is approved", async () => {
    const pm = await h.as("pm@visualguard.local");
    await expectStatus(createRun(h.ctx, pm, h.seed.projectId, { kind: "COMPARISON", environmentId: h.seed.environmentId }), 409);
  });

  it("developer cannot approve a baseline; QA can; concurrent approval conflicts", async () => {
    const dev = await h.as("dev@visualguard.local");
    const qa = await h.as("qa@visualguard.local");
    const jobs = await h.ctx.db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, state.baselineRun!));
    const input = { runId: state.baselineRun, captureJobIds: jobs.map((j) => j.id), reason: "Approved production appearance before update", expectedActiveVersionId: null };
    await expectStatus(approveBaseline(h.ctx, dev, h.seed.projectId, input), 403);
    const [a, b] = await Promise.allSettled([approveBaseline(h.ctx, qa, h.seed.projectId, input), approveBaseline(h.ctx, qa, h.seed.projectId, input)]);
    const ok = [a, b].filter((x) => x.status === "fulfilled");
    const bad = [a, b].filter((x) => x.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(bad).toHaveLength(1);
    expect(st(bad[0]!.reason)).toBe(409);
    const v1 = (ok[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof approveBaseline>>>).value;
    expect(v1.version.version).toBe(1);
    expect(v1.itemCount).toBe(9);
    state.v1 = v1.version.id;
  });

  it("failed captures cannot become baseline items", async () => {
    await h.setVariant("failure");
    const pm = await h.as("pm@visualguard.local");
    const qa = await h.as("qa@visualguard.local");
    const run = await createRun(h.ctx, pm, h.seed.projectId, { kind: "BASELINE", environmentId: h.seed.environmentId });
    await h.drain();
    const d = await getRunDetail(h.ctx, pm, run.id);
    const failed = d.cells.filter((c) => c.job.status === "FAILED");
    expect(failed).toHaveLength(3); // /contact-us on 3 devices
    expect(failed.every((c) => c.job.errorCode === "HTTP_ERROR" && c.job.httpStatus === 500)).toBe(true);
    await expectStatus(approveBaseline(h.ctx, qa, h.seed.projectId, { runId: run.id, captureJobIds: failed.map((f) => f.job.id), reason: "should fail", expectedActiveVersionId: state.v1 }), 409);
  });

  it("broken candidate: detects overlap, missing CTA and hero change; release is BLOCKED", async () => {
    await h.setVariant("broken");
    const dev = await h.as("dev@visualguard.local");
    const run = await createRun(h.ctx, dev, h.seed.projectId, { kind: "COMPARISON", environmentId: h.seed.environmentId, releaseLabel: "Release 1.2", notes: "Theme update" });
    await h.drain();
    const d = await getRunDetail(h.ctx, dev, run.id);
    expect(d.run.status).toBe("COMPLETED");
    expect(d.cells).toHaveLength(9);
    const cell = (route: string, device: string) => {
      const p = d.snapshot.pages.find((x) => x.routeKey === route)!;
      const dv = d.snapshot.devices.find((x) => x.key === device)!;
      return d.cells.find((c) => c.job.pageId === p.id && c.job.deviceProfileId === dv.id)!;
    };
    const contactMobile = cell("/contact-us", "mobile");
    expect(contactMobile.comparison!.diffState).toBe("NEEDS_REVIEW");
    const overlap = contactMobile.findings.find((f) => f.type === "ELEMENT_OBSTRUCTED");
    expect(overlap?.severity).toBe("CRITICAL");
    expect(overlap?.evidenceStrength).toBe("HIT_TEST");
    expect(contactMobile.comparison!.changedPixels).toBeGreaterThan(0);
    expect(cell("/contact-us", "desktop").comparison!.diffState).toBe("NO_CHANGE");
    for (const dv of ["desktop", "tablet", "mobile"]) {
      expect(cell("/projects", dv).findings.some((f) => f.type === "REQUIRED_ELEMENT_MISSING" && f.severity === "CRITICAL")).toBe(true);
    }
    expect(cell("/", "desktop").comparison!.diffState).toBe("NEEDS_REVIEW");
    expect(cell("/", "mobile").comparison!.diffState).toBe("NO_CHANGE");
    expect(d.readiness.readiness).toBe("BLOCKED");
    state.brokenRun = run.id;
    state.overlapFinding = overlap!.id;
    state.overlapComparison = contactMobile.comparison!.id;
  });

  it("dashboard recommendation is derived from the highest-priority real finding", async () => {
    const pm = await h.as("pm@visualguard.local");
    const o = await getOverview(h.ctx, pm, "all");
    expect(o.counts.openBlockers).toBeGreaterThan(0);
    expect(o.recommendation?.severity).toBe("CRITICAL");
    expect(o.readinessByProject.find((r) => r.projectId === h.seed.projectId)?.readiness).toBe("BLOCKED");
  });

  it("enforces roles and tenant isolation on every object", async () => {
    const dev = await h.as("dev@visualguard.local");
    const viewer = await h.as("viewer@visualguard.local");
    const outsider = await h.as("outsider@other-agency.local");
    await expectStatus(reviewFinding(h.ctx, dev, state.overlapFinding!, { action: "APPROVE" }), 403);
    await expectStatus(createRun(h.ctx, viewer, h.seed.projectId, { kind: "BASELINE", environmentId: h.seed.environmentId }), 403);
    await expectStatus(getRunDetail(h.ctx, outsider, state.brokenRun!), 404);
    await expectStatus(getComparisonDetail(h.ctx, outsider, state.overlapComparison!), 404);
    await expectStatus(getProjectDetail(h.ctx, outsider, h.seed.projectId), 404);
    await expectStatus(reviewFinding(h.ctx, outsider, state.overlapFinding!, { action: "APPROVE" }), 404);
    const cmp = await h.ctx.db.query.comparisons.findFirst({ where: eq(s.comparisons.id, state.overlapComparison!) });
    await expectStatus(artifactAccess(h.ctx, outsider, cmp!.currentArtifactId!), 404);
    // Super Admin of this org has no implicit access to the other org's project either.
    const admin = await h.as("admin@visualguard.local");
    await expectStatus(getProjectDetail(h.ctx, admin, h.seed.otherProjectId), 404);
  });

  it("signed artifact URLs work for members and are tamper-proof", async () => {
    const viewer = await h.as("viewer@visualguard.local");
    const detail = await getComparisonDetail(h.ctx, viewer, state.overlapComparison!);
    expect(detail.urls.baseline && detail.urls.current && detail.urls.diff).toBeTruthy();
    const u = new URL(detail.urls.current!, "http://x");
    const id = u.pathname.split("/")[3]!;
    const exp = Number(u.searchParams.get("exp"));
    const ok = await readSignedArtifact(h.ctx, id, exp, u.searchParams.get("sig")!);
    expect(ok?.bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(await readSignedArtifact(h.ctx, id, exp, "forged")).toBeNull();
    expect(await readSignedArtifact(h.ctx, id, exp + 60, u.searchParams.get("sig")!)).toBeNull();
  });

  it("assign → request changes → developer marks ready; separation of duties holds", async () => {
    const qa = await h.as("qa@visualguard.local");
    const dev = await h.as("dev@visualguard.local");
    await assignFinding(h.ctx, qa, state.overlapFinding!, { assigneeId: h.seed.users["dev@visualguard.local"], dueDate: null });
    await expectStatus(reviewFinding(h.ctx, qa, state.overlapFinding!, { action: "REQUEST_CHANGES" }), 422); // reason required
    await reviewFinding(h.ctx, qa, state.overlapFinding!, { action: "REQUEST_CHANGES", reason: "Sticky CTA covers submit on mobile" });
    await commentOnFinding(h.ctx, dev, state.overlapFinding!, { body: "Fixing the negative offset in the theme CSS." });
    const r = await reviewFinding(h.ctx, dev, state.overlapFinding!, { action: "MARK_READY" });
    expect(r.reviewState).toBe("IN_REVIEW");
    // QA who marks a finding ready cannot approve it themselves.
    const qaFinding = (await h.ctx.db.select().from(s.findings).where(and(eq(s.findings.runId, state.brokenRun!), eq(s.findings.type, "REQUIRED_ELEMENT_MISSING"))))[0]!;
    await reviewFinding(h.ctx, qa, qaFinding.id, { action: "MARK_READY" });
    await expectStatus(reviewFinding(h.ctx, qa, qaFinding.id, { action: "APPROVE" }), 403);
  });

  it("rerun against the same baseline after the fix; old run preserved; intentional change approved", async () => {
    await h.setVariant("intentional");
    const dev = await h.as("dev@visualguard.local");
    const qa = await h.as("qa@visualguard.local");
    const rerun = await retryRun(h.ctx, dev, state.brokenRun!, "all");
    expect(rerun.parentRunId).toBe(state.brokenRun);
    expect(rerun.baselineVersionId).toBe(state.v1);
    await h.drain();
    const d = await getRunDetail(h.ctx, dev, rerun.id);
    const homeChanged = d.cells.filter((c) => c.comparison && c.comparison.diffState !== "NO_CHANGE");
    expect(homeChanged.length).toBe(3);
    const homePage = d.snapshot.pages.find((p) => p.routeKey === "/")!;
    expect(homeChanged.every((c) => c.job.pageId === homePage.id)).toBe(true);
    expect(homeChanged.every((c) => c.findings.some((f) => f.type === "VISUAL_CHANGE"))).toBe(true);
    expect(homeChanged.some((c) => c.findings.some((f) => f.type === "ELEMENT_OBSTRUCTED"))).toBe(false);
    expect(d.readiness.readiness).toBe("PENDING_REVIEW");
    // previous run still intact
    const old = await getRunDetail(h.ctx, dev, state.brokenRun!);
    expect(old.readiness.readiness).toBe("BLOCKED");
    for (const c of homeChanged) await reviewComparison(h.ctx, qa, c.comparison!.id, { action: "APPROVE", reason: "Intentional summer banner copy" });
    const after = await getRunDetail(h.ctx, dev, rerun.id);
    expect(after.readiness.readiness).toBe("READY");
    state.rerun = rerun.id;
    state.promotable = homeChanged.map((c) => c.comparison!.id).join(",");
  });

  it("explicit promotion creates immutable v2; stale/concurrent promotion is rejected", async () => {
    const qa = await h.as("qa@visualguard.local");
    const dev = await h.as("dev@visualguard.local");
    const ids = state.promotable!.split(",");
    await expectStatus(promoteBaseline(h.ctx, dev, h.seed.projectId, { runId: state.rerun, comparisonIds: ids, reason: "x", expectedActiveVersionId: state.v1 }), 403);
    // Unapproved/blocked result from the broken run cannot be promoted
    await expectStatus(promoteBaseline(h.ctx, qa, h.seed.projectId, { runId: state.brokenRun, comparisonIds: [state.overlapComparison], reason: "x", expectedActiveVersionId: state.v1 }), 409);
    const v2 = await promoteBaseline(h.ctx, qa, h.seed.projectId, { runId: state.rerun, comparisonIds: ids, reason: "Approved summer banner", expectedActiveVersionId: state.v1 });
    expect(v2.version.version).toBe(2);
    expect(v2.itemCount).toBe(9);
    await expectStatus(promoteBaseline(h.ctx, qa, h.seed.projectId, { runId: state.rerun, comparisonIds: ids, reason: "again", expectedActiveVersionId: state.v1 }), 409);
    const items1 = await h.ctx.db.select().from(s.baselineItems).where(eq(s.baselineItems.baselineVersionId, state.v1!));
    expect(items1).toHaveLength(9); // old version untouched
    const project = await h.ctx.db.query.projects.findFirst({ where: eq(s.projects.id, h.seed.projectId) });
    expect(project!.activeBaselineVersionId).toBe(v2.version.id);
    // revert pointer (audited), then restore
    await activateBaselineVersion(h.ctx, qa, h.seed.projectId, { versionId: state.v1, reason: "Check revert", expectedActiveVersionId: v2.version.id });
    await activateBaselineVersion(h.ctx, qa, h.seed.projectId, { versionId: v2.version.id, reason: "Restore", expectedActiveVersionId: state.v1 });
    state.v2 = v2.version.id;
    const audits = await h.ctx.db.select().from(s.auditEvents).where(eq(s.auditEvents.projectId, h.seed.projectId));
    expect(audits.some((a) => a.action === "baseline.promote")).toBe(true);
    expect(audits.filter((a) => a.action === "baseline.activate")).toHaveLength(2);
  });

  it("a comparison against v2 with the intentional variant shows no change", async () => {
    const pm = await h.as("pm@visualguard.local");
    const run = await createRun(h.ctx, pm, h.seed.projectId, { kind: "COMPARISON", environmentId: h.seed.environmentId, releaseLabel: "post-promote" });
    await h.drain();
    const d = await getRunDetail(h.ctx, pm, run.id);
    expect(d.cells.every((c) => c.comparison?.diffState === "NO_CHANGE")).toBe(true);
    expect(d.readiness.readiness).toBe("READY");
  });

  it("report and CSV match the database", async () => {
    const pm = await h.as("pm@visualguard.local");
    const r = await getRunReport(h.ctx, pm, state.brokenRun!);
    const cmps = await h.ctx.db.select().from(s.comparisons).where(eq(s.comparisons.runId, state.brokenRun!));
    const fs = await h.ctx.db.select().from(s.findings).where(eq(s.findings.runId, state.brokenRun!));
    expect(r.rows).toHaveLength(9);
    for (const row of r.rows) {
      const c = cmps.find((x) => x.id === row.comparisonId)!;
      expect(row.diffState).toBe(c.diffState);
      expect(row.changedPixels).toBe(c.changedPixels);
    }
    expect(r.rows.flatMap((x) => x.findings)).toHaveLength(fs.length);
    const csv = reportToCsv(r);
    expect(csv.trim().split("\n").length).toBe(1 + r.rows.reduce((n, x) => n + Math.max(1, x.findings.length), 0));
    const share = await createShareLink(h.ctx, pm, state.brokenRun!, { expiresInHours: 1 });
    const shared = await getSharedReport(h.ctx, share.url.split("/").pop()!);
    expect(shared?.report.rows).toHaveLength(9);
    expect(shared?.report.run.notes).toBeNull(); // internal notes are not shared
    expect(await getSharedReport(h.ctx, "not-a-real-token")).toBeNull();
  });

  it("new device without baseline → NO_BASELINE; changed capture settings → INCOMPATIBLE (never a pass)", async () => {
    const pm = await h.as("pm@visualguard.local");
    const dev = await upsertDevice(h.ctx, pm, h.seed.projectId, { key: "wide", name: "Wide", width: 1280, height: 800, enabled: true });
    const homeId = (await getProjectDetail(h.ctx, pm, h.seed.projectId)).pages.find((p) => p.routeKey === "/")!.id;
    const run = await createRun(h.ctx, pm, h.seed.projectId, { kind: "COMPARISON", environmentId: h.seed.environmentId, pageIds: [homeId], deviceIds: [dev!.id] });
    await h.drain();
    let d = await getRunDetail(h.ctx, pm, run.id);
    expect(d.cells[0]!.comparison!.diffState).toBe("NO_BASELINE");
    expect(d.readiness.readiness).toBe("INCOMPLETE");

    const detail = await getProjectDetail(h.ctx, pm, h.seed.projectId);
    await updateCaptureSettings(h.ctx, pm, h.seed.projectId, { ...detail.profile.settings, lazyScroll: false });
    const desktop = detail.devices.find((x) => x.key === "desktop")!;
    const run2 = await createRun(h.ctx, pm, h.seed.projectId, { kind: "COMPARISON", environmentId: h.seed.environmentId, pageIds: [homeId], deviceIds: [desktop.id] });
    await h.drain();
    d = await getRunDetail(h.ctx, pm, run2.id);
    expect(d.cells[0]!.comparison!.diffState).toBe("INCOMPATIBLE");
    expect(d.cells[0]!.comparison!.reason).toContain("capture");
    expect(d.readiness.readiness).toBe("INCOMPLETE");
    await updateCaptureSettings(h.ctx, pm, h.seed.projectId, { ...detail.profile.settings, lazyScroll: true });
  });

  it("cancellation stops queued captures; duplicate deliveries are idempotent", async () => {
    const pm = await h.as("pm@visualguard.local");
    const run = await createRun(h.ctx, pm, h.seed.projectId, { kind: "COMPARISON", environmentId: h.seed.environmentId });
    await cancelRun(h.ctx, pm, run.id);
    const processed = await h.drain();
    expect(processed).toHaveLength(0);
    const d = await getRunDetail(h.ctx, pm, run.id);
    expect(d.run.status).toBe("CANCELED");
    expect(d.cells.every((c) => c.job.status === "CANCELED")).toBe(true);
    expect(d.readiness.readiness).toBe("INCOMPLETE");

    const run2 = await createRun(h.ctx, pm, h.seed.projectId, { kind: "BASELINE", environmentId: h.seed.environmentId, pageIds: [d.snapshot.pages[0]!.id], deviceIds: [d.snapshot.devices[0]!.id] });
    const job = (await h.ctx.db.select().from(s.captureJobs).where(eq(s.captureJobs.runId, run2.id)))[0]!;
    const [first, second] = await Promise.all([processCaptureJob(h.deps, job.id), processCaptureJob(h.deps, job.id)]);
    expect([first, second].sort()).toEqual(["skipped", "succeeded"]);
    expect(await processCaptureJob(h.deps, job.id)).toBe("skipped");
    const arts = await h.ctx.db.select().from(s.screenshotArtifacts).where(and(eq(s.screenshotArtifacts.captureJobId, job.id), eq(s.screenshotArtifacts.kind, "SCREENSHOT")));
    expect(arts).toHaveLength(1);
    await h.drain();
  });
});
