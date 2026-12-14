import { Card, CardHeader, fmtDate, PageHeader, Table, td, th } from "@/components/ui";
import { Chip } from "@/components/status";
import { InviteForm } from "@/components/client/ConfigForms";
import { getCtx } from "@/server/ctx";
import { requireActor } from "@/server/page-auth";
import { orgInfo } from "@/server/services/admin";
import { orgUsers } from "@/server/services/projects";

export const metadata = { title: "Settings" };

export default async function OrgSettingsPage() {
  const actor = await requireActor();
  const ctx = getCtx();
  const [org, users] = await Promise.all([orgInfo(ctx, actor), orgUsers(ctx, actor)]);
  const isSuper = actor.orgRole === "SUPER_ADMIN";
  return (
    <>
      <PageHeader title="Settings" subtitle={org?.name} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="People" subtitle="Organization membership. Project access is granted per project." />
            <Table>
              <thead><tr><th className={th}>Name</th><th className={th}>Email</th><th className={th}>Org role</th><th className={th}>Last sign-in</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className={td}>{u.name}</td><td className={td}>{u.email}</td>
                    <td className={td}><Chip tone={u.role === "SUPER_ADMIN" ? "red" : "gray"}>{u.role === "SUPER_ADMIN" ? "Super Admin" : u.canCreateProjects ? "Member · PM" : "Member"}</Chip></td>
                    <td className={`${td} text-muted`}>{fmtDate(u.lastLoginAt)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {isSuper ? <div className="border-t border-line p-5"><InviteForm /></div> : null}
          </Card>
        </div>
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Organization limits" />
            <dl className="space-y-2 p-5 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Brand</dt><dd className="flex items-center gap-2">{org?.brandName}<span className="inline-block h-4 w-4 rounded" style={{ background: org?.brandColor }} aria-label={`Brand colour ${org?.brandColor}`} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Pages per project</dt><dd>{org?.maxPagesPerProject}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Daily capture quota</dt><dd>{org?.dailyCaptureQuota}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Worker concurrency</dt><dd>{org?.maxConcurrency}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Screenshot retention</dt><dd>{org?.retentionDays} days (non-baseline)</dd></div>
            </dl>
            <p className="border-t border-line px-5 py-3 text-xs text-muted">Branding and limit editing UI is pending; values are stored per organization.</p>
          </Card>
          <Card>
            <CardHeader title="Integrations" />
            <ul className="space-y-2 p-5 text-sm text-muted">
              <li>AI explanations — off (optional provider interface, Phase 3). The core never needs a paid AI API.</li>
              <li>Email / Google Chat notifications — Phase 2 (development logs only).</li>
              <li>GitHub / CI release gate & signed deploy webhook — Phase 2.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
