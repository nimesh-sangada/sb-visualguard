import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const orgRole = pgEnum("org_role", ["SUPER_ADMIN", "MEMBER"]);
export const projectRole = pgEnum("project_role", ["PROJECT_ADMIN", "REVIEWER", "DEVELOPER", "VIEWER"]);
export const runKind = pgEnum("run_kind", ["BASELINE", "COMPARISON"]);
export const runStatus = pgEnum("run_status", ["QUEUED", "RUNNING", "COMPLETED", "CANCELED"]);
export const captureStatus = pgEnum("capture_status", ["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCELED"]);
export const diffState = pgEnum("diff_state", [
  "NO_CHANGE",
  "CHANGED",
  "NEEDS_REVIEW",
  "INCOMPATIBLE",
  "NO_BASELINE",
  "CAPTURE_FAILED",
  "UNSTABLE",
  "ALL_MASKED",
]);
export const severity = pgEnum("severity", ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"]);
export const reviewState = pgEnum("review_state", ["OPEN", "IN_REVIEW", "CHANGES_REQUESTED", "APPROVED", "RESOLVED"]);
export const envKind = pgEnum("env_kind", ["PRODUCTION", "UAT", "STAGING", "LOCAL_FIXTURE"]);
export const artifactKind = pgEnum("artifact_kind", ["SCREENSHOT", "DIFF", "THUMBNAIL"]);

/* ---------- tenancy & identity ---------- */

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  brandName: text("brand_name").notNull().default("SB VisualGuard"),
  brandColor: text("brand_color").notNull().default("#D71920"),
  logoUrl: text("logo_url"),
  isDemo: boolean("is_demo").notNull().default(false),
  maxPagesPerProject: integer("max_pages_per_project").notNull().default(200),
  maxConcurrency: integer("max_concurrency").notNull().default(2),
  dailyCaptureQuota: integer("daily_capture_quota").notNull().default(2000),
  retentionDays: integer("retention_days").notNull().default(90),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash"),
  isActive: boolean("is_active").notNull().default(true),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: orgRole("role").notNull().default("MEMBER"),
    canCreateProjects: boolean("can_create_projects").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("memberships_org_user_uq").on(t.orgId, t.userId), index("memberships_user_idx").on(t.userId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const invites = pgTable("invites", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  name: text("name").notNull(),
  orgRole: orgRole("org_role").notNull().default("MEMBER"),
  canCreateProjects: boolean("can_create_projects").notNull().default(false),
  tokenHash: text("token_hash").notNull().unique(),
  invitedBy: uuid("invited_by").references(() => users.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/* ---------- projects & configuration ---------- */

export const projects = pgTable(
  "projects",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    clientName: text("client_name").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("ACTIVE"),
    isDemo: boolean("is_demo").notNull().default(false),
    ownerId: uuid("owner_id").references(() => users.id),
    requireSeparateReviewer: boolean("require_separate_reviewer").notNull().default(true),
    activeBaselineVersionId: uuid("active_baseline_version_id").references((): AnyPgColumn => baselineVersions.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("projects_org_idx").on(t.orgId)],
);

export const projectMembers = pgTable(
  "project_members",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: projectRole("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("project_members_uq").on(t.projectId, t.userId), index("project_members_user_idx").on(t.userId)],
);

export const environments = pgTable(
  "environments",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: envKind("kind").notNull(),
    baseUrl: text("base_url").notNull(),
    origin: text("origin").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("environments_project_name_uq").on(t.projectId, t.name)],
);

export const authorizedDomains = pgTable(
  "authorized_domains",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    origin: text("origin").notNull(),
    kind: text("kind").notNull().default("PAGE"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("authorized_domains_uq").on(t.projectId, t.origin)],
);

export const pages = pgTable(
  "pages",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    routeKey: text("route_key").notNull(),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("pages_project_route_uq").on(t.projectId, t.routeKey)],
);

export const deviceProfiles = pgTable(
  "device_profiles",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    deviceScaleFactor: integer("device_scale_factor").notNull().default(1),
    enabled: boolean("enabled").notNull().default(true),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("device_profiles_project_key_uq").on(t.projectId, t.key)],
);

export const captureProfileVersions = pgTable(
  "capture_profile_versions",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    settings: jsonb("settings").notNull(),
    configHash: text("config_hash").notNull(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("capture_profile_versions_uq").on(t.projectId, t.revision)],
);

export const maskRules = pgTable(
  "mask_rules",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    pageId: uuid("page_id").references(() => pages.id, { onDelete: "cascade" }),
    selector: text("selector").notNull(),
    reason: text("reason").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("mask_rules_project_idx").on(t.projectId)],
);

export const requiredElementRules = pgTable(
  "required_element_rules",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    pageId: uuid("page_id").references(() => pages.id, { onDelete: "cascade" }),
    selector: text("selector").notNull(),
    description: text("description").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("required_rules_project_idx").on(t.projectId)],
);

