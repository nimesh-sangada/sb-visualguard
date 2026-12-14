export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DiffRegion extends Rect {
  index: number;
  changedPixels: number;
}

export interface CompareOptions {
  /** pixelmatch per-pixel colour-distance threshold (0..1). NOT a changed-area percentage. */
  threshold?: number;
  /** When false (default) anti-aliased pixels are detected and NOT counted as changes. */
  includeAA?: boolean;
  /** Mask rectangles in document (image) coordinates; the union is applied to both images. */
  masks?: Rect[];
  /** Tile size used for region grouping. */
  regionTileSize?: number;
  /** Gap in px under which neighbouring change clusters are merged. */
  regionMergeGap?: number;
  maxRegions?: number;
}

export type CompareOutcome =
  | { kind: "COMPARED"; result: CompareResult }
  | { kind: "INCOMPATIBLE"; reason: string; baseline: { width: number; height: number }; current: { width: number; height: number } };

export interface CompareResult {
  algorithmVersion: string;
  config: Required<Omit<CompareOptions, "masks">> & { maskCount: number };
  baseline: { width: number; height: number };
  current: { width: number; height: number };
  canvas: { width: number; height: number };
  dimensionChanged: boolean;
  /** canvas.width * canvas.height */
  totalPixels: number;
  /** pixels excluded by the union of masks (within the canvas) */
  maskedPixels: number;
  /** denominator: totalPixels - maskedPixels */
  comparablePixels: number;
  /** changed pixels in the overlapping (common) area, from pixelmatch */
  overlapChangedPixels: number;
  /** pixels present in only one image (added/removed band), unmasked */
  bandChangedPixels: number;
  /** overlapChangedPixels + bandChangedPixels */
  changedPixels: number;
  /** changedPixels / comparablePixels * 100, or null when everything is masked */
  changedPercent: number | null;
  allMasked: boolean;
  regions: DiffRegion[];
  regionsTruncated: number;
  denominatorDefinition: string;
  /** Visual diff PNG (current image faded, changes red, masks grey, bands pink). */
  diffPng: Buffer;
}

/* ---------------- DOM evidence ---------------- */

export interface HitTestEvidence {
  checked: boolean;
  /** fraction (0..1) of sampled points where another element is on top */
  coveredFraction: number;
  obstructed: boolean;
  obstructorSelector?: string;
  obstructorSig?: string;
  obstructorIgnored?: boolean;
}

export interface DomElementEvidence {
  sig: string;
  selector: string;
  tag: string;
  role?: string;
  testId?: string;
  text?: string;
  rect: Rect;
  visible: boolean;
  position: string;
  zIndex: string;
  overflowX: string;
  display: string;
  opacity: string;
  fontSize: string;
  fontFamily: string;
  color: string;
  backgroundColor: string;
  interactive: boolean;
  critical: boolean;
  required: boolean;
  scrollWidth: number;
  clientWidth: number;
  brokenImage?: boolean;
  hit?: HitTestEvidence;
}

export interface DomSnapshot {
  collectorVersion: string;
  viewport: { width: number; height: number };
  document: { scrollWidth: number; scrollHeight: number; clientWidth: number };
  elements: DomElementEvidence[];
  required: { selector: string; matched: number; visibleMatched: number }[];
  masks: { selector: string; rects: Rect[] }[];
  truncated: boolean;
}

export interface CollectorOptions {
  requiredSelectors: string[];
  maskSelectors: string[];
  ignoreOverlapSelectors: string[];
  criticalSelectors: string[];
  maxElements: number;
  maxHitTests: number;
}

export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";

export type FindingType =
  | "CAPTURE_FAILED"
  | "VISUAL_CHANGE"
  | "REQUIRED_ELEMENT_MISSING"
  | "ELEMENT_OBSTRUCTED"
  | "HORIZONTAL_OVERFLOW"
  | "OFFSCREEN_ELEMENT"
  | "BROKEN_IMAGE"
  | "TEXT_OVERFLOW"
  | "LAYOUT_SHIFT"
  | "DIMENSION_CHANGE"
  | "UNSTABLE_CAPTURE";

/** Evidence strength is categorical and derived from the kind of evidence, never a made-up score. */
export type EvidenceStrength = "HIT_TEST" | "GEOMETRY" | "PIXEL" | "BROWSER";

export interface DetectedFinding {
  type: FindingType;
  severity: Severity;
  title: string;
  description: string;
  preExisting: boolean;
  evidenceStrength: EvidenceStrength;
  selector?: string;
  rect?: Rect;
  evidence: Record<string, unknown>;
}
