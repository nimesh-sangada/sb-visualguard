"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { CaptureSettings } from "@sbvg/contracts";
import { btnClass, Field, inputClass } from "../ui";
import { apiFetch } from "./api";
import { useToast } from "./Toast";

function useSubmit() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (path: string, body: unknown, ok: string, method = "POST") => {
    setBusy(true);
    try {
      await apiFetch(path, { method, body });
      toast.push("ok", ok);
      router.refresh();
      return true;
    } catch (e) {
      toast.push("error", (e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button type="submit" className={btnClass("primary")} disabled={busy}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

export function AddPagesForm({ projectId }: { projectId: string }) {
  const { busy, run } = useSubmit();
  const [text, setText] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const routes = [...new Set(text.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).map((r) => (r.startsWith("/") ? r : "/" + r)))];
        if (!routes.length) return;
        if (await run(`/api/projects/${projectId}/pages`, { pages: routes.map((routeKey) => ({ routeKey })) }, `${routes.length} page(s) added`)) setText("");
      }}
    >
      <Field label="Add pages" htmlFor="addpages" hint="Paste paths, one per line. The same route key maps to every environment.">
        <textarea id="addpages" rows={3} className={`${inputClass} font-mono`} value={text} onChange={(e) => setText(e.target.value)} placeholder={"/about-us\n/services"} />
      </Field>
      <Submit busy={busy}>Add pages</Submit>
    </form>
  );
}

export function TogglePage({ projectId, pageId, enabled }: { projectId: string; pageId: string; enabled: boolean }) {
  const { busy, run } = useSubmit();
  return (
    <button className={btnClass("secondary", "sm")} disabled={busy} onClick={() => run(`/api/projects/${projectId}/pages/${pageId}`, { enabled: !enabled }, enabled ? "Page disabled" : "Page enabled", "PATCH")}>
      {enabled ? "Disable" : "Enable"}
    </button>
  );
}

export function AddEnvironmentForm({ projectId, allowFixture }: { projectId: string; allowFixture: boolean }) {
  const { busy, run } = useSubmit();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("UAT");
  const [baseUrl, setUrl] = useState("");
  return (
    <form
      className="grid gap-3 sm:grid-cols-[1fr_140px_2fr_auto] sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run(`/api/projects/${projectId}/environments`, { name, kind, baseUrl }, "Environment added and origin authorized")) {
          setName("");
          setUrl("");
        }
      }}
    >
      <Field label="Name" htmlFor="envname"><input id="envname" required className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="UAT" /></Field>
      <Field label="Type" htmlFor="envkind">
        <select id="envkind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="PRODUCTION">Production</option>
          <option value="UAT">UAT</option>
          <option value="STAGING">Staging</option>
          {allowFixture ? <option value="LOCAL_FIXTURE">Local fixture (dev)</option> : null}
        </select>
      </Field>
      <Field label="Base URL" htmlFor="envurl"><input id="envurl" required className={inputClass} value={baseUrl} onChange={(e) => setUrl(e.target.value)} placeholder="https://uat.example.com" /></Field>
      <Submit busy={busy}>Add</Submit>
    </form>
  );
}

export function DeviceForm({ projectId }: { projectId: string }) {
  const { busy, run } = useSubmit();
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [width, setW] = useState(1280);
  const [height, setH] = useState(800);
  return (
    <form
      className="grid gap-3 sm:grid-cols-5 sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        await run(`/api/projects/${projectId}/profiles`, { key, name, width, height, enabled: true }, "Device profile saved");
      }}
    >
      <Field label="Key" htmlFor="dkey"><input id="dkey" required pattern="[a-z0-9-]{1,32}" className={inputClass} value={key} onChange={(e) => setKey(e.target.value)} placeholder="laptop" /></Field>
      <Field label="Name" htmlFor="dname"><input id="dname" required className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Laptop" /></Field>
      <Field label="Width" htmlFor="dw"><input id="dw" type="number" min={320} max={2560} className={inputClass} value={width} onChange={(e) => setW(Number(e.target.value))} /></Field>
      <Field label="Height" htmlFor="dh"><input id="dh" type="number" min={320} max={2560} className={inputClass} value={height} onChange={(e) => setH(Number(e.target.value))} /></Field>
      <Submit busy={busy}>Add custom viewport</Submit>
    </form>
  );
}