/* ---------- baselines ---------- */

export const baselineVersions = pgTable(
  "baseline_versions",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    sourceRunId: uuid("source_run_id").references((): AnyPgColumn => testRuns.id),
    parentVersionId: uuid("parent_version_id").references((): AnyPgColumn => baselineVersions.id),
    reason: text("reason").notNull(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("baseline_versions_uq").on(t.projectId, t.version)],
);

export const baselineItems = pgTable(
  "baseline_items",
  {
    id: id(),
    baselineVersionId: uuid("baseline_version_id").notNull().references(() => baselineVersions.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    pageId: uuid("page_id").notNull().references(() => pages.id),
    deviceProfileId: uuid("device_profile_id").notNull().references(() => deviceProfiles.id),
    artifactId: uuid("artifact_id").notNull().references((): AnyPgColumn => screenshotArtifacts.id),
    captureJobId: uuid("capture_job_id").notNull().references((): AnyPgColumn => captureJobs.id),
    fingerprint: text("fingerprint").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("baseline_items_uq").on(t.baselineVersionId, t.pageId, t.deviceProfileId)],
);

/* ---------- runs & captures ---------- */

export const testRuns = pgTable(
  "test_runs",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    kind: runKind("kind").notNull(),
    status: runStatus("status").notNull().default("QUEUED"),
    environmentId: uuid("environment_id").notNull().references(() => environments.id),
    baselineVersionId: uuid("baseline_version_id").references(() => baselineVersions.id),
    parentRunId: uuid("parent_run_id").references((): AnyPgColumn => testRuns.id),
    releaseLabel: text("release_label"),
    notes: text("notes"),
    commitId: text("commit_id"),
    configSnapshot: jsonb("config_snapshot").notNull(),
    profileVersionId: uuid("profile_version_id").notNull().references(() => captureProfileVersions.id),
    totalJobs: integer("total_jobs").notNull().default(0),
    cancelRequested: boolean("cancel_requested").notNull().default(false),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("test_runs_project_idx").on(t.projectId, t.createdAt),
    index("test_runs_status_idx").on(t.status),
    uniqueIndex("test_runs_number_uq").on(t.projectId, t.number),
  ],
);

