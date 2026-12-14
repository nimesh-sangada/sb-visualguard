import Link from "next/link";

export default function Forbidden() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <div className="text-sm font-bold uppercase tracking-widest text-brand">403</div>
      <h1 className="mt-2 text-2xl font-bold">Not allowed</h1>
      <p className="mt-1 max-w-md text-sm text-muted">Your role does not permit this action. Ask a Project Admin if you need access.</p>
      <Link href="/" className="mt-6 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">Back to overview</Link>
    </div>
  );
}