export function ToggleDevice({ projectId, device }: { projectId: string; device: { key: string; name: string; width: number; height: number; enabled: boolean } }) {
  const { busy, run } = useSubmit();
  return (
    <button className={btnClass("secondary", "sm")} disabled={busy} onClick={() => run(`/api/projects/${projectId}/profiles`, { ...device, enabled: !device.enabled }, "Device profile updated")}>
      {device.enabled ? "Disable" : "Enable"}
    </button>
  );
}

export function CaptureSettingsForm({ projectId, settings, revision }: { projectId: string; settings: CaptureSettings; revision: number }) {
  const { busy, run } = useSubmit();
  const [s, setS] = useState<CaptureSettings>(settings);
  const [ignore, setIgnore] = useState(settings.ignoreOverlapSelectors.join("\n"));
  const [critical, setCritical] = useState(settings.criticalSelectors.join("\n"));
  const set = <K extends keyof CaptureSettings>(k: K, v: CaptureSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const lines = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);
  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        await run(`/api/projects/${projectId}/settings`, { ...s, readinessSelector: s.readinessSelector ?? "", consentSelector: s.consentSelector ?? "", ignoreOverlapSelectors: lines(ignore), criticalSelectors: lines(critical) }, "Saved as a new profile revision", "PUT");
      }}
    >
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
        Current revision r{revision}. Saving creates a new revision; past runs keep their snapshot. Changing capture-affecting settings (mode, lazy scroll, readiness/consent selectors, max height) makes existing baselines <strong>incompatible</strong> until you recapture and approve a new baseline.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Capture mode" htmlFor="mode">
          <select id="mode" className={inputClass} value={s.captureMode} onChange={(e) => set("captureMode", e.target.value as CaptureSettings["captureMode"])}>
            <option value="fullPage">Full page</option>
            <option value="viewport">Viewport only</option>
          </select>
        </Field>
        <Field label="Readiness selector" htmlFor="ready" hint="Capture waits until this element is visible.">
          <input id="ready" className={`${inputClass} font-mono`} value={s.readinessSelector ?? ""} onChange={(e) => set("readinessSelector", e.target.value || undefined)} placeholder="footer" />
        </Field>
        <Field label="Consent button selector" htmlFor="consent" hint="Clicked only if present. Nothing else is clicked.">
          <input id="consent" className={`${inputClass} font-mono`} value={s.consentSelector ?? ""} onChange={(e) => set("consentSelector", e.target.value || undefined)} placeholder="#accept-cookies" />
        </Field>
        <Field label="Max page height (px)" htmlFor="maxh" hint="Taller pages fail explicitly — never silently truncated.">
          <input id="maxh" type="number" min={900} max={30000} className={inputClass} value={s.maxPageHeight} onChange={(e) => set("maxPageHeight", Number(e.target.value))} />
        </Field>
        <Field label="Stability screenshots" htmlFor="stab" hint="Consecutive captures that must match (masks excluded).">
          <input id="stab" type="number" min={1} max={4} className={inputClass} value={s.stabilityChecks} onChange={(e) => set("stabilityChecks", Number(e.target.value))} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" className="accent-[var(--color-brand)]" checked={s.lazyScroll} onChange={(e) => set("lazyScroll", e.target.checked)} /> Bounded scroll for lazy-loaded content
        </label>
        <Field label="Pixel colour threshold (0–1)" htmlFor="pt" hint="pixelmatch colour distance — NOT a % of changed pixels.">
          <input id="pt" type="number" step="0.01" min={0} max={1} className={inputClass} value={s.pixelThreshold} onChange={(e) => set("pixelThreshold", Number(e.target.value))} />
        </Field>
        <Field label="Ignore below (% changed area)" htmlFor="ib" hint="Non-critical areas only.">
          <input id="ib" type="number" step="0.01" min={0} max={100} className={inputClass} value={s.ignoreBelowPercent} onChange={(e) => set("ignoreBelowPercent", Number(e.target.value))} />
        </Field>
        <Field label="Require review at (% changed area)" htmlFor="ra">
          <input id="ra" type="number" step="0.1" min={0} max={100} className={inputClass} value={s.reviewAbovePercent} onChange={(e) => set("reviewAbovePercent", Number(e.target.value))} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Intentional overlays (ignore overlap)" htmlFor="ign" hint="One selector per line, e.g. a chat widget that is allowed to sit on top.">
          <textarea id="ign" rows={3} className={`${inputClass} font-mono`} value={ignore} onChange={(e) => setIgnore(e.target.value)} />
        </Field>
        <Field label="Additional critical selectors" htmlFor="crit" hint="Changes touching these always require review. Buttons and [data-cta] are critical by default.">
          <textarea id="crit" rows={3} className={`${inputClass} font-mono`} value={critical} onChange={(e) => setCritical(e.target.value)} />
        </Field>
      </div>
      <Submit busy={busy}>Save new revision</Submit>
    </form>
  );
}

