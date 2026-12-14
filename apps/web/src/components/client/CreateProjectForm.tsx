"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { btnClass, Card, cx, Field, inputClass } from "../ui";
import { apiFetch } from "./api";

const STEPS = ["Client & website", "Pages", "Review"];

function parseRoutes(text: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\n,]+/).map((l) => l.trim()).filter(Boolean)) {
    let r = raw;
    try {
      if (/^https?:\/\//i.test(r)) r = new URL(r).pathname;
    } catch {}
    if (!r.startsWith("/")) r = "/" + r;
    if (/^\/[A-Za-z0-9\-._~!$&'()*+,;=:@/%]*$/.test(r) && !r.includes("//") && !r.includes("..")) valid.push(r);
    else invalid.push(raw);
  }
  return { valid: [...new Set(valid)], invalid };
}

function urlError(v: string, required: boolean): string | null {
  if (!v) return required ? "Required" : null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return "Use an https:// URL";
    if (u.username || u.password) return "Do not include credentials in the URL";
    return null;
  } catch {
    return "Enter a full URL, e.g. https://www.example.com";
  }
}

export function CreateProjectForm() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [clientName, setClientName] = useState("");
  const [name, setName] = useState("");
  const [productionUrl, setProd] = useState("");
  const [uatUrl, setUat] = useState("");
  const [routes, setRoutes] = useState("/\n/contact-us");
  const [confirmAuth, setConfirmAuth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = useMemo(() => parseRoutes(routes), [routes]);
  const step0Errors = { clientName: clientName.trim() ? null : "Required", name: name.trim() ? null : "Required", prod: urlError(productionUrl, true), uat: urlError(uatUrl, false) };
  const step0Ok = !Object.values(step0Errors).some(Boolean) && confirmAuth;
  const [touched, setTouched] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ project: { id: string } }>("/api/projects", {
        body: { clientName, name, productionUrl, uatUrl: uatUrl || undefined, pages: parsed.valid.map((r) => ({ routeKey: r })) },
      });
      router.push(`/projects/${res.project.id}`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Card className="max-w-3xl">
      <ol className="flex border-b border-line">
        {STEPS.map((s, i) => (
          <li key={s} className={cx("flex flex-1 items-center gap-2 px-4 py-3 text-sm", i === step ? "font-semibold text-brand-700" : "text-muted")} aria-current={i === step ? "step" : undefined}>
            <span className={cx("grid h-6 w-6 place-items-center rounded-full text-xs font-bold", i < step ? "bg-emerald-600 text-white" : i === step ? "bg-brand text-white" : "bg-gray-100")}>{i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
            <span className="hidden sm:inline">{s}</span>
          </li>
        ))}
      </ol>
      <div className="space-y-4 p-5">
        {step === 0 && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Client name" htmlFor="client" error={touched ? step0Errors.clientName : null}>
                <input id="client" className={inputClass} value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Acme Realty" />
              </Field>
              <Field label="Project name" htmlFor="pname" error={touched ? step0Errors.name : null}>
                <input id="pname" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Corporate website" />
              </Field>
            </div>
            <Field label="Authorized production URL" htmlFor="prod" error={touched ? step0Errors.prod : null} hint="Only this origin (and UAT, if given) will ever be opened by the capture worker.">
              <input id="prod" className={inputClass} value={productionUrl} onChange={(e) => setProd(e.target.value)} placeholder="https://www.example.com" inputMode="url" />
            </Field>
            <Field label="UAT / staging URL (optional)" htmlFor="uat" error={touched ? step0Errors.uat : null}>
              <input id="uat" className={inputClass} value={uatUrl} onChange={(e) => setUat(e.target.value)} placeholder="https://uat.example.com" inputMode="url" />
            </Field>
            <label className="flex items-start gap-2 rounded-lg border border-line bg-gray-50 p-3 text-sm">
              <input type="checkbox" className="mt-0.5 accent-[var(--color-brand)]" checked={confirmAuth} onChange={(e) => setConfirmAuth(e.target.checked)} />
              <span>I confirm we are authorized to capture these websites. VisualGuard does not bypass logins, VPNs, WAFs or CAPTCHAs.</span>
            </label>
          </>
        )}
        {step === 1 && (
          <>
            <Field label="Pages to protect" htmlFor="routes" hint="One path per line (e.g. /contact-us). Full URLs on the same site are converted to paths. Pages map by route across environments.">
              <textarea id="routes" rows={8} className={`${inputClass} font-mono`} value={routes} onChange={(e) => setRoutes(e.target.value)} />
            </Field>
            <div className="text-sm">
              <span className="font-medium">{parsed.valid.length}</span> valid route(s)
              {parsed.invalid.length ? <span className="ml-2 text-red-700">· {parsed.invalid.length} invalid: {parsed.invalid.slice(0, 3).join(", ")}</span> : null}
            </div>
            <p className="text-xs text-muted">Default device profiles: Desktop 1440×900, Tablet 768×1024, Mobile 390×844 (Chromium viewports, not physical devices). Sitemap import is planned for Phase 2.</p>
          </>
        )}
        {step === 2 && (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">Client</dt><dd className="font-medium">{clientName}</dd></div>
            <div><dt className="text-muted">Project</dt><dd className="font-medium">{name}</dd></div>
            <div><dt className="text-muted">Production</dt><dd className="break-all font-medium">{productionUrl}</dd></div>
            <div><dt className="text-muted">UAT</dt><dd className="break-all font-medium">{uatUrl || "—"}</dd></div>
            <div className="sm:col-span-2"><dt className="text-muted">Pages</dt><dd className="font-mono text-xs">{parsed.valid.join("  ") || "None (add later)"}</dd></div>
            <div className="sm:col-span-2"><dt className="text-muted">Workload per full capture</dt><dd className="font-medium">{parsed.valid.length} page(s) × 3 devices = {parsed.valid.length * 3} captures</dd></div>
          </dl>
        )}
        {error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
      </div>
      <div className="flex justify-between gap-2 border-t border-line px-5 py-3">
        <button className={btnClass("secondary")} disabled={step === 0} onClick={() => setStep((s) => s - 1)}>Back</button>
        {step < 2 ? (
          <button
            className={btnClass("primary")}
            onClick={() => {
              setTouched(true);
              if (step === 0 && !step0Ok) return;
              if (step === 1 && parsed.invalid.length) return;
              setStep((s) => s + 1);
            }}
          >
            Continue
          </button>
        ) : (
          <button className={btnClass("primary")} disabled={busy} onClick={submit}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create project
          </button>
        )}
      </div>
    </Card>
  );
}
