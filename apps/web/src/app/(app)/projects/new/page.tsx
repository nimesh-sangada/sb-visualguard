import { forbidden } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { CreateProjectForm } from "@/components/client/CreateProjectForm";
import { requireActor } from "@/server/page-auth";

export const metadata = { title: "New project" };

export default async function NewProjectPage() {
  const actor = await requireActor();
  if (!(actor.orgRole === "SUPER_ADMIN" || actor.canCreateProjects)) forbidden();
  return (
    <>
      <PageHeader crumbs={[{ label: "Projects", href: "/projects" }, { label: "New" }]} title="Create project" subtitle="Configure once, reuse for every release." />
      <CreateProjectForm />
    </>
  );
}
