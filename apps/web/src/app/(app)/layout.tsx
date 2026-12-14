import { AppShell, type SearchItem } from "@/components/client/AppShell";
import { getCtx } from "@/server/ctx";
import { requireActor } from "@/server/page-auth";
import { orgInfo } from "@/server/services/admin";
import { listProjects } from "@/server/services/projects";
import { asc, inArray } from "drizzle-orm";
import { s } from "@sbvg/db";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const ctx = getCtx();
  const [org, projects] = await Promise.all([orgInfo(ctx, actor), listProjects(ctx, actor)]);
  const memberIds = projects.filter((p) => p.role).map((p) => p.id);
  const pages = memberIds.length ? await ctx.db.select().from(s.pages).where(inArray(s.pages.projectId, memberIds)).orderBy(asc(s.pages.sort)) : [];
  const search: SearchItem[] = [
    ...projects.map((p) => ({ label: p.name, hint: p.clientName, href: `/projects/${p.id}` })),
    ...pages.map((pg) => ({ label: `${pg.name} ${pg.routeKey}`, hint: projects.find((p) => p.id === pg.projectId)?.name ?? "", href: `/projects/${pg.projectId}/settings?tab=pages` })),
    { label: "Review inbox", hint: "Navigation", href: "/reviews" },
    { label: "Audit history", hint: "Navigation", href: "/audit" },
  ];
  return (
    <AppShell user={{ name: actor.name, email: actor.email, orgName: org?.name ?? "", orgRole: actor.orgRole }} search={search}>
      {children}
    </AppShell>
  );
}
