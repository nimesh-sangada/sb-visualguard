export * from "./types";
export { compareImages, buildMask, decodePng, ALGORITHM_VERSION, DEFAULT_COMPARE_OPTIONS } from "./compare";
export { clusterRegions, rectsIntersect } from "./regions";
export { analyzeDom, maskWarnings, maskRectsFromSnapshots } from "./dom-analysis";
export {
  classifyComparison,
  DEFAULT_CHANGE_POLICY,
  SEVERITY_RANK,
  type ChangePolicy,
  type DiffState,
  type Classification,
} from "./classify";
export { DOM_COLLECTOR_JS, COLLECTOR_VERSION, buildCollectorExpression, DEFAULT_CRITICAL_SELECTORS } from "./dom-collector";
export { makeThumbnail, sha256 } from "./util";