export const captureJobs = pgTable(
  "capture_jobs",
  {
    id: id(),
    runId: uuid("run_id").notNull().references(() => testRuns.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    pageId: uuid("page_id").notNull().references(() => pages.id),
    deviceProfileId: uuid("device_profile_id").notNull().references(() => deviceProfiles.id),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    status: captureStatus("status").notNull().default("QUEUED"),
    attempts: integer("attempts").notNull().default(0),
    targetUrl: text("target_url").notNull(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    httpStatus: integer("http_status"),
    finalUrl: text("final_url"),
    stable: boolean("stable"),
    fingerprint: text("fingerprint"),
    fingerprintData: jsonb("fingerprint_data"),
    timings: jsonb("timings"),
    consoleErrors: jsonb("console_errors"),
    failedRequests: jsonb("failed_requests"),
    blockedRequests: jsonb("blocked_requests"),
    domSnapshot: jsonb("dom_snapshot"),
    artifactId: uuid("artifact_id").references((): AnyPgColumn => screenshotArtifacts.id),
    thumbnailArtifactId: uuid("thumbnail_artifact_id").references((): AnyPgColumn => screenshotArtifacts.id),
    workerId: text("worker_id"),
    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("capture_jobs_run_status_idx").on(t.runId, t.status), index("capture_jobs_project_idx").on(t.projectId)],
);

export const screenshotArtifacts = pgTable(
  "screenshot_artifacts",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    runId: uuid("run_id").notNull().references(() => testRuns.id, { onDelete: "cascade" }),
    captureJobId: uuid("capture_job_id").references((): AnyPgColumn => captureJobs.id, { onDelete: "cascade" }),
    kind: artifactKind("kind").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    sha256: text("sha256").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    contentType: text("content_type").notNull().default("image/png"),
    retainUntil: timestamp("retain_until", { withTimezone: true }),
    legalHold: boolean("legal_hold").notNull().default(false),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("artifacts_project_idx").on(t.projectId), index("artifacts_retain_idx").on(t.retainUntil)],
);

export const comparisons = pgTable(
  "comparisons",
  {
    id: id(),
    runId: uuid("run_id").notNull().references(() => testRuns.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    captureJobId: uuid("capture_job_id").notNull().unique().references(() => captureJobs.id, { onDelete: "cascade" }),
    baselineItemId: uuid("baseline_item_id").references(() => baselineItems.id),
    baselineArtifactId: uuid("baseline_artifact_id").references(() => screenshotArtifacts.id),
    currentArtifactId: uuid("current_artifact_id").references(() => screenshotArtifacts.id),
    diffArtifactId: uuid("diff_artifact_id").references(() => screenshotArtifacts.id),
    diffState: diffState("diff_state").notNull(),
    changedPixels: bigint("changed_pixels", { mode: "number" }),
    comparablePixels: bigint("comparable_pixels", { mode: "number" }),
    maskedPixels: bigint("masked_pixels", { mode: "number" }),
    totalPixels: bigint("total_pixels", { mode: "number" }),
    changedPercent: doublePrecision("changed_percent"),
    dimensionChanged: boolean("dimension_changed").notNull().default(false),
    baselineWidth: integer("baseline_width"),
    baselineHeight: integer("baseline_height"),
    currentWidth: integer("current_width"),
    currentHeight: integer("current_height"),
    algorithmVersion: text("algorithm_version"),
    config: jsonb("config"),
    maskRects: jsonb("mask_rects"),
    warnings: jsonb("warnings"),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("comparisons_run_idx").on(t.runId, t.diffState)],
);

export const diffRegions = pgTable(
  "diff_regions",
  {
    id: id(),
    comparisonId: uuid("comparison_id").notNull().references(() => comparisons.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    x: integer("x").notNull(),
    y: integer("y").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    changedPixels: integer("changed_pixels").notNull(),
  },
  (t) => [index("diff_regions_cmp_idx").on(t.comparisonId)],
);

/* ---------- review ---------- */

export const findings = pgTable(
  "findings",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    runId: uuid("run_id").notNull().references(() => testRuns.id, { onDelete: "cascade" }),
    comparisonId: uuid("comparison_id").references(() => comparisons.id, { onDelete: "cascade" }),
    captureJobId: uuid("capture_job_id").notNull().references(() => captureJobs.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    severity: severity("severity").notNull(),
    originalSeverity: severity("original_severity").notNull(),
    severityOverrideReason: text("severity_override_reason"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    preExisting: boolean("pre_existing").notNull().default(false),
    evidenceStrength: text("evidence_strength").notNull(),
    selector: text("selector"),
    rect: jsonb("rect"),
    evidence: jsonb("evidence").notNull(),
    reviewState: reviewState("review_state").notNull().default("OPEN"),
    assigneeId: uuid("assignee_id").references(() => users.id),
    dueDate: date("due_date"),
    rowVersion: integer("row_version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("findings_project_review_idx").on(t.projectId, t.reviewState),
    index("findings_run_idx").on(t.runId),
    index("findings_assignee_idx").on(t.assigneeId, t.reviewState),
  ],
);

export const reviewDecisions = pgTable(
  "review_decisions",
  {
    id: id(),
    findingId: uuid("finding_id").notNull().references(() => findings.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").notNull().references(() => users.id),
    action: text("action").notNull(),
    fromState: reviewState("from_state").notNull(),
    toState: reviewState("to_state").notNull(),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("review_decisions_finding_idx").on(t.findingId)],
);

export const comments = pgTable(
  "comments",
  {
    id: id(),
    findingId: uuid("finding_id").notNull().references(() => findings.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull().references(() => users.id),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("comments_finding_idx").on(t.findingId)],
);

/* ---------- platform ---------- */

export const schedules = pgTable("schedules", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  environmentId: uuid("environment_id").notNull().references(() => environments.id),
  cron: text("cron").notNull(),
  timezone: text("timezone").notNull().default("UTC"),
  enabled: boolean("enabled").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt)],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    actorId: uuid("actor_id").references(() => users.id),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("audit_org_created_idx").on(t.orgId, t.createdAt), index("audit_project_idx").on(t.projectId)],
);

export const integrationSecretRefs = pgTable("integration_secret_refs", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  provider: text("provider").notNull(),
  /** Reference to an external secret store entry (never the plaintext secret). */
  secretRef: text("secret_ref").notNull(),
  createdAt: createdAt(),
});

export const shareLinks = pgTable("share_links", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  runId: uuid("run_id").notNull().references(() => testRuns.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const workerHeartbeats = pgTable("worker_heartbeats", {
  workerId: text("worker_id").primaryKey(),
  hostname: text("hostname").notNull(),
  version: text("version").notNull(),
  concurrency: integer("concurrency").notNull(),
  activeJobs: integer("active_jobs").notNull().default(0),
  browserVersion: text("browser_version"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
  meta: jsonb("meta").notNull().default({}),
});
