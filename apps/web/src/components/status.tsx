import { cx } from "./ui";

type Tone = "gray" | "green" | "red" | "redSolid" | "amber" | "blue" | "purple" | "orange";
const TONES: Record<Tone, string> = {
  gray: "bg-gray-100 text-gray-700 ring-gray-200",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  red: "bg-red-50 text-red-800 ring-red-200",
  redSolid: "bg-brand text-white ring-brand",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
  purple: "bg-violet-50 text-violet-800 ring-violet-200",
  orange: "bg-orange-50 text-orange-800 ring-orange-200",
};

export function Chip({ tone, children, className, pulse, title }: { tone: Tone; children: React.ReactNode; className?: string; pulse?: boolean; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset", TONES[tone], className)}>
      {pulse ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" aria-hidden /> : null}
      {children}
    </span>
  );
}

const CAPTURE: Record<string, [Tone, string]> = {
  QUEUED: ["gray", "Queued"],
  RUNNING: ["blue", "Capturing"],
  SUCCEEDED: ["green", "Captured"],
  FAILED: ["red", "Capture failed"],
  CANCELED: ["gray", "Canceled"],
};
export function CaptureChip({ status }: { status: string }) {
  const [t, l] = CAPTURE[status] ?? ["gray", status];
  return <Chip tone={t} pulse={status === "RUNNING"}>{l}</Chip>;
}

export const DIFF_LABEL: Record<string, [Tone, string]> = {
  NO_CHANGE: ["green", "No change"],
  CHANGED: ["amber", "Changed"],
  NEEDS_REVIEW: ["orange", "Needs review"],
  INCOMPATIBLE: ["purple", "Incompatible"],
  NO_BASELINE: ["gray", "No baseline"],
  CAPTURE_FAILED: ["red", "Capture failed"],
  UNSTABLE: ["amber", "Unstable"],
  ALL_MASKED: ["purple", "All masked"],
};
export function DiffChip({ state }: { state: string }) {
  const [t, l] = DIFF_LABEL[state] ?? ["gray", state];
  return <Chip tone={t}>{l}</Chip>;
}

const SEV: Record<string, [Tone, string]> = {
  CRITICAL: ["redSolid", "Critical"],
  HIGH: ["red", "High"],
  MEDIUM: ["amber", "Medium"],
  LOW: ["blue", "Low"],
  INFO: ["gray", "Info"],
};
export function SeverityChip({ severity }: { severity: string }) {
  const [t, l] = SEV[severity] ?? ["gray", severity];
  return <Chip tone={t}>{l}</Chip>;
}

const REVIEW: Record<string, [Tone, string]> = {
  OPEN: ["gray", "Open"],
  IN_REVIEW: ["blue", "Ready for review"],
  CHANGES_REQUESTED: ["red", "Changes requested"],
  APPROVED: ["green", "Approved"],
  RESOLVED: ["green", "Resolved"],
};
export function ReviewChip({ state }: { state: string }) {
  const [t, l] = REVIEW[state] ?? ["gray", state];
  return <Chip tone={t}>{l}</Chip>;
}

const READY: Record<string, [Tone, string]> = {
  READY: ["green", "Ready to release"],
  BLOCKED: ["redSolid", "Blocked"],
  INCOMPLETE: ["purple", "Incomplete"],
  PENDING_REVIEW: ["amber", "Pending review"],
  IN_PROGRESS: ["blue", "In progress"],
  NOT_APPLICABLE: ["gray", "Baseline capture"],
};
export function ReadinessChip({ readiness, large }: { readiness: string; large?: boolean }) {
  const [t, l] = READY[readiness] ?? ["gray", readiness];
  return (
    <Chip tone={t} pulse={readiness === "IN_PROGRESS"} className={large ? "px-3 py-1 text-sm" : undefined}>
      {l}
    </Chip>
  );
}

const RUN: Record<string, [Tone, string]> = {
  QUEUED: ["gray", "Queued"],
  RUNNING: ["blue", "Running"],
  COMPLETED: ["green", "Completed"],
  CANCELED: ["gray", "Canceled"],
};
export function RunStatusChip({ status }: { status: string }) {
  const [t, l] = RUN[status] ?? ["gray", status];
  return <Chip tone={t} pulse={status === "RUNNING"}>{l}</Chip>;
}

export const FINDING_LABEL: Record<string, string> = {
  CAPTURE_FAILED: "Capture failed",
  VISUAL_CHANGE: "Visual change",
  REQUIRED_ELEMENT_MISSING: "Required element missing",
  ELEMENT_OBSTRUCTED: "Element obstructed",
  HORIZONTAL_OVERFLOW: "Horizontal overflow",
  OFFSCREEN_ELEMENT: "Off-screen element",
  BROKEN_IMAGE: "Broken image",
  TEXT_OVERFLOW: "Text overflow",
  LAYOUT_SHIFT: "Layout shift",
  DIMENSION_CHANGE: "Dimension change",
  UNSTABLE_CAPTURE: "Unstable capture",
};
