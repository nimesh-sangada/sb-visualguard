import { redirect } from "next/navigation";
import { SetupForm } from "@/components/client/AuthForms";
import { getCtx } from "@/server/ctx";
import { setupState } from "@/server/services/setup";

export const dynamic = "force-dynamic";
export const metadata = { title: "First-time setup" };

export default async function SetupPage() {
  const ctx = getCtx();
  const state = await setupState(ctx);
  if (state === "done") redirect("/login");
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6 py-12">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand text-sm font-black text-white">SB</span>
          <span className="text-lg font-bold">VisualGuard</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">First-time setup</h1>
        <p className="mb-6 mt-1 text-sm text-muted">Create your organization and the first Super Admin account. This page closes permanently once an account exists.</p>
        {state === "needs_token_config" ? (
          <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">Setup is locked</p>
            <p className="mt-1">Add an environment variable named <code>SETUP_TOKEN</code> (a random value of at least 16 characters) in your hosting settings, redeploy, then reload this page and enter that value.</p>
          </div>
        ) : (
          <SetupForm requireToken={!!ctx.env.SETUP_TOKEN} />
        )}
      </div>
    </div>
  );
}
