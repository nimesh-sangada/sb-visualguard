"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
      <h2 className="text-base font-semibold">Something went wrong</h2>
      <p className="mt-1">The page could not be loaded. {error.digest ? `Reference: ${error.digest}` : null}</p>
      <button onClick={reset} className="mt-4 rounded-lg bg-white px-3 py-1.5 font-semibold ring-1 ring-red-200">Try again</button>
    </div>
  );
}
