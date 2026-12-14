"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { btnClass, inputClass, type BtnVariant } from "../ui";
import { apiFetch } from "./api";
import { useToast } from "./Toast";

export function Dialog({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(92vw,30rem)] rounded-xl border border-line p-0 shadow-2xl backdrop:bg-black/40">
      <div className="border-b border-line px-5 py-4">
        <h2 className="text-base font-semibold">{title}</h2>
      </div>
      <div className="space-y-3 px-5 py-4 text-sm">{children}</div>
      <div className="flex justify-end gap-2 border-t border-line bg-gray-50 px-5 py-3">{footer}</div>
    </dialog>
  );
}

/**
 * Button that calls an API endpoint. Optionally asks for a reason (required for audited decisions)
 * and refreshes server data or navigates using the response.
 */
export function ActionButton({
  endpoint,
  method = "POST",
  body,
  children,
  variant = "secondary",
  size = "md",
  confirm,
  reason,
  success,
  redirectTo,
  disabled,
  className,
  testId,
}: {
  endpoint: string;
  method?: string;
  body?: Record<string, unknown>;
  children: ReactNode;
  variant?: BtnVariant;
  size?: "sm" | "md" | "lg";
  confirm?: { title: string; text: ReactNode; cta?: string };
  reason?: { title: string; label: string; required?: boolean; placeholder?: string; cta?: string; field?: string };
  success?: string;
  /** Navigate after success to `prefix + <value at dotted path in the response>` (serialisable). */
  redirectTo?: { prefix: string; path: string };
  disabled?: boolean;
  className?: string;
  testId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");

  async function run(extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      const data = await apiFetch(endpoint, { method, body: { ...(body ?? {}), ...extra } });
      setOpen(false);
      setText("");
      if (success) toast.push("ok", success);
      const val = redirectTo ? redirectTo.path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], data) : null;
      const to = redirectTo && typeof val === "string" ? redirectTo.prefix + val : null;
      if (to) router.push(to);
      else router.refresh();
    } catch (e) {
      toast.push("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const needsDialog = !!(confirm || reason);
  return (
    <>
      <button
        type="button"
        data-testid={testId}
        className={`${btnClass(variant, size)} ${className ?? ""}`}
        disabled={disabled || busy}
        onClick={() => (needsDialog ? setOpen(true) : run())}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {children}
      </button>
      {needsDialog ? (
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title={(reason?.title ?? confirm?.title)!}
          footer={
            <>
              <button type="button" className={btnClass("secondary", "sm")} onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                data-testid={testId ? `${testId}-confirm` : undefined}
                className={btnClass(variant === "danger" ? "danger" : "primary", "sm")}
                disabled={busy || (reason?.required !== false && !!reason && text.trim().length < 3)}
                onClick={() => run(reason ? { [reason.field ?? "reason"]: text.trim() } : {})}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                {reason?.cta ?? confirm?.cta ?? "Confirm"}
              </button>
            </>
          }
        >
          {confirm ? <div className="text-ink-2">{confirm.text}</div> : null}
          {reason ? (
            <div>
              <label className="mb-1 block font-medium text-ink-2" htmlFor={`reason-${endpoint}`}>
                {reason.label}
                {reason.required === false ? <span className="font-normal text-muted"> (optional)</span> : null}
              </label>
              <textarea id={`reason-${endpoint}`} data-testid={testId ? `${testId}-reason` : undefined} rows={3} className={inputClass} placeholder={reason.placeholder} value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          ) : null}
        </Dialog>
      ) : null}
    </>
  );
}
