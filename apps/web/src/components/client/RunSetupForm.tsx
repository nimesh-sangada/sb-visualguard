"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, GitCompareArrows, Loader2 } from "lucide-react";
import { btnClass, Card, CardHeader, Field, inputClass } from "../ui";
import { apiFetch } from "./api";

interface Opt { id: string; label: string; hint?: string }

export function RunSetupForm(props: {
  projectId: string;
  kind: "BASELINE" | "COMPARISON";
  environments: (Opt & { kind: string })[];
  pages: Opt[];
  devices: Opt[];
  baseline: { id: string; version: number; items: number; environment: string | null } | null;
  masksCount: number;
  requiredCount: number;
  captureMode: string;
}) {
  const router = useRouter();
  const [env, setEnv] = useState(props.environments[0]?.id ?? "");
  const [pages, setPages] = useState<string[]>(props.pages.map((p) => p.id));
  const [devices, setDevices] = useState<string[]>(props.devices.map((d) => d.id));
  const [releaseLabel, setLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [commitId, setCommit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = pages.length * devices.length;
  const isCmp = props.kind === "COMPARISON";
  const selectedEnv = props.environments.find((e) => e.id === env);
  const crossEnv = isCmp && props.baseline?.environment && selectedEnv && props.baseline.environment !== selectedEnv.label;

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const path = isCmp ? `/api/projects/${props.projectId}/runs` : `/api/projects/${props.projectId}/baselines/capture`;
      const res = await apiFetch<{ run: { id: string } }>(path, {
        body: {
          environmentId: env,
          pageIds: pages,
          deviceIds: devices,
          releaseLabel: releaseLabel || undefined,
          notes: notes || undefined,
          commitId: commitId || undefined,
          baselineVersionId: isCmp ? props.baseline?.id : undefined,
        },
      });
      router.push(`/runs/${res.run.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Environment" subtitle={isCmp ? "Compare the same environment before/after, or UAT against the approved production baseline." : "Capture the approved, existing version of the website."} />
          <div className="grid gap-2 p-5 sm:grid-cols-2">
            {props.environments.map((e) => (
              <label key={e.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${env === e.id ? "border-brand bg-brand-50" : "border-line"}`}>
                <input type="radio" name="env" className="mt-0.5 accent-[var(--color-brand)]" checked={env === e.id} onChange={() => setEnv(e.id)} />
                <span className="min-w-0">
                  <span className="block font-semibold">{e.label}</span>
                  <span className="block truncate text-xs text-muted">{e.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {crossEnv ? <p className="px-5 pb-4 text-xs text-amber-800">Cross-environment comparison: pages are matched by route key against a baseline captured on “{props.baseline!.environment}”.</p> : null}
        </Card>

        <Card>
          <CardHeader title="Pages" subtitle={`${pages.length} of ${props.pages.length} selected`} actions={<button className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setPages(pages.length === props.pages.length ? [] : props.pages.map((p) => p.id))}>{pages.length === props.pages.length ? "Clear" : "Select all"}</button>} />
          <div className="grid gap-2 p-5 sm:grid-cols-2">
            {props.pages.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-line p-3 text-sm hover:bg-gray-50">
                <input type="checkbox" className="accent-[var(--color-brand)]" checked={pages.includes(p.id)} onChange={() => toggle(pages, setPages, p.id)} />
                <span className="font-mono text-xs">{p.hint}</span>
                <span className="truncate text-muted">{p.label}</span>
              </label>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Device profiles" subtitle="Chromium responsive viewports at device scale factor 1" />
          <div className="grid gap-2 p-5 sm:grid-cols-3">
            {props.devices.map((d) => (
              <label key={d.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-line p-3 text-sm hover:bg-gray-50">
                <input type="checkbox" className="accent-[var(--color-brand)]" checked={devices.includes(d.id)} onChange={() => toggle(devices, setDevices, d.id)} />
                <span className="font-semibold">{d.label}</span>
                <span className="text-xs text-muted">{d.hint}</span>
              </label>
            ))}
          </div>
        </Card>

        {isCmp ? (
          <Card>
            <CardHeader title="Release details" subtitle="Recorded with the run and shown in reports." />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Release label" htmlFor="rl">
                <input id="rl" className={inputClass} value={releaseLabel} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Theme update 2.4 / WP 6.9" />
              </Field>
              <Field label="Commit or change ID (optional)" htmlFor="cid">
                <input id="cid" className={inputClass} value={commitId} onChange={(e) => setCommit(e.target.value)} placeholder="Not required for FTP / WordPress updates" />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Change notes" htmlFor="notes">
                  <textarea id="notes" rows={3} className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What changed in this release?" />
                </Field>
              </div>
            </div>
          </Card>
        ) : null}
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            {isCmp ? <GitCompareArrows className="h-4 w-4 text-brand" /> : <Camera className="h-4 w-4 text-brand" />} Summary
          </div>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted">Captures</dt><dd className="text-lg font-bold tabular-nums" data-testid="capture-count">{count}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Workload</dt><dd>{pages.length} page(s) × {devices.length} device(s)</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Mode</dt><dd>{props.captureMode === "fullPage" ? "Full page" : "Viewport"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Mask rules</dt><dd>{props.masksCount}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted">Required elements</dt><dd>{props.requiredCount}</dd></div>
            {isCmp ? (
              <div className="flex justify-between gap-2"><dt className="text-muted">Baseline</dt><dd className="font-semibold">{props.baseline ? `v${props.baseline.version} (${props.baseline.items} items)` : "None"}</dd></div>
            ) : null}
          </dl>
          {isCmp && !props.baseline ? <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Approve a baseline before running a comparison.</p> : null}
          {!isCmp ? <p className="mt-4 text-xs text-muted">Results become candidate captures. Nothing is compared until a reviewer explicitly approves them as a baseline.</p> : null}
          {error ? <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
          <button data-testid="start-run" className={`${btnClass("primary", "lg")} mt-5 w-full`} disabled={busy || !count || !env || (isCmp && !props.baseline)} onClick={submit}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {isCmp ? "Run comparison" : "Capture baseline"}
          </button>
        </Card>
      </aside>
    </div>
  );
}
