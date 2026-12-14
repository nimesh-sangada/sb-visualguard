"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "./api";

type Progress = { status: string; total: number; counts: Record<string, number> };
export type DriveConfig = { url: string; runId: string; exp: number; sig: string };

/** Parallel capture-step calls while the page is open (each call runs in its own function instance). */
const DRIVE_LANES = 2;

/**
 * Polls persisted progress and refreshes server data when it changes.
 * In "page" capture mode (Netlify) it also drives the capture function: there is no always-on worker,
 * so captures only advance while this page is open.
 */
export function RunLive({ runId, initial, drive }: { runId: string; initial: Progress; drive?: DriveConfig }) {
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [driveError, setDriveError] = useState<string | null>(null);
  const last = useRef(JSON.stringify(initial));
  // Keep the first token: server refreshes re-render this component with a new token each time,
  // and restarting the lanes on every refresh would multiply concurrent capture calls.
  const driveRef = useRef(drive);
  const driving = !!drive;
  const active = p.status !== "COMPLETED" && p.status !== "CANCELED";

  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => {
      try {
        const next = await apiFetch<Progress>(`/api/runs/${runId}?view=progress`);
        setP(next);
        const k = JSON.stringify(next);
        if (k !== last.current) {
          last.current = k;
          router.refresh();
        }
      } catch {
        /* transient; keep polling */
      }
    }, 2000);
    return () => clearInterval(t);
  }, [runId, active, router]);

  useEffect(() => {
    const cfg = driveRef.current;
    if (!cfg || !driving || !active) return;
    let stopped = false;
    const lane = async (n: number) => {
      // Stagger lanes so they do not cold-start at the same instant.
      await sleep(n * 1500);
      let failures = 0;
      while (!stopped) {
        try {
          const res = await fetch(cfg.url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ runId: cfg.runId, exp: cfg.exp, sig: cfg.sig }),
            cache: "no-store",
          });
          if (res.status === 403) {
            setDriveError("The capture session expired. Reload this page to continue.");
            return;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const out = (await res.json()) as { processed: number; remaining: number; retryAfterMs?: number };
          failures = 0;
          setDriveError(null);
          if (out.remaining === 0) return;
          if (out.retryAfterMs) {
            setDriveError("A capture hit a temporary error and will be retried. Keep this page open.");
            await sleep(out.retryAfterMs);
            continue;
          }
          // Work exists but is running elsewhere (another lane/tab) — check back shortly.
          if (out.processed === 0) await sleep(4000);
        } catch {
          failures++;
          if (failures >= 3) setDriveError("Captures are retrying after a temporary error. Keep this page open.");
          await sleep(Math.min(30_000, 3000 * failures));
        }
      }
    };
    for (let i = 0; i < DRIVE_LANES; i++) void lane(i);
    return () => {
      stopped = true;
    };
  }, [driving, active]);

  const done = (p.counts.SUCCEEDED ?? 0) + (p.counts.FAILED ?? 0) + (p.counts.CANCELED ?? 0);
  const pct = p.total ? Math.round((done / p.total) * 100) : 0;
  if (!active) return null;
  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50 px-5 py-4" role="status" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-sky-900">Capturing… {done} of {p.total} finished</span>
        <span className="flex flex-wrap gap-3 text-xs text-sky-900/80">
          <span>Queued {p.counts.QUEUED ?? 0}</span>
          <span>Running {p.counts.RUNNING ?? 0}</span>
          <span>Captured {p.counts.SUCCEEDED ?? 0}</span>
          <span className={p.counts.FAILED ? "font-semibold text-red-700" : ""}>Failed {p.counts.FAILED ?? 0}</span>
        </span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-sky-100" aria-hidden>
        <div className="h-full rounded-full bg-sky-600 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-sky-900/70">
        {drive ? <strong className="font-semibold">Keep this page open — captures run only while it is open. </strong> : null}
        A failed capture is never treated as “no change”. This page refreshes automatically.
      </p>
      {driveError ? <p className="mt-1 text-xs font-semibold text-amber-800">{driveError}</p> : null}
    </div>
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
