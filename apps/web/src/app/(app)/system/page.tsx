import { Server } from "lucide-react";
import { Callout, Card, CardHeader, EmptyState, fmtBytes, fmtDate, PageHeader, Stat, Table, td, th } from "@/components/ui";
import { Chip } from "@/components/status";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { systemHealth } from "@/server/services/admin";

export const metadata = { title: "Workers & storage" };
export const dynamic = "force-dynamic";

export default async function SystemPage() {
  const actor = await requireActor();
  const h = await pageGuard(systemHealth(getCtx(), actor));
  const online = h.workers.filter((w) => w.online);
  const netlify = h.deployTarget === "netlify";
  return (
    <>
      <PageHeader title="Workers & storage" subtitle="Capture worker heartbeats, queue backlog and artifact storage usage." />
      {h.fixtureMode ? <Callout tone="demo" className="mb-5" title="Development fixture mode">ALLOW_LOCAL_FIXTURE is enabled. This must never be enabled in production; the app refuses to start with it in production mode.</Callout> : null}
      {netlify ? (
        <Callout tone="info" className="mb-5" title="Netlify mode — captures run inside Netlify Functions">
          There is no always-on worker. Queued captures are processed by the <code>capture-step</code> function while someone has the run page open. If a run shows queued captures, open it and keep the tab open until it finishes.
        </Callout>
      ) : online.length === 0 ? (
        <Callout tone="danger" className="mb-5" title="No capture worker online">Runs will stay queued until a worker connects. Start one with <code>pnpm dev:worker</code>.</Callout>
      ) : null}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {netlify ? (
          <Stat label="Capture runtime" value="Functions" hint={`browser: ${h.captureBrowser}`} />
        ) : (
          <Stat label="Workers online" value={online.length} tone={online.length ? "ok" : "danger"} />
        )}
        <Stat label="Queued captures" value={h.queue.queued} hint={`${h.queue.running} running${h.queue.oldestQueuedAt ? ` · oldest ${fmtDate(h.queue.oldestQueuedAt)}` : ""}`} />
        <Stat label="Captures (24h)" value={(h.jobs24h.SUCCEEDED ?? 0) + (h.jobs24h.FAILED ?? 0)} hint={`${h.jobs24h.FAILED ?? 0} failed · ${(h.jobs24h.QUEUED ?? 0) + (h.jobs24h.RUNNING ?? 0)} in flight`} />
        <Stat label="Storage" value={fmtBytes(h.storage.reduce((n, x) => n + x.bytes, 0))} hint={`driver: ${h.storageDriver}`} />
      </div>
      <Card className="mb-6">
        <CardHeader title={netlify ? "Capture function activity" : "Workers"} subtitle={netlify ? "Updated each time the capture function runs." : undefined} />
        {h.workers.length === 0 ? <EmptyState icon={<Server className="h-5 w-5" />} title={netlify ? "The capture function has not run yet" : "No worker has reported yet"} /> : (
          <Table>
            <thead><tr><th className={th}>Worker</th><th className={th}>Status</th><th className={th}>Browser</th><th className={th}>Concurrency</th><th className={th}>Active</th><th className={th}>Last seen</th></tr></thead>
            <tbody>
              {h.workers.map((w) => (
                <tr key={w.workerId}>
                  <td className={`${td} font-mono text-xs`}>{w.workerId}</td>
                  <td className={td}>{w.online ? <Chip tone="green">Online</Chip> : <Chip tone="gray">Stale</Chip>}</td>
                  <td className={td}>{w.browserVersion ?? "—"}</td>
                  <td className={td}>{w.concurrency}</td>
                  <td className={td}>{w.activeJobs}</td>
                  <td className={`${td} text-muted`}>{fmtDate(w.lastSeenAt)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Artifact storage by project" subtitle="Non-baseline screenshots expire after the retention period; baseline evidence is kept until archived." />
        <Table>
          <thead><tr><th className={th}>Project</th><th className={th}>Artifacts</th><th className={th}>Retained as baseline</th><th className={th}>Size</th></tr></thead>
          <tbody>
            {h.storage.map((x) => (
              <tr key={x.projectId}><td className={td}>{x.name}</td><td className={td}>{x.count}</td><td className={td}>{x.baselineRetained}</td><td className={td}>{fmtBytes(x.bytes)}</td></tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