export function RuleForm({ projectId, kind, pages }: { projectId: string; kind: "masks" | "required"; pages: { id: string; routeKey: string }[] }) {
  const { busy, run } = useSubmit();
  const [selector, setSelector] = useState("");
  const [text, setText] = useState("");
  const [pageId, setPageId] = useState("");
  return (
    <form
      className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr_auto] sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        const body = kind === "masks" ? { selector, reason: text, pageId: pageId || null } : { selector, description: text, pageId: pageId || null };
        if (await run(`/api/projects/${projectId}/${kind}`, body, kind === "masks" ? "Mask rule added" : "Required element added")) {
          setSelector("");
          setText("");
        }
      }}
    >
      <Field label="CSS selector" htmlFor={`${kind}-sel`}><input id={`${kind}-sel`} required className={`${inputClass} font-mono`} value={selector} onChange={(e) => setSelector(e.target.value)} placeholder={kind === "masks" ? '[data-testid="live-ticker"]' : '[data-testid="hero-cta"]'} /></Field>
      <Field label={kind === "masks" ? "Reason (why it is dynamic)" : "Description"} htmlFor={`${kind}-txt`}><input id={`${kind}-txt`} required className={inputClass} value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === "masks" ? "Rotating market ticker" : "Primary CTA"} /></Field>
      <Field label="Page" htmlFor={`${kind}-page`}>
        <select id={`${kind}-page`} className={inputClass} value={pageId} onChange={(e) => setPageId(e.target.value)}>
          <option value="">All pages</option>
          {pages.map((p) => <option key={p.id} value={p.id}>{p.routeKey}</option>)}
        </select>
      </Field>
      <Submit busy={busy}>Add</Submit>
    </form>
  );
}

export function MemberForm({ projectId, users }: { projectId: string; users: { id: string; name: string; email: string }[] }) {
  const { busy, run } = useSubmit();
  const [userId, setUser] = useState(users[0]?.id ?? "");
  const [role, setRole] = useState("DEVELOPER");
  if (!users.length) return <p className="text-sm text-muted">All organization members already belong to this project.</p>;
  return (
    <form className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end" onSubmit={async (e) => { e.preventDefault(); await run(`/api/projects/${projectId}/members`, { userId, role }, "Member saved"); }}>
      <Field label="User" htmlFor="mu">
        <select id="mu" className={inputClass} value={userId} onChange={(e) => setUser(e.target.value)}>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.email}</option>)}
        </select>
      </Field>
      <Field label="Role" htmlFor="mr">
        <select id="mr" className={inputClass} value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="PROJECT_ADMIN">Project Admin / PM</option>
          <option value="REVIEWER">QA / Reviewer</option>
          <option value="DEVELOPER">Developer</option>
          <option value="VIEWER">Viewer</option>
        </select>
      </Field>
      <Submit busy={busy}>Add member</Submit>
    </form>
  );
}

export function InviteForm() {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [orgRole, setRole] = useState("MEMBER");
  const [canCreateProjects, setCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <form
        className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr_auto] sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = await apiFetch<{ acceptUrl: string }>("/api/auth/invite", { body: { email, name, orgRole, canCreateProjects } });
            setLink(r.acceptUrl);
            setEmail("");
            setName("");
            toast.push("ok", "Invitation created");
          } catch (err) {
            toast.push("error", (err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Email" htmlFor="ie"><input id="ie" type="email" required className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Name" htmlFor="in"><input id="in" required className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Org role" htmlFor="ir">
          <select id="ir" className={inputClass} value={orgRole} onChange={(e) => setRole(e.target.value)}>
            <option value="MEMBER">Member</option>
            <option value="SUPER_ADMIN">Super Admin</option>
          </select>
        </Field>
        <Submit busy={busy}>Invite</Submit>
      </form>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[var(--color-brand)]" checked={canCreateProjects} onChange={(e) => setCreate(e.target.checked)} /> Can create projects (PM)</label>
      {link ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          No email service is connected, so share this one-time link securely (shown once, expires in 7 days):
          <input readOnly className={`${inputClass} mt-2 font-mono text-xs`} value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
        </div>
      ) : null}
    </div>
  );
}
