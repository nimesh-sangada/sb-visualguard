import { describe, expect, it } from "vitest";
import { analyzeDom, maskWarnings, type DomElementEvidence, type DomSnapshot } from "../src/index.js";

function el(p: Partial<DomElementEvidence> & { sig: string }): DomElementEvidence {
  return {
    selector: p.sig, tag: "div", rect: { x: 0, y: 0, width: 100, height: 40 }, visible: true, position: "static",
    zIndex: "auto", overflowX: "visible", display: "block", opacity: "1", fontSize: "16px", fontFamily: "Inter",
    color: "rgb(0,0,0)", backgroundColor: "rgba(0,0,0,0)", interactive: false, critical: false, required: false,
    scrollWidth: 100, clientWidth: 100, ...p,
  };
}

function snap(elements: DomElementEvidence[], extra: Partial<DomSnapshot> = {}): DomSnapshot {
  return {
    collectorVersion: "t", viewport: { width: 390, height: 844 },
    document: { scrollWidth: 390, scrollHeight: 1600, clientWidth: 390 }, elements, required: [], masks: [], truncated: false,
    ...extra,
  };
}

const submit = (obstructed: boolean, ignored = false) =>
  el({
    sig: '[data-testid="submit"]', tag: "button", interactive: true, critical: true,
    rect: { x: 20, y: 900, width: 350, height: 48 }, text: "Send enquiry",
    hit: { checked: true, coveredFraction: obstructed ? 0.8 : 0, obstructed, obstructorSelector: obstructed ? ".sticky-cta" : undefined, obstructorSig: obstructed ? ".sticky-cta" : undefined, obstructorIgnored: ignored },
  });
const sticky = el({ sig: ".sticky-cta", tag: "a", position: "relative", zIndex: "5", rect: { x: 10, y: 890, width: 370, height: 56 } });

describe("analyzeDom", () => {
  it("detects a responsive CTA overlap with hit-test evidence", () => {
    const f = analyzeDom(snap([submit(true), sticky]), snap([submit(false), sticky]));
    const o = f.find((x) => x.type === "ELEMENT_OBSTRUCTED");
    expect(o).toBeDefined();
    expect(o!.severity).toBe("CRITICAL");
    expect(o!.preExisting).toBe(false);
    expect(o!.evidenceStrength).toBe("HIT_TEST");
    expect(o!.evidence).toMatchObject({ coveredFraction: 0.8, obstructor: { selector: ".sticky-cta" } });
  });

  it("excludes an intended overlay configured as ignore-overlap", () => {
    const f = analyzeDom(snap([submit(true, true), sticky]), null);
    expect(f.find((x) => x.type === "ELEMENT_OBSTRUCTED")).toBeUndefined();
  });

  it("labels issues already present in the baseline as pre-existing", () => {
    const f = analyzeDom(snap([submit(true), sticky]), snap([submit(true), sticky]));
    const o = f.find((x) => x.type === "ELEMENT_OBSTRUCTED")!;
    expect(o.preExisting).toBe(true);
    expect(o.severity).toBe("LOW");
  });

  it("flags newly missing required elements as critical", () => {
    const cur = snap([], { required: [{ selector: '[data-testid="hero-cta"]', matched: 0, visibleMatched: 0 }] });
    const base = snap([], { required: [{ selector: '[data-testid="hero-cta"]', matched: 1, visibleMatched: 1 }] });
    const f = analyzeDom(cur, base);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ type: "REQUIRED_ELEMENT_MISSING", severity: "CRITICAL", preExisting: false });
  });

  it("detects horizontal overflow and lists offenders", () => {
    const wide = el({ sig: ".promo", rect: { x: 0, y: 100, width: 520, height: 80 } });
    const f = analyzeDom(snap([wide], { document: { scrollWidth: 520, scrollHeight: 1000, clientWidth: 390 } }), snap([]));
    const o = f.find((x) => x.type === "HORIZONTAL_OVERFLOW")!;
    expect(o.severity).toBe("HIGH");
    expect((o.evidence.offenders as { selector: string }[])[0]!.selector).toBe(".promo");
  });

  it("detects broken images and clipped text", () => {
    const img = el({ sig: "img.hero", tag: "img", brokenImage: true });
    const txt = el({ sig: ".title", text: "Very long title", overflowX: "hidden", scrollWidth: 300, clientWidth: 200 });
    const types = analyzeDom(snap([img, txt]), null).map((x) => x.type);
    expect(types).toContain("BROKEN_IMAGE");
    expect(types).toContain("TEXT_OVERFLOW");
  });

  it("reports aggregated layout shifts against baseline", () => {
    const b = el({ sig: "h1", tag: "h1", rect: { x: 0, y: 100, width: 300, height: 40 } });
    const c = el({ sig: "h1", tag: "h1", rect: { x: 0, y: 160, width: 300, height: 40 } });
    const f = analyzeDom(snap([c]), snap([b]));
    expect(f.find((x) => x.type === "LAYOUT_SHIFT")?.evidence.total).toBe(1);
  });

  it("warns about missing and unexpected mask matches", () => {
    const w = maskWarnings(
      snap([], { masks: [{ selector: ".clock", rects: [] }, { selector: ".carousel", rects: [{ x: 0, y: 0, width: 1, height: 1 }] }] }),
      snap([], { masks: [{ selector: ".clock", rects: [{ x: 0, y: 0, width: 1, height: 1 }] }, { selector: ".carousel", rects: [] }] }),
    );
    expect(w).toHaveLength(2);
  });
});
