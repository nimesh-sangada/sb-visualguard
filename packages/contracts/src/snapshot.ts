import type { CaptureSettings } from "./schemas";
import type { RunKind } from "./enums";

/** Immutable configuration captured when a run is created. The worker reads only this. */
export interface RunConfigSnapshot {
  version: 1;
  kind: RunKind;
  environment: { id: string; name: string; kind: string; baseUrl: string; origin: string };
  authorizedOrigins: string[];
  assetOrigins: string[];
  settings: CaptureSettings;
  profileRevision: number;
  configHash: string;
  retentionDays: number;
  pages: { id: string; routeKey: string; name: string; maskSelectors: string[]; requiredSelectors: string[] }[];
  devices: { id: string; key: string; name: string; width: number; height: number; deviceScaleFactor: number }[];
  baselineVersion: { id: string; version: number } | null;
}

