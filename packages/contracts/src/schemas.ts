import { z } from "zod";
import { CAPTURE_MODES, ENV_KINDS, PROJECT_ROLES, REVIEW_ACTIONS } from "./enums";

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const routeKeySchema = z
  .string()
  .trim()
  .max(512)
  .regex(/^\/[A-Za-z0-9\-._~!$&'()*+,;=:@/%]*$/, "Route must start with / and contain only URL path characters")
  .refine((s) => !s.includes("//") && !s.includes(".."), "Route must not contain // or ..");

export const baseUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((s) => {
    try {
      const u = new URL(s);
      return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
    } catch {
      return false;
    }
  }, "Must be an http(s) URL without embedded credentials");

export const loginSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).max(256) });

export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters")
  .max(256)
  .refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), "Include letters and numbers");

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: trimmed(120),
  orgRole: z.enum(["SUPER_ADMIN", "MEMBER"]).default("MEMBER"),
  canCreateProjects: z.boolean().default(false),
});

export const acceptInviteSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema, name: trimmed(120).optional() });

export const createProjectSchema = z.object({
  clientName: trimmed(120),
  name: trimmed(120),
  productionUrl: baseUrlSchema,
  uatUrl: baseUrlSchema.optional().or(z.literal("").transform(() => undefined)),
  pages: z.array(z.object({ routeKey: routeKeySchema, name: trimmed(120).optional() })).max(200).default([]),
  useDefaultDevices: z.boolean().default(true),
});

export const updateProjectSchema = z.object({
  name: trimmed(120).optional(),
  clientName: trimmed(120).optional(),
  status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  requireSeparateReviewer: z.boolean().optional(),
});

export const pagesSchema = z.object({
  pages: z.array(z.object({ routeKey: routeKeySchema, name: trimmed(120).optional() })).min(1).max(200),
});

export const environmentSchema = z.object({
  name: trimmed(60),
  kind: z.enum(ENV_KINDS),
  baseUrl: baseUrlSchema,
});

export const deviceProfileSchema = z.object({
  key: z.string().trim().regex(/^[a-z0-9-]{1,32}$/),
  name: trimmed(60),
  width: z.number().int().min(320).max(2560),
  height: z.number().int().min(320).max(2560),
  enabled: z.boolean().default(true),
});

export const captureSettingsSchema = z.object({
  captureMode: z.enum(CAPTURE_MODES),
  readinessSelector: z.string().trim().max(300).optional().or(z.literal("").transform(() => undefined)),
  lazyScroll: z.boolean(),
  consentSelector: z.string().trim().max(300).optional().or(z.literal("").transform(() => undefined)),
  maxPageHeight: z.number().int().min(900).max(30000),
  stabilityChecks: z.number().int().min(1).max(4),
  ignoreBelowPercent: z.number().min(0).max(100),
  reviewAbovePercent: z.number().min(0).max(100),
  pixelThreshold: z.number().min(0).max(1),
  ignoreOverlapSelectors: z.array(z.string().trim().min(1).max(300)).max(30),
  criticalSelectors: z.array(z.string().trim().min(1).max(300)).max(30),
});
export type CaptureSettings = z.infer<typeof captureSettingsSchema>;

export const DEFAULT_CAPTURE_SETTINGS: CaptureSettings = {
  captureMode: "fullPage",
  lazyScroll: true,
  maxPageHeight: 12000,
  stabilityChecks: 2,
  ignoreBelowPercent: 0.1,
  reviewAbovePercent: 1,
  pixelThreshold: 0.1,
  ignoreOverlapSelectors: [],
  criticalSelectors: [],
};

export const maskRuleSchema = z.object({
  selector: z.string().trim().min(1).max(300),
  reason: trimmed(200),
  pageId: z.string().uuid().optional().nullable(),
});

export const requiredElementSchema = z.object({
  selector: z.string().trim().min(1).max(300),
  description: trimmed(200),
  pageId: z.string().uuid().optional().nullable(),
});

export const createRunSchema = z.object({
  kind: z.enum(["BASELINE", "COMPARISON"]),
  environmentId: z.string().uuid(),
  pageIds: z.array(z.string().uuid()).min(1).max(200).optional(),
  deviceIds: z.array(z.string().uuid()).min(1).max(20).optional(),
  releaseLabel: trimmed(80).optional(),
  notes: z.string().trim().max(2000).optional(),
  commitId: z.string().trim().max(80).optional(),
  baselineVersionId: z.string().uuid().optional(),
  parentRunId: z.string().uuid().optional(),
});

export const reviewSchema = z.object({
  action: z.enum(REVIEW_ACTIONS),
  reason: z.string().trim().max(2000).optional(),
});

export const commentSchema = z.object({ body: trimmed(4000) });
export const assignSchema = z.object({ assigneeId: z.string().uuid().nullable(), dueDate: z.string().date().optional().nullable() });

export const approveBaselineSchema = z.object({
  runId: z.string().uuid(),
  captureJobIds: z.array(z.string().uuid()).min(1).max(2000),
  reason: trimmed(500),
  expectedActiveVersionId: z.string().uuid().nullable(),
});

export const promoteSchema = z.object({
  runId: z.string().uuid(),
  comparisonIds: z.array(z.string().uuid()).min(1).max(2000),
  reason: trimmed(500),
  expectedActiveVersionId: z.string().uuid().nullable(),
});

export const activateBaselineSchema = z.object({
  versionId: z.string().uuid(),
  reason: trimmed(500),
  expectedActiveVersionId: z.string().uuid().nullable(),
});

export const memberSchema = z.object({ userId: z.string().uuid(), role: z.enum(PROJECT_ROLES) });

export const overrideFindingSchema = z.object({
  severity: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"]),
  reason: trimmed(500),
});

export const shareLinkSchema = z.object({ expiresInHours: z.number().int().min(1).max(24 * 30) });

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
