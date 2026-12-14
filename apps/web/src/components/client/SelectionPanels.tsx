"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { btnClass, Card, CardHeader, inputClass } from "../ui";
import { apiFetch } from "./api";
import { useToast } from "./Toast";

export interface SelectableItem {
  id: string;
  label: string;
  sub?: string;
  eligible: boolean;
  reason?: string;
}

/**
 * Shared selection + reason + submit panel used for baseline approval (BASELINE runs) and
 * explicit promotion (COMPARISON runs). Sends the expected active version for optimistic concurrency.
 */
export function SelectionPanel({
  title,
  subtitle,
  endpoint,
  runId,
  idField,
  items,
  expectedActiveVersionId,
  cta,
  defaultReason,
  canAct,
  emptyText,
  testId,
}: {
  title: string;
  subtitle: string;
  endpoint: string;
  runId: string;
  idField: "captureJobIds" | "comparisonIds";
  items: SelectableItem[];
  expectedActiveVersionId: string | null;
  cta: string;
  defaultReason: string;
  canAct: boolean;
  emptyText: string;
  testId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const eligible = items.filter((i) => i.eligible);
  const [sel, setSel] = useState<string[]>(eligible.map((i) => i.id));
  const [reason, setReason] = useState(defaultReason);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      const res = await apiFetch<{ version: { version: number } }>(endpoint, { body: { runId, [idField]: sel, reason, expectedActiveVersionId } });
      toast.push("ok", `Baseline v${res.version.version} created and activated.`);
      router.refresh();
    } catch (e) {
      toast.push("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid={testId}>
      <CardHeader title={title} subtitle={subtitle} />
      {items.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted">{emptyText}</p>
      ) : (
        <div className="p-5">
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((i) => (
              <li key={i.id}>
                <label className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${i.eligible ? "cursor-pointer border-line hover:bg-gray-50" : "border-dashed border-line bg-gray-50 text-muted"}`}>
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-[var(--color-brand)]"
                    disabled={!i.eligible || !canAct}
                    checked={sel.includes(i.id)}
                    onChange={() => setSel((s) => (s.includes(i.id) ? s.filter((x) => x !== i.id) : [...s, i.id]))}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{i.label}</span>
                    {i.sub ? <span className="block text-xs text-muted">{i.sub}</span> : null}
                    {!i.eligible && i.reason ? <span className="block text-xs text-red-700">{i.reason}</span> : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {canAct ? (
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label htmlFor={`${testId}-reason`} className="mb-1 block text-sm font-medium text-ink-2">Reason (recorded in audit log)</label>
                <input id={`${testId}-reason`} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              <button data-testid={`${testId}-submit`} className={btnClass("primary")} disabled={busy || !sel.length || reason.trim().length < 3} onClick={submit}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {cta} ({sel.length})
              </button>
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted">Your role cannot approve or promote baselines.</p>
          )}
        </div>
      )}
    </Card>
  );
}
