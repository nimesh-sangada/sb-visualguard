"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Eye, EyeOff, Layers, Maximize2, Minimize2, MessageSquare, PanelRightClose, PanelRightOpen, ShieldAlert, UserPlus, ZoomIn, ZoomOut } from "lucide-react";
import { btnClass, cx, fmtDate, fmtPct, inputClass } from "../ui";
import { Chip, DiffChip, FINDING_LABEL, ReviewChip, SeverityChip } from "../status";
import { ActionButton } from "./ActionButton";
import { apiFetch } from "./api";
import { useToast } from "./Toast";

type Rect = { x: number; y: number; width: number; height: number };
export interface WsFinding {
  id: string;
  type: string;
  severity: string;
  originalSeverity: string;
  severityOverrideReason: string | null;
  title: string;
  description: string;
  preExisting: boolean;
  evidenceStrength: string;
  selector: string | null;
  rect: Rect | null;
  evidence: Record<string, unknown>;
  reviewState: string;
  assigneeId: string | null;
  dueDate: string | null;
}
export interface WsProps {
  comparisonId: string;
  runId: string;
  runNumber: number;
  releaseLabel: string | null;
  project: { id: string; name: string };
  page: { routeKey: string; name: string };
  device: { name: string; width: number; height: number };
  baselineVersion: number | null;
  baselineCapturedAt: string | null;
  currentCapturedAt: string | null;
  diffState: string;
  reason: string | null;
  metrics: { changedPixels: number | null; comparablePixels: number | null; maskedPixels: number | null; changedPercent: number | null; dimensionChanged: boolean; baseline: [number | null, number | null]; current: [number | null, number | null]; algorithmVersion: string | null; config: Record<string, unknown> | null };
  urls: { baseline: string | null; current: string | null; diff: string | null };
  regions: (Rect & { idx: number; changedPixels: number })[];
  maskRects: Rect[];
  warnings: string[];
  findings: WsFinding[];
  members: { userId: string; name: string; role: string }[];
  perms: { approve: boolean; markReady: boolean; comment: boolean; assign: boolean };
  me: string;
  history: { decisions: { id: string; findingId: string; action: string; actorName: string; reason: string | null; createdAt: string; toState: string }[]; comments: { id: string; findingId: string; authorName: string; body: string; createdAt: string }[] };
  siblings: { id: string; label: string; current: boolean; diffState: string }[];
  capture: { httpStatus: number | null; consoleErrors: string[]; blockedRequests: { url: string; reason: string }[]; stable: boolean | null; errorMessage: string | null };
}

type Mode = "side" | "slider" | "diff" | "baseline" | "current";
const MODES: { key: Mode; label: string; kbd: string }[] = [
  { key: "side", label: "Side by side", kbd: "1" },
  { key: "slider", label: "Slider", kbd: "2" },
  { key: "diff", label: "Diff only", kbd: "3" },
  { key: "baseline", label: "Baseline", kbd: "4" },
  { key: "current", label: "Current", kbd: "5" },
];
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2];

function Overlay({ rects, scale, className, label }: { rects: Rect[]; scale: number; className: string; label?: (i: number) => ReactNode }) {
  return (
    <>
      {rects.map((r, i) => (
        <div
          key={i}
          className={cx("pointer-events-none absolute", className)}
          style={{ left: r.x * scale, top: r.y * scale, width: Math.max(2, r.width * scale), height: Math.max(2, r.height * scale) }}
          aria-hidden
        >
          {label ? <span className="absolute -top-5 left-0 rounded bg-brand px-1 text-[10px] font-bold text-white">{label(i)}</span> : null}
        </div>
      ))}
    </>
  );
}

