import { forbidden } from "next/navigation";
import { eq } from "drizzle-orm";
import { projectCan } from "@sbvg/contracts";
import { s } from "@sbvg/db";
import { PageHeader } from "@/components/ui";
import { RunSetupForm } from "@/components/client/RunSetupForm";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { getProjectDetail } from "@/server/services/projects";

export const metadata = { title: "Run setup" };

export default async function RunSetupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ kind?: string }> }) {
  const { id } = await params;
  const kind = (await searchParams).kind === "BASELINE" ? "BASELINE" : "COMPARISON";
  const actor = await requireActor();
  const ctx = getCtx();
  const d = await pageGuard(getProjectDetail(ctx, actor, id));
  if (!projectCan(d.role, "run.create")) forbidden();
  let baseline = null;
  if (d.project.activeBaselineVersionId) {
    const v = await ctx.db.query.baselineVersions.findFirst({ where: eq(s.baselineVersions.id, d.project.activeBaselineVersionId) });
    const items = await ctx.db.select({ id: s.baselineItems.id }).from(s.baselineItems).where(eq(s.baselineItems.baselineVersionId, d.project.activeBaselineVersionId));
    const srcRun = v?.sourceRunId ? await ctx.db.query.testRuns.findFirst({ where: eq(s.testRuns.id, v.sourceRunId) }) : null;
    const srcEnv = srcRun ? d.environments.find((e) => e.id === srcRun.environmentId) : null;
    baseline = v ? { id: v.id, version: v.version, items: items.length, environment: srcEnv?.name ?? null } : null;
  }
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Projects", href: "/projects" }, { label: d.project.name, href: `/projects/${id}` }, { label: kind === "BASELINE" ? "Capture baseline" : "Run comparison" }]}
        title={kind === "BASELINE" ? "Capture baseline" : "Run comparison"}
        subtitle={kind === "BASELINE" ? "Capture the approved version before the website is updated." : "Capture the updated website and compare it with the approved baseline."}
      />
      <RunSetupForm
        projectId={id}
        kind={kind}
        environments={d.environments.map((e) => ({ id: e.id, label: e.name, hint: e.baseUrl, kind: e.kind }))}
        pages={d.pages.filter((p) => p.enabled).map((p) => ({ id: p.id, label: p.name, hint: p.routeKey }))}
        devices={d.devices.filter((x) => x.enabled).map((x) => ({ id: x.id, label: x.name, hint: `${x.width}×${x.height}` }))}
        baseline={baseline}
        masksCount={d.masks.filter((m) => m.enabled).length}
        requiredCount={d.required.filter((r) => r.enabled).length}
        captureMode={d.profile.settings.captureMode}
      />
    </>
  );
}
