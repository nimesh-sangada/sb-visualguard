export const ORG_ROLES = ["SUPER_ADMIN", "MEMBER"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PROJECT_ROLES = ["PROJECT_ADMIN", "REVIEWER", "DEVELOPER", "VIEWER"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const RUN_KINDS = ["BASELINE", "COMPARISON"] as const;
export type RunKind = (typeof RUN_KINDS)[number];

export const RUN_STATUSES = ["QUEUED", "RUNNING", "COMPLETED", "CANCELED"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const CAPTURE_STATUSES = ["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCELED"] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

export const DIFF_STATES = [
  "NO_CHANGE",
  "CHANGED",
  "NEEDS_REVIEW",
  "INCOMPATIBLE",
  "NO_BASELINE",
  "CAPTURE_FAILED",
  "UNSTABLE",
  "ALL_MASKED",
] as const;
export type DiffStateT = (typeof DIFF_STATES)[number];

export const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"] as const;
export type SeverityT = (typeof SEVERITIES)[number];

export const REVIEW_STATES = ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED", "APPROVED", "RESOLVED"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export const REVIEW_ACTIONS = ["APPROVE", "REQUEST_CHANGES", "MARK_READY", "RESOLVE", "REOPEN"] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

export const CAPTURE_MODES = ["viewport", "fullPage"] as const;
export type CaptureMode = (typeof CAPTURE_MODES)[number];

export const ENV_KINDS = ["PRODUCTION", "UAT", "STAGING", "LOCAL_FIXTURE"] as const;
export type EnvKind = (typeof ENV_KINDS)[number];

export const READINESS = ["READY", "BLOCKED", "INCOMPLETE", "PENDING_REVIEW", "IN_PROGRESS", "NOT_APPLICABLE"] as const;
export type Readiness = (typeof READINESS)[number];

export const DEFAULT_DEVICES = [
  { key: "desktop", name: "Desktop", width: 1440, height: 900 },
  { key: "tablet", name: "Tablet", width: 768, height: 1024 },
  { key: "mobile", name: "Mobile", width: 390, height: 844 },
] as const;

export const SEVERITY_ORDER: Record<SeverityT, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1, INFO: 0 };
export const BLOCKING_SEVERITIES: SeverityT[] = ["CRITICAL", "HIGH"];
