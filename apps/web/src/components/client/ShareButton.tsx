"use client";

import { useState } from "react";
import { Copy, Link2, Loader2 } from "lucide-react";
import { btnClass, inputClass } from "../ui";
import { Dialog } from "./ActionButton";
import { apiFetch } from "./api";
import { useToast } from "./Toast";

export function ShareButton({ runId }: { runId: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(72);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button className={btnClass("secondary")} onClick={() => { setLink(null); setOpen(true); }}>
        <Link2 className="h-4 w-4" /> Share
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Private report link"
        footer={
          <>
            <button className={btnClass("secondary", "sm")} onClick={() => setOpen(false)}>Close</button>
            {!link ? (
              <button
                className={btnClass("primary", "sm")}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    setLink(await apiFetch(`/api/runs/${runId}/share`, { body: { expiresInHours: hours } }));
                  } catch (e) {
                    toast.push("error", (e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create link
              </button>
            ) : null}
          </>
        }
      >
        <p className="text-muted">Anyone with the link can view a read-only report (no internal notes or review reasons) until it expires. Creation is audited.</p>
        {!link ? (
          <label className="block">
            <span className="mb-1 block font-medium">Expires after</span>
            <select className={inputClass} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              <option value={24}>24 hours</option>
              <option value={72}>3 days</option>
              <option value={168}>7 days</option>
              <option value={720}>30 days</option>
            </select>
          </label>
        ) : (
          <div className="flex gap-2">
            <input readOnly className={inputClass} value={`${window.location.origin}${link.url}`} aria-label="Share link" />
            <button className={btnClass("secondary", "md")} onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}${link.url}`); toast.push("ok", "Link copied"); }} aria-label="Copy link">
              <Copy className="h-4 w-4" />
            </button>
          </div>
        )}
      </Dialog>
    </>
  );
}