export function CompareWorkspace(p: WsProps) {
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(p.urls.baseline && p.urls.current ? "side" : p.urls.current ? "current" : "baseline");
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [fitScale, setFitScale] = useState(0.5);
  const [slider, setSlider] = useState(50);
  const [showRegions, setShowRegions] = useState(true);
  const [showMasks, setShowMasks] = useState(true);
  const [activeRegion, setActiveRegion] = useState<number | null>(null);
  const [selFinding, setSelFinding] = useState<string | null>(p.findings.find((f) => !f.preExisting && f.severity !== "INFO")?.id ?? p.findings[0]?.id ?? null);
  const [panel, setPanel] = useState(true);
  const [full, setFull] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const scrollA = useRef<HTMLDivElement>(null);
  const scrollB = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);

  const w = p.metrics.current[0] ?? p.metrics.baseline[0] ?? p.device.width;
  const hBase = p.metrics.baseline[1] ?? 0;
  const hCur = p.metrics.current[1] ?? 0;
  const canvasH = Math.max(hBase, hCur, 1);

  // Fit-to-width scale depends on the stage width and mode (side-by-side uses half).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      // Side-by-side panes stack vertically below the sm breakpoint, so each pane gets the full width there.
      const stacked = window.innerWidth < 640;
      const sideBySide = mode === "side" && !stacked;
      const avail = el.clientWidth - (sideBySide ? 40 : 24);
      const per = sideBySide ? avail / 2 : avail;
      setFitScale(Math.max(0.1, Math.min(1, per / w)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, w, panel, full]);
  const scale = zoom === "fit" ? fitScale : zoom;

  const onScroll = useCallback((src: "a" | "b") => {
    if (syncing.current) return;
    const from = src === "a" ? scrollA.current : scrollB.current;
    const to = src === "a" ? scrollB.current : scrollA.current;
    if (!from || !to) return;
    syncing.current = true;
    to.scrollTop = from.scrollTop;
    to.scrollLeft = from.scrollLeft;
    requestAnimationFrame(() => (syncing.current = false));
  }, []);

  const scrollToRect = useCallback(
    (r: Rect) => {
      for (const el of [scrollA.current, scrollB.current]) {
        if (!el) continue;
        el.scrollTo({ top: Math.max(0, r.y * scale - 80), left: Math.max(0, r.x * scale - 40), behavior: "smooth" });
      }
    },
    [scale],
  );

  const gotoRegion = useCallback(
    (dir: 1 | -1) => {
      if (!p.regions.length) return;
      const next = activeRegion === null ? (dir === 1 ? 0 : p.regions.length - 1) : (activeRegion + dir + p.regions.length) % p.regions.length;
      setActiveRegion(next);
      scrollToRect(p.regions[next]!);
    },
    [activeRegion, p.regions, scrollToRect],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable) return;
      const m = MODES.find((x) => x.kbd === e.key);
      if (m) setMode(m.key);
      if (e.key === "]") gotoRegion(1);
      if (e.key === "[") gotoRegion(-1);
      if (e.key === "+" || e.key === "=") setZoom((z) => ZOOMS.find((x) => x > (z === "fit" ? fitScale : z)) ?? 2);
      if (e.key === "-") setZoom((z) => [...ZOOMS].reverse().find((x) => x < (z === "fit" ? fitScale : z)) ?? 0.25);
      if (e.key === "0") setZoom("fit");
      if (e.key === "f") setFull((x) => !x);
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gotoRegion, fitScale]);

  const sel = p.findings.find((f) => f.id === selFinding) ?? null;
  const evidenceRects = useMemo(() => {
    if (!sel) return [] as Rect[];
    const out: Rect[] = [];
    if (sel.rect) out.push(sel.rect);
    const ob = (sel.evidence?.obstructor as { rect?: Rect } | undefined)?.rect;
    if (ob) out.push(ob);
    return out;
  }, [sel]);

  // Drag-to-pan
  const drag = useRef<{ x: number; y: number; sl: number; st: number; el: HTMLDivElement } | null>(null);
  const panHandlers = (ref: React.RefObject<HTMLDivElement | null>) => ({
    onMouseDown: (e: React.MouseEvent) => {
      if (!ref.current || e.button !== 0) return;
      drag.current = { x: e.clientX, y: e.clientY, sl: ref.current.scrollLeft, st: ref.current.scrollTop, el: ref.current };
    },
    onMouseMove: (e: React.MouseEvent) => {
      const d = drag.current;
      if (!d) return;
      d.el.scrollLeft = d.sl - (e.clientX - d.x);
      d.el.scrollTop = d.st - (e.clientY - d.y);
    },
    onMouseUp: () => (drag.current = null),
    onMouseLeave: () => (drag.current = null),
  });

  const imgBox = (src: string | null, h: number, label: string, overlays: boolean) => (
    <div className="relative" style={{ width: w * scale, height: canvasH * scale }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} draggable={false} className="absolute left-0 top-0 max-w-none select-none" style={{ width: w * scale, height: h * scale }} />
      ) : (
        <div className="grid h-full place-items-center text-sm text-muted">No image</div>
      )}
      {h < canvasH ? (
        <div className="absolute left-0 right-0 border-t-2 border-dashed border-pink-400 bg-pink-100/50 text-center text-[10px] font-semibold text-pink-800" style={{ top: h * scale, height: (canvasH - h) * scale }}>
          {label === "Baseline" ? "not present in baseline" : "not present in current"}
        </div>
      ) : null}
      {overlays && showMasks ? <Overlay rects={p.maskRects} scale={scale} className="border border-gray-500 bg-gray-500/30 [background-image:repeating-linear-gradient(45deg,transparent,transparent_6px,rgba(0,0,0,.15)_6px,rgba(0,0,0,.15)_12px)]" /> : null}
      {overlays && showRegions ? <Overlay rects={p.regions} scale={scale} className="border-2 border-dashed border-brand" /> : null}
      {overlays && activeRegion !== null && p.regions[activeRegion] ? <Overlay rects={[p.regions[activeRegion]!]} scale={scale} className="border-[3px] border-brand bg-brand/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.12)]" label={() => `Region ${activeRegion + 1}`} /> : null}
      {overlays ? <Overlay rects={evidenceRects} scale={scale} className="border-2 border-sky-600 bg-sky-500/10" /> : null}
    </div>
  );

  const pane = (ref: React.RefObject<HTMLDivElement | null>, key: "a" | "b", title: string, body: ReactNode) => (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-white">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-xs font-semibold">{title}</div>
      <div ref={ref} onScroll={() => onScroll(key)} className="checker relative min-h-[300px] flex-1 cursor-grab overflow-auto active:cursor-grabbing" style={{ maxHeight: full ? "calc(100vh - 150px)" : "72vh" }} {...panHandlers(ref)}>
        {body}
      </div>
    </div>
  );

  async function assign(userId: string | null) {
    if (!sel) return;
    try {
      await apiFetch(`/api/findings/${sel.id}/assign`, { body: { assigneeId: userId, dueDate: sel.dueDate } });
      toast.push("ok", userId ? "Finding assigned" : "Assignment cleared");
      router.refresh();
    } catch (e) {
      toast.push("error", (e as Error).message);
    }
  }

  const reviewable = p.findings.filter((f) => !f.preExisting && f.severity !== "INFO");
  const allApproved = reviewable.length > 0 && reviewable.every((f) => ["APPROVED", "RESOLVED"].includes(f.reviewState));

  return (
    <div className={cx(full && "fixed inset-0 z-50 overflow-auto bg-canvas p-3")}>
      {/* Sticky header */}
      <div className="z-20 -mx-1 mb-3 rounded-xl border border-line bg-white/95 px-4 py-3 shadow-sm backdrop-blur lg:sticky lg:top-16">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0">
            <div className="text-xs text-muted">
              <Link href={`/projects/${p.project.id}`} className="hover:underline">{p.project.name}</Link> · <Link href={`/runs/${p.runId}`} className="hover:underline">Run #{p.runNumber}{p.releaseLabel ? ` · ${p.releaseLabel}` : ""}</Link>
            </div>
            <h1 className="truncate text-lg font-bold">
              {p.page.name} <span className="font-mono text-sm font-medium text-muted">{p.page.routeKey}</span> · {p.device.name} <span className="text-sm font-medium text-muted">{p.device.width}×{p.device.height}</span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <DiffChip state={p.diffState} />
            <span className="rounded-md bg-gray-100 px-2 py-1 font-semibold tabular-nums" data-testid="diff-percent">{fmtPct(p.metrics.changedPercent, 3)} changed</span>
            <span className="text-muted">Baseline v{p.baselineVersion ?? "—"} ({fmtDate(p.baselineCapturedAt)}) → current ({fmtDate(p.currentCapturedAt)})</span>
            <span className="text-muted">{p.metrics.baseline[0] ?? "?"}×{p.metrics.baseline[1] ?? "?"} → {p.metrics.current[0] ?? "?"}×{p.metrics.current[1] ?? "?"}</span>
            {allApproved ? <Chip tone="green">All findings approved</Chip> : reviewable.length ? <Chip tone="amber">{reviewable.filter((f) => !["APPROVED", "RESOLVED"].includes(f.reviewState)).length} awaiting decision</Chip> : null}
          </div>
          <div className="ml-auto flex items-center gap-1">
            <button className={btnClass("ghost", "sm")} onClick={() => setFull((x) => !x)} aria-label={full ? "Exit full screen" : "Full screen"} title="Full screen (f)">
              {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button className={cx(btnClass("ghost", "sm"), "hidden lg:inline-flex")} onClick={() => setPanel((x) => !x)} aria-label={panel ? "Hide issue panel" : "Show issue panel"}>
              {panel ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
            </button>
          </div>
        </div>
        {p.siblings.length > 1 ? (
          <div className="mt-2 flex gap-1 overflow-x-auto pb-1" aria-label="Other results in this run">
            {p.siblings.map((s) => (
              <Link key={s.id} href={`/comparisons/${s.id}`} aria-current={s.current ? "page" : undefined} className={cx("flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs", s.current ? "border-navy bg-navy text-white" : "border-line bg-white hover:bg-gray-50")}>
                <span className={cx("h-2 w-2 rounded-full", s.diffState === "NO_CHANGE" ? "bg-emerald-500" : ["NEEDS_REVIEW", "CAPTURE_FAILED"].includes(s.diffState) ? "bg-brand" : "bg-amber-500")} aria-hidden />
                {s.label}
              </Link>
            ))}
          </div>
        ) : null}
      </div>

      {p.reason && ["INCOMPATIBLE", "NO_BASELINE", "CAPTURE_FAILED"].includes(p.diffState) ? (
        <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <strong>Not compared:</strong> {p.reason}
        </div>
      ) : null}

      <div className={cx("flex flex-col gap-4", panel && "lg:flex-row")}>
        <div className="min-w-0 flex-1">
          {/* Toolbar */}
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap rounded-lg border border-line bg-white p-0.5" role="tablist" aria-label="View mode">
              {MODES.map((m) => {
                const disabled = (m.key === "diff" && !p.urls.diff) || ((m.key === "side" || m.key === "slider") && !(p.urls.baseline && p.urls.current)) || (m.key === "baseline" && !p.urls.baseline) || (m.key === "current" && !p.urls.current);
                return (
                  <button key={m.key} role="tab" aria-selected={mode === m.key} disabled={disabled} onClick={() => setMode(m.key)} title={`${m.label} (${m.kbd})`} className={cx("rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-40", mode === m.key ? "bg-navy text-white" : "text-ink-2 hover:bg-gray-100")}>
                    {m.label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center rounded-lg border border-line bg-white p-0.5">
              <button className="rounded-md p-1.5 hover:bg-gray-100" aria-label="Zoom out" onClick={() => setZoom((z) => [...ZOOMS].reverse().find((x) => x < (z === "fit" ? fitScale : z)) ?? 0.25)}><ZoomOut className="h-4 w-4" /></button>
              <select aria-label="Zoom level" className="bg-transparent px-1 text-sm" value={zoom === "fit" ? "fit" : String(zoom)} onChange={(e) => setZoom(e.target.value === "fit" ? "fit" : Number(e.target.value))}>
                <option value="fit">Fit ({Math.round(fitScale * 100)}%)</option>
                {ZOOMS.map((z) => <option key={z} value={z}>{z * 100}%</option>)}
              </select>
              <button className="rounded-md p-1.5 hover:bg-gray-100" aria-label="Zoom in" onClick={() => setZoom((z) => ZOOMS.find((x) => x > (z === "fit" ? fitScale : z)) ?? 2)}><ZoomIn className="h-4 w-4" /></button>
            </div>
            <button className={btnClass(showRegions ? "dark" : "secondary", "sm")} aria-pressed={showRegions} onClick={() => setShowRegions((x) => !x)}>
              {showRegions ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />} Regions ({p.regions.length})
            </button>
            <button className={btnClass(showMasks && p.maskRects.length ? "dark" : "secondary", "sm")} aria-pressed={showMasks && p.maskRects.length > 0} onClick={() => setShowMasks((x) => !x)} disabled={!p.maskRects.length}>
              <Layers className="h-4 w-4" /> Masks ({p.maskRects.length})
            </button>
            <div className="flex items-center gap-1">
              <button className={btnClass("secondary", "sm")} onClick={() => gotoRegion(-1)} disabled={!p.regions.length} aria-label="Previous changed region ([)"><ChevronLeft className="h-4 w-4" /></button>
              <span className="min-w-[5.5rem] text-center text-xs text-muted" aria-live="polite">{p.regions.length ? (activeRegion === null ? `${p.regions.length} region(s)` : `Region ${activeRegion + 1}/${p.regions.length}`) : "No regions"}</span>
              <button className={btnClass("secondary", "sm")} onClick={() => gotoRegion(1)} disabled={!p.regions.length} aria-label="Next changed region (])"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>

          <div ref={stageRef} data-testid="compare-stage">
            {mode === "side" && (
              <div className="flex flex-col gap-2 sm:flex-row">
                {pane(scrollA, "a", `Approved baseline v${p.baselineVersion ?? "—"}`, imgBox(p.urls.baseline, hBase, "Baseline", true))}
                {pane(scrollB, "b", "Current candidate", imgBox(p.urls.current, hCur, "Current", true))}
              </div>
            )}
            {mode === "slider" && (
              <div>
                {pane(scrollA, "a", `Baseline ◀ ${slider}% ▶ Current`, (
                  <div className="relative" style={{ width: w * scale, height: canvasH * scale }}>
                    {imgBox(p.urls.baseline, hBase, "Baseline", false)}
                    <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${slider}%)` }}>
                      {imgBox(p.urls.current, hCur, "Current", true)}
                    </div>
                    <div className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-brand shadow" style={{ left: `${slider}%` }} aria-hidden />
                  </div>
                ))}
                <div className="mt-2 flex items-center gap-3 rounded-lg border border-line bg-white px-3 py-2">
                  <label htmlFor="slider" className="text-xs font-semibold text-muted">Reveal</label>
                  <input id="slider" type="range" min={0} max={100} step={1} value={slider} onChange={(e) => setSlider(Number(e.target.value))} className="flex-1 accent-[var(--color-brand)]" aria-valuetext={`${slider}% baseline visible`} />
                  <span className="w-10 text-right text-xs tabular-nums">{slider}%</span>
                </div>
              </div>
            )}
            {mode === "diff" && pane(scrollA, "a", "Pixel diff — red: changed · pink: added/removed area · grey: masked", imgBox(p.urls.diff, canvasH, "Diff", true))}
            {mode === "baseline" && pane(scrollA, "a", `Baseline v${p.baselineVersion ?? "—"} (full resolution at 100%)`, imgBox(p.urls.baseline, hBase, "Baseline", true))}
            {mode === "current" && pane(scrollA, "a", "Current candidate (full resolution at 100%)", imgBox(p.urls.current, hCur, "Current", true))}
          </div>
          <p className="mt-2 text-xs text-muted">
            Keys: 1–5 modes · [ ] regions · + − 0 zoom · f full screen. Drag to pan; side-by-side scroll is synchronised. Aspect ratio is preserved; images are never rescaled to hide shifts.
          </p>
        </div>

        {/* Issue panel */}
        {panel ? (
          <aside className="w-full shrink-0 space-y-3 lg:w-[380px]" aria-label="Findings and review">
            {reviewable.length > 0 ? (
              <div className="rounded-xl border border-line bg-white p-4">
                <div className="mb-2 text-sm font-semibold">Decision for this result</div>
                <div className="flex flex-wrap gap-2">
                  {p.perms.approve ? (
                    <>
                      <ActionButton testId="request-fix" endpoint={`/api/comparisons/${p.comparisonId}/review`} body={{ action: "REQUEST_CHANGES" }} variant="danger" reason={{ title: "Request a fix", label: "What needs to change?", placeholder: "e.g. Sticky CTA covers the submit button on mobile" , cta: "Request fix" }} success="Fix requested">
                        Request fix
                      </ActionButton>
                      <ActionButton testId="approve-change" endpoint={`/api/comparisons/${p.comparisonId}/review`} body={{ action: "APPROVE" }} variant="primary" disabled={allApproved} reason={{ title: "Approve as intentional change", label: "Why is this change expected?", required: false, placeholder: "e.g. New banner copy approved by client", cta: "Approve change" }} success="Change approved">
                        Approve change
                      </ActionButton>
                    </>
                  ) : null}
                  {p.perms.markReady ? (
                    <ActionButton testId="mark-ready" endpoint={`/api/comparisons/${p.comparisonId}/review`} body={{ action: "MARK_READY" }} reason={{ title: "Mark ready for review", label: "What was done?", required: false, cta: "Mark ready" }} success="Marked ready for review">
                      Mark ready for review
                    </ActionButton>
                  ) : null}
                </div>
                <p className="mt-2 text-xs text-muted">Approval records your decision; it does not change the baseline. Promote approved results from the run page.</p>
              </div>
            ) : null}

            <div className="rounded-xl border border-line bg-white">
              <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold">
                <ShieldAlert className="h-4 w-4 text-brand" /> Findings ({p.findings.length})
              </div>
              {p.findings.length === 0 ? (
                <p className="px-4 py-4 text-sm text-muted">{p.diffState === "NO_CHANGE" ? "No actionable change detected (below the ignore threshold, no layout warnings)." : "No findings recorded for this result."}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {p.findings.map((f) => (
                    <li key={f.id}>
                      <button className={cx("w-full px-4 py-3 text-left", selFinding === f.id ? "bg-brand-50" : "hover:bg-gray-50")} onClick={() => { setSelFinding(f.id); if (f.rect) scrollToRect(f.rect); }} aria-expanded={selFinding === f.id}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <SeverityChip severity={f.severity} />
                          <span className="text-xs font-semibold text-muted">{FINDING_LABEL[f.type] ?? f.type}</span>
                          {f.preExisting ? <Chip tone="gray">Pre-existing</Chip> : null}
                          <span className="ml-auto"><ReviewChip state={f.reviewState} /></span>
                        </div>
                        <div className="mt-1 text-sm font-medium">{f.title}</div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {sel ? <FindingDetail key={sel.id} f={sel} p={p} onAssign={assign} /> : null}

            <details className="rounded-xl border border-line bg-white px-4 py-3 text-sm">
              <summary className="cursor-pointer font-semibold">Capture & comparison evidence</summary>
              <dl className="mt-3 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2"><dt className="text-muted">Changed / comparable px</dt><dd className="tabular-nums">{p.metrics.changedPixels?.toLocaleString() ?? "—"} / {p.metrics.comparablePixels?.toLocaleString() ?? "—"}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">Masked px (excluded)</dt><dd className="tabular-nums">{p.metrics.maskedPixels?.toLocaleString() ?? "—"}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">Page height changed</dt><dd>{p.metrics.dimensionChanged ? "Yes" : "No"}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">HTTP status</dt><dd>{p.capture.httpStatus ?? "—"}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">Stable capture</dt><dd>{p.capture.stable === null ? "—" : p.capture.stable ? "Yes" : "No"}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">Algorithm</dt><dd className="font-mono">{p.metrics.algorithmVersion ?? "—"}</dd></div>
                {p.metrics.config ? <div><dt className="text-muted">Config</dt><dd className="mt-1 break-all rounded bg-gray-50 p-2 font-mono text-[11px]">{JSON.stringify({ threshold: p.metrics.config.threshold, includeAA: p.metrics.config.includeAA, policy: p.metrics.config.policy })}</dd></div> : null}
                {p.metrics.config?.denominator ? <div className="text-muted">{String(p.metrics.config.denominator)}</div> : null}
                {p.warnings.length ? <div><dt className="font-semibold text-amber-800">Mask warnings</dt>{p.warnings.map((x, i) => <dd key={i} className="text-amber-800">{x}</dd>)}</div> : null}
                {p.capture.consoleErrors.length ? <div><dt className="font-semibold">Console errors (redacted)</dt>{p.capture.consoleErrors.slice(0, 5).map((x, i) => <dd key={i} className="break-all font-mono text-[11px]">{x}</dd>)}</div> : null}
                {p.capture.blockedRequests.length ? <div><dt className="font-semibold">Blocked requests (policy)</dt>{p.capture.blockedRequests.slice(0, 8).map((x, i) => <dd key={i} className="break-all font-mono text-[11px]">{x.url} — {x.reason}</dd>)}</div> : null}
              </dl>
            </details>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function FindingDetail({ f, p, onAssign }: { f: WsFinding; p: WsProps; onAssign: (u: string | null) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const decisions = p.history.decisions.filter((d) => d.findingId === f.id);
  const comments = p.history.comments.filter((c) => c.findingId === f.id);
  const timeline = [...decisions.map((d) => ({ t: d.createdAt, node: <><strong>{d.actorName}</strong> · {d.action.replace("_", " ").toLowerCase()} → <ReviewChip state={d.toState} />{d.reason ? <div className="mt-0.5 text-muted">“{d.reason}”</div> : null}</> })), ...comments.map((c) => ({ t: c.createdAt, node: <><strong>{c.authorName}</strong> commented<div className="mt-0.5 whitespace-pre-wrap text-ink-2">{c.body}</div></> }))].sort((a, b) => a.t.localeCompare(b.t));
  const ev = f.evidence ?? {};
  const st = f.reviewState;
  return (
    <div className="rounded-xl border border-line bg-white p-4 text-sm" data-testid="finding-detail">
      <div className="flex flex-wrap items-center gap-1.5">
        <SeverityChip severity={f.severity} /> <span className="text-xs text-muted">Evidence: {f.evidenceStrength.replace("_", "-").toLowerCase()}</span>
      </div>
      <h3 className="mt-2 font-semibold">{f.title}</h3>
      <p className="mt-1 text-ink-2">{f.description}</p>
      {f.severityOverrideReason ? <p className="mt-1 text-xs text-muted">Severity changed from {f.originalSeverity}: {f.severityOverrideReason}</p> : null}
      {f.selector ? <p className="mt-2 break-all rounded bg-gray-50 px-2 py-1 font-mono text-xs">{f.selector}</p> : null}
      {"obstructor" in ev ? (
        <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-2 text-xs text-sky-900">
          Hit-test: covered at {Math.round(Number(ev.coveredFraction ?? 0) * 100)}% of sampled points by <span className="font-mono">{String((ev.obstructor as { selector?: string })?.selector ?? "?")}</span>. Blue boxes on the images show both elements.
        </div>
      ) : null}
      {f.type === "LAYOUT_SHIFT" && Array.isArray(ev.shifts) ? (
        <ul className="mt-2 space-y-0.5 text-xs">
          {(ev.shifts as { selector: string; from: Rect; to: Rect }[]).slice(0, 6).map((s, i) => <li key={i} className="font-mono">{s.selector}: y {s.from.y}→{s.to.y}, h {s.from.height}→{s.to.height}</li>)}
        </ul>
      ) : null}

      {!f.preExisting && f.severity !== "INFO" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {p.perms.approve && ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED"].includes(st) ? <ActionButton size="sm" variant="primary" endpoint={`/api/findings/${f.id}/review`} body={{ action: "APPROVE" }} success="Finding approved">Approve</ActionButton> : null}
          {p.perms.approve && ["OPEN", "IN_REVIEW", "APPROVED"].includes(st) ? <ActionButton size="sm" variant="danger" endpoint={`/api/findings/${f.id}/review`} body={{ action: "REQUEST_CHANGES" }} reason={{ title: "Request changes", label: "Reason", cta: "Request changes" }} success="Changes requested">Request changes</ActionButton> : null}
          {p.perms.markReady && ["OPEN", "CHANGES_REQUESTED"].includes(st) ? <ActionButton size="sm" endpoint={`/api/findings/${f.id}/review`} body={{ action: "MARK_READY" }} success="Marked ready">Mark ready</ActionButton> : null}
          {p.perms.approve && ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED"].includes(st) ? <ActionButton size="sm" variant="ghost" endpoint={`/api/findings/${f.id}/review`} body={{ action: "RESOLVE" }} reason={{ title: "Resolve finding", label: "How was it resolved? (e.g. false positive)", cta: "Resolve" }} success="Resolved">Resolve</ActionButton> : null}
          {p.perms.approve && ["APPROVED", "RESOLVED"].includes(st) ? <ActionButton size="sm" variant="ghost" endpoint={`/api/findings/${f.id}/review`} body={{ action: "REOPEN" }} reason={{ title: "Reopen finding", label: "Reason", cta: "Reopen" }} success="Reopened">Reopen</ActionButton> : null}
          {p.perms.approve ? (
            <select
              aria-label="Override severity"
              className="h-8 rounded-lg border border-line bg-white px-2 text-xs"
              value=""
              onChange={async (e) => {
                const sev = e.target.value;
                if (!sev) return;
                const reason = window.prompt(`Reason for changing severity to ${sev}?`);
                if (!reason || reason.trim().length < 3) return;
                try {
                  await apiFetch(`/api/findings/${f.id}/severity`, { body: { severity: sev, reason } });
                  toast.push("ok", "Severity updated");
                  router.refresh();
                } catch (err) {
                  toast.push("error", (err as Error).message);
                }
              }}
            >
              <option value="">Override severity…</option>
              {["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"].filter((x) => x !== f.severity).map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          ) : null}
        </div>
      ) : null}

      {p.perms.assign ? (
        <div className="mt-3">
          <label htmlFor="assignee" className="mb-1 flex items-center gap-1 text-xs font-semibold text-muted"><UserPlus className="h-3.5 w-3.5" /> Assign to</label>
          <select id="assignee" data-testid="assignee" className={inputClass} value={f.assigneeId ?? ""} onChange={(e) => onAssign(e.target.value || null)}>
            <option value="">Unassigned</option>
            {p.members.map((m) => <option key={m.userId} value={m.userId}>{m.name} ({m.role.replace("_", " ").toLowerCase()})</option>)}
          </select>
        </div>
      ) : f.assigneeId ? (
        <p className="mt-3 text-xs text-muted">Assigned to {p.members.find((m) => m.userId === f.assigneeId)?.name ?? "—"}</p>
      ) : null}

      <div className="mt-4 border-t border-line pt-3">
        <div className="mb-2 flex items-center gap-1 text-xs font-semibold text-muted"><MessageSquare className="h-3.5 w-3.5" /> Activity</div>
        {timeline.length === 0 ? <p className="text-xs text-muted">No activity yet.</p> : (
          <ol className="space-y-2 text-xs">
            {timeline.map((t, i) => <li key={i} className="border-l-2 border-line pl-2"><div className="text-[10px] text-muted">{fmtDate(t.t)}</div>{t.node}</li>)}
          </ol>
        )}
        {p.perms.comment ? (
          <form
            className="mt-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!comment.trim()) return;
              setBusy(true);
              try {
                await apiFetch(`/api/findings/${f.id}/comments`, { body: { body: comment } });
                setComment("");
                router.refresh();
              } catch (err) {
                toast.push("error", (err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <input className={inputClass} placeholder="Add a comment" value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Comment" />
            <button className={btnClass("secondary", "md")} disabled={busy || !comment.trim()}>Post</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
