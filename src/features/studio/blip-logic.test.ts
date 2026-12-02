import { describe, expect, it } from "vitest";
import {
  type BlipDraft,
  canvasChecks,
  canvasLabel,
  draftToSpec,
  formatOf,
  scenesLeft,
} from "./blip-logic";
import { layoutVisual } from "./render/layout";
import type { Measure } from "./render/text-fit";
import { type BrandSnapshot, toVisual } from "./visual-spec";

// ~0.55 em a character: enough to fit text the way the canvas would.
const measure: Measure = (t, f) => t.length * f.size * 0.55;
const BRAND: BrandSnapshot = {
  name: "OBU",
  palette: [
    { role: "text", hex: "#0B0B0C" },
    { role: "bg", hex: "#F4F1EA" },
    { role: "primary", hex: "#9DB0A0" },
    { role: "accent", hex: "#F2684F" },
  ],
  fonts: {
    heading: { family: "Fraunces", weight: 500 },
    body: { family: "Inter Tight", weight: 400 },
  },
};
const slide = (o: Partial<BlipDraft["slides"][number]> = {}) => ({
  layout: "cover" as const,
  headline: "40% off every plan",
  small: "",
  number: "",
  items: [],
  fact: "",
  big: false,
  photo: null,
  ...o,
});

describe("Design with Blip in the app", () => {
  it("a draft becomes a post with alt text, fact and big kept", () => {
    const spec = draftToSpec(
      {
        style: "light",
        bg: null,
        slides: [
          slide({
            layout: "quote",
            headline: "GLP-1 is a shortcut",
            small: "Myth",
            fact: "It works with a plan.",
            big: true,
          }),
        ],
      },
      { size: "4:5", brand: BRAND },
      measure,
    );
    expect(spec.slides[0]).toMatchObject({
      layout: "quote",
      fact: "It works with a plan.",
      big: true,
      small: "Myth",
    });
    expect(spec.slides[0].alt).toContain("GLP-1 is a shortcut");
    expect(spec.slides[0].alt).toContain("It works with a plan.");
    expect(formatOf(spec)).toBe("post");
    expect(formatOf({ ...spec, slides: [...spec.slides, spec.slides[0]] })).toBe("carousel");
  });

  it("checks: readable, AA, and an off-palette colour is flagged", () => {
    const spec = draftToSpec(
      { style: "brand", bg: "#3D2A6B", slides: [slide()] },
      { size: "4:5", brand: BRAND },
      measure,
    );
    const drawings = spec.slides.map((_, i) => layoutVisual(toVisual(spec, i), measure));
    const checks = canvasChecks(spec, drawings);
    expect(checks.find((c) => c.id === "contrast")?.ok).toBe(true);
    expect(checks.find((c) => c.id === "colour")).toMatchObject({
      ok: false,
      label: "Not a brand colour (#3D2A6B)",
    });
    const own = draftToSpec(
      { style: "light", bg: null, slides: [slide()] },
      { size: "4:5", brand: BRAND },
      measure,
    );
    expect(
      canvasChecks(own, [layoutVisual(toVisual(own, 0), measure)]).some((c) => c.id === "colour"),
    ).toBe(false);
  });

  it("scenes left and the canvas label", () => {
    expect(scenesLeft(173 * 12)).toBe(45);
    expect(canvasLabel(1, 2)).toBe("Option 1 · Version 2");
    expect(canvasLabel(null, 3)).toBe("Version 3");
  });
});
