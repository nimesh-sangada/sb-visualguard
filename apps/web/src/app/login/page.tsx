import { redirect } from "next/navigation";
import { ShieldCheck, ScanEye, GitCompareArrows } from "lucide-react";
import { LoginForm } from "@/components/client/AuthForms";
import Link from "next/link";
import { getCtx } from "@/server/ctx";
import { currentActor } from "@/server/http";
import { setupState } from "@/server/services/setup";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ invited?: string; setup?: string }> }) {
  if (await currentActor()) redirect("/");
  const sp = await searchParams;
  const firstRun = (await setupState(getCtx())) !== "done";
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-navy p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand/25 blur-3xl" aria-hidden />
        <div className="absolute -bottom-32 left-10 h-80 w-80 rounded-full bg-sky-500/10 blur-3xl" aria-hidden />
        <div className="relative flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand text-sm font-black">SB</span>
          <span className="text-lg font-bold">VisualGuard</span>
        </div>
        <div className="relative mt-auto max-w-lg">
          <h1 className="text-4xl font-bold leading-tight tracking-tight">Catch visual bugs before your clients do.</h1>
          <p className="mt-4 text-white/70">Approved baselines, real browser captures, pixel and layout evidence, and an auditable review workflow for every release.</p>
          <ul className="mt-8 space-y-3 text-sm text-white/80">
            <li className="flex gap-3"><ScanEye className="h-5 w-5 text-brand" aria-hidden /> Real Chromium captures at desktop, tablet and mobile viewports</li>
            <li className="flex gap-3"><GitCompareArrows className="h-5 w-5 text-brand" aria-hidden /> Pixel diffs plus DOM-backed overlap and missing-element checks</li>
            <li className="flex gap-3"><ShieldCheck className="h-5 w-5 text-brand" aria-hidden /> Explicit approvals, immutable baselines and a full audit trail</li>
          </ul>
        </div>
      </div>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand text-sm font-black text-white">SB</span>
            <span className="text-lg font-bold">VisualGuard</span>
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Sign in</h2>
          <p className="mb-6 mt-1 text-sm text-muted">Access is invite-only. Ask your Super Admin for an invitation.</p>
          {firstRun ? (
            <p className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
              No accounts exist yet. <Link className="font-semibold underline" href="/setup">Run first-time setup</Link> to create the Super Admin.
            </p>
          ) : null}
          {sp.setup ? <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Setup complete. Sign in with the account you just created.</p> : null}
          {sp.invited ? <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Account activated. Sign in with your new password.</p> : null}
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
