import Link from "next/link";
import { projectCan } from "@sbvg/contracts";
import { Card, CardHeader, cx, PageHeader, Table, td, th } from "@/components/ui";
import { Chip } from "@/components/status";
import { ProjectTabs } from "@/components/ProjectTabs";
import { ActionButton } from "@/components/client/ActionButton";
import { AddEnvironmentForm, AddPagesForm, CaptureSettingsForm, DeviceForm, MemberForm, RuleForm, ToggleDevice, TogglePage } from "@/components/client/ConfigForms";
import { fixtureAllowed } from "@sbvg/config";
import { getCtx } from "@/server/ctx";
import { pageGuard, requireActor } from "@/server/page-auth";
import { getProjectDetail, orgUsers } from "@/server/services/projects";

export const metadata = { title: "Configuration" };
const TABS = [
  ["pages", "Pages"],
  ["environments", "Environments"],
  ["devices", "Devices"],
  ["capture", "Capture & thresholds"],
  ["rules", "Masks & required elements"],
  ["members", "Members"],
  ["schedule", "Schedule"],
] as const;

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const tabParam = (await searchParams).tab;
  const tab = TABS.find((t) => t[0] === tabParam)?.[0] ?? "pages";
  const actor = await requireActor();
  const ctx = getCtx();
  const d = await pageGuard(getProjectDetail(ctx, actor, id));
  const canConfig = projectCan(d.role, "project.configure");
  const canMembers = projectCan(d.role, "project.manageMembers");
  const users = canMembers ? await orgUsers(ctx, actor) : [];
  const pageName = (pid: string | null) => (pid ? d.pages.find((p) => p.id === pid)?.routeKey ?? "?" : "All pages");

  return (
    <>
      <PageHeader crumbs={[{ label: "Projects", href: "/projects" }, { label: d.project.name, href: `/projects/${id}` }, { label: "Configuration" }]} title="Configuration" subtitle={canConfig ? "Changes are audited. Capture settings are versioned." : "Read-only — your role cannot change configuration."} />
      <ProjectTabs projectId={id} active="settings" />
      <div className="flex flex-col gap-6 lg:flex-row">
        <nav className="flex shrink-0 gap-1 overflow-x-auto lg:w-56 lg:flex-col" aria-label="Configuration sections">
          {TABS.map(([k, l]) => (
            <Link key={k} href={`?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={cx("whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium", tab === k ? "bg-white text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink")}>
              {l}
            </Link>
          ))}
        </nav>
        <div className="min-w-0 flex-1 space-y-6">
          {tab === "pages" && (
            <Card>
              <CardHeader title="Page inventory" subtitle="Pages are identified by route key and mapped onto each environment's base URL." />
              <Table>
                <thead><tr><th className={th}>Route</th><th className={th}>Name</th><th className={th}>Status</th>{canConfig ? <th className={th}></th> : null}</tr></thead>
                <tbody>
                  {d.pages.map((p) => (
                    <tr key={p.id}>
                      <td className={`${td} font-mono text-xs`}>{p.routeKey}</td>
                      <td className={td}>{p.name}</td>
                      <td className={td}>{p.enabled ? <Chip tone="green">Enabled</Chip> : <Chip tone="gray">Disabled</Chip>}</td>
                      {canConfig ? <td className={`${td} text-right`}><TogglePage projectId={id} pageId={p.id} enabled={p.enabled} /></td> : null}
                    </tr>
                  ))}
                </tbody>
              </Table>
              {canConfig ? <div className="border-t border-line p-5"><AddPagesForm projectId={id} /></div> : null}
            </Card>
          )}
          {tab === "environments" && (
            <Card>
              <CardHeader title="Environments & authorized origins" subtitle="The worker will only ever open these origins. No automatic scanning of unknown domains." />
              <Table>
                <thead><tr><th className={th}>Name</th><th className={th}>Type</th><th className={th}>Base URL</th></tr></thead>
                <tbody>
                  {d.environments.map((e) => (
                    <tr key={e.id}><td className={td}>{e.name}</td><td className={td}><Chip tone={e.kind === "LOCAL_FIXTURE" ? "amber" : "blue"}>{e.kind.replace("_", " ")}</Chip></td><td className={`${td} break-all font-mono text-xs`}>{e.baseUrl}</td></tr>
                  ))}
                </tbody>
              </Table>
              <div className="border-t border-line px-5 py-3 text-xs text-muted">Authorized origins: {d.domains.map((x) => x.origin).join(", ")}</div>
              {canConfig ? <div className="border-t border-line p-5"><AddEnvironmentForm projectId={id} allowFixture={fixtureAllowed(ctx.env)} /></div> : null}
            </Card>
          )}
          {tab === "devices" && (
            <Card>
              <CardHeader title="Device profiles" subtitle="Chromium responsive viewports (not physical devices). Device scale factor is fixed at 1." />
              <Table>
                <thead><tr><th className={th}>Name</th><th className={th}>Key</th><th className={th}>Viewport</th><th className={th}>Status</th>{canConfig ? <th className={th}></th> : null}</tr></thead>
                <tbody>
                  {d.devices.map((x) => (
                    <tr key={x.id}>
                      <td className={td}>{x.name}</td><td className={`${td} font-mono text-xs`}>{x.key}</td><td className={td}>{x.width}×{x.height} @{x.deviceScaleFactor}x</td>
                      <td className={td}>{x.enabled ? <Chip tone="green">Enabled</Chip> : <Chip tone="gray">Disabled</Chip>}</td>
                      {canConfig ? <td className={`${td} text-right`}><ToggleDevice projectId={id} device={x} /></td> : null}
                    </tr>
                  ))}
                </tbody>
              </Table>
              {canConfig ? <div className="border-t border-line p-5"><DeviceForm projectId={id} /></div> : null}
            </Card>
          )}
          {tab === "capture" && (
            <Card>
              <CardHeader title="Capture profile & comparison thresholds" subtitle={`Revision r${d.profile.revision}`} />
              <div className="p-5">
                {canConfig ? <CaptureSettingsForm projectId={id} settings={d.profile.settings} revision={d.profile.revision} /> : <pre className="overflow-x-auto rounded-lg bg-gray-50 p-3 text-xs">{JSON.stringify(d.profile.settings, null, 2)}</pre>}
              </div>
            </Card>
          )}
          {tab === "rules" && (
            <>
              <Card>
                <CardHeader title="Mask rules" subtitle="Approved dynamic regions (clocks, carousels). Masked pixels are excluded from the changed-pixel denominator and shown as hatched areas." />
                <Table>
                  <thead><tr><th className={th}>Selector</th><th className={th}>Reason</th><th className={th}>Scope</th><th className={th}>Status</th>{canConfig ? <th className={th}></th> : null}</tr></thead>
                  <tbody>
                    {d.masks.length === 0 ? <tr><td className={`${td} text-muted`} colSpan={5}>No masks. Nothing is hidden from comparison.</td></tr> : d.masks.map((m) => (
                      <tr key={m.id}>
                        <td className={`${td} font-mono text-xs`}>{m.selector}</td><td className={td}>{m.reason}</td><td className={td}>{pageName(m.pageId)}</td>
                        <td className={td}>{m.enabled ? <Chip tone="green">Active</Chip> : <Chip tone="gray">Disabled</Chip>}</td>
                        {canConfig ? <td className={`${td} text-right`}>{m.enabled ? <ActionButton size="sm" variant="danger" method="DELETE" endpoint={`/api/projects/${id}/masks/${m.id}`} confirm={{ title: "Disable mask?", text: "The region will be compared again in future runs." }} success="Mask disabled">Disable</ActionButton> : null}</td> : null}
                      </tr>
                    ))}
                  </tbody>
                </Table>
                {canConfig ? <div className="border-t border-line p-5"><RuleForm projectId={id} kind="masks" pages={d.pages} /></div> : null}
              </Card>
              <Card>
                <CardHeader title="Required elements" subtitle="If a required element disappears or is hidden, a critical finding blocks the release." />
                <Table>
                  <thead><tr><th className={th}>Selector</th><th className={th}>Description</th><th className={th}>Scope</th><th className={th}>Status</th>{canConfig ? <th className={th}></th> : null}</tr></thead>
                  <tbody>
                    {d.required.map((r) => (
                      <tr key={r.id}>
                        <td className={`${td} font-mono text-xs`}>{r.selector}</td><td className={td}>{r.description}</td><td className={td}>{pageName(r.pageId)}</td>
                        <td className={td}>{r.enabled ? <Chip tone="green">Active</Chip> : <Chip tone="gray">Disabled</Chip>}</td>
                        {canConfig ? <td className={`${td} text-right`}>{r.enabled ? <ActionButton size="sm" variant="danger" method="DELETE" endpoint={`/api/projects/${id}/required/${r.id}`} confirm={{ title: "Disable rule?", text: "Missing elements matching this selector will no longer block releases." }} success="Rule disabled">Disable</ActionButton> : null}</td> : null}
                      </tr>
                    ))}
                  </tbody>
                </Table>
                {canConfig ? <div className="border-t border-line p-5"><RuleForm projectId={id} kind="required" pages={d.pages} /></div> : null}
              </Card>
            </>
          )}
          {tab === "members" && (
            <Card>
              <CardHeader title="Members" subtitle="Roles are enforced server-side on every request. Developers cannot approve their own work when separation of duties is on." />
              <Table>
                <thead><tr><th className={th}>Name</th><th className={th}>Email</th><th className={th}>Role</th>{canMembers ? <th className={th}></th> : null}</tr></thead>
                <tbody>
                  {d.members.map((m) => (
                    <tr key={m.id}>
                      <td className={td}>{m.name}</td><td className={td}>{m.email}</td><td className={td}><Chip tone="blue">{m.role.replace("_", " ")}</Chip></td>
                      {canMembers ? <td className={`${td} text-right`}><ActionButton size="sm" variant="danger" method="DELETE" endpoint={`/api/projects/${id}/members/${m.userId}`} confirm={{ title: `Remove ${m.name}?`, text: "They will lose access to this project immediately." }} success="Member removed">Remove</ActionButton></td> : null}
                    </tr>
                  ))}
                </tbody>
              </Table>
              <div className="border-t border-line px-5 py-3 text-sm">
                Separation of duties: <strong>{d.project.requireSeparateReviewer ? "On" : "Off"}</strong>
                {canConfig ? <span className="ml-3"><ActionButton size="sm" method="PATCH" endpoint={`/api/projects/${id}`} body={{ requireSeparateReviewer: !d.project.requireSeparateReviewer }} success="Updated">{d.project.requireSeparateReviewer ? "Turn off" : "Turn on"}</ActionButton></span> : null}
              </div>
              {canMembers ? <div className="border-t border-line p-5"><MemberForm projectId={id} users={users.filter((u) => !d.members.some((m) => m.userId === u.id))} /></div> : null}
            </Card>
          )}
          {tab === "schedule" && (
            <Card>
              <CardHeader title="Schedules" subtitle="Phase 2" />
              <p className="p-5 text-sm text-muted">Scheduled runs (timezone-aware, no overlap, bounded concurrency), deploy webhooks and CI release gates are planned for Phase 2 and are not available yet. Use manual runs from the project page.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
