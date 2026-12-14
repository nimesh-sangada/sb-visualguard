import { AcceptInviteForm } from "@/components/client/AuthForms";

export const metadata = { title: "Accept invitation" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand text-sm font-black text-white">SB</span>
          <span className="text-lg font-bold">VisualGuard</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Accept your invitation</h1>
        <p className="mb-6 mt-1 text-sm text-muted">Set a password to activate your account. The link works once and expires after 7 days.</p>
        <AcceptInviteForm token={token} />
      </div>
    </div>
  );
}
