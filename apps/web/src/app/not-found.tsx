import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <div className="text-sm font-bold uppercase tracking-widest text-brand">404</div>
      <h1 className="mt-2 text-2xl font-bold">Not found</h1>
      <p className="mt-1 max-w-md text-sm text-muted">This page does not exist, or you do not have access to it.</p>
      <Link href="/" className="mt-6 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">Back to overview</Link>
    </div>
  );
}
