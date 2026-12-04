import { describe, expect, it } from "vitest";
import { layoutVisual } from "./render/layout";
import type { Measure } from "./render/text-fit";
import { altText, buildOptions, snapshotBrand, toVisual, type VisualSpec } from "./visual-spec";
import {
  applyShortened,
  contentKey,
  defaultTicks,
  isOutdated,
  makeLabel,
  overflowOf,
  reflow,
  targetFor,
  targetOf,
} from "./versions-logic";

const measure: Measure = (t, f) => [...t].length * f.size * 0.55;
const brand = snapshotBrand({
  name: "Acme",
  palette: [
    { role: "text", hex: "#111111" },
    { role: "bg", hex: "#F5F1EA" },
    { role: "primary", hex: "#9DB09C" },
    { role: "accent", hex: "#E0533D" },
  ],
  fonts: { heading: { family: "Inter", weight: 600 }, body: { family: "Inter", weight: 400 } },
  logo: { bucket: "client-logos", path: "acme.png" },
});
const carousel: VisualSpec = (() => {
  const o = buildOptions(
    {
      pillar: "Myth-busting",
      headlines: ["Myth vs fact: sleep is a shortcut", "b", "c", "d"],
      small: "Swipe",
      label: "Myth",
      number: null,
      points: ["It’s a habit", "It takes time", "Ask a clinician"],
    },
    { size: "4:5", format: "carousel", brand },
  )[0];
  return { ...o, slides: o.slides.map((s, i) => ({ ...s, alt: altText(o, i, measure) })) };
})();

describe("targets", () => {
  it("keeps slides where the platform takes them, a 16:9 for X", () => {
    expect(targetFor("linkedin", true)).toMatchObject({
      size: "doc",
      format: "document",
      cardFormat: "document",
    });
    expect(targetFor("linkedin", false)).toMatchObject({
      size: "1:1",
      format: "post",
      cardFormat: "image",
    });
    expect(targetFor("tiktok", true)).toMatchObject({
      size: "9:16",
      format: "cover",
      cardFormat: "video",
    });
    expect(targetFor("story", true)).toMatchObject({
      platform: "instagram",
      size: "9:16",
      format: "story",
    });
    expect(targetFor("x", false)).toMatchObject({ size: "16:9", meta: "16:9" });
    expect(targetFor("facebook", false)).toMatchObject({ size: "1:1" });
  });
  it("knows which target the original is", () => {
    expect(targetOf({ platform: "instagram", format: "carousel", spec: { size: "4:5" } })).toBe(
      "instagram",
    );
    expect(targetOf({ platform: "instagram", format: "story", spec: { size: "9:16" } })).toBe(
      "story",
    );
    expect(targetOf({ platform: "linkedin", format: "post", spec: { size: "4:5" } })).toBeNull();
    expect(targetOf({ platform: null, format: "post", spec: { size: "4:5" } })).toBeNull();
  });
  it("ticks TikTok and LinkedIn for an Instagram post (19l), never the original or one already made", () => {
    expect(defaultTicks("instagram", [])).toEqual(["tiktok", "linkedin"]);
    expect(defaultTicks("instagram", ["tiktok"])).toEqual(["linkedin"]);
    expect(defaultTicks("linkedin", [])).toEqual(["instagram", "story"]);
    expect(makeLabel(1)).toBe("Make 1 version");
    expect(makeLabel(2)).toBe("Make 2 versions");
  });
});

describe("reflow", () => {
  it("a TikTok cover takes the first slide at 9:16 and remembers its source", () => {
    const { spec, overflow } = reflow(carousel, targetFor("tiktok", true), "v-1", measure);
    expect(spec.size).toBe("9:16");
    expect(spec.slides).toHaveLength(1);
    expect(spec.slides[0].headline).toBe(carousel.slides[0].headline);
    expect(spec.style).toBe(carousel.style);
    expect(spec.source).toEqual({ id: "v-1", key: contentKey(carousel) });
    expect(overflow).toEqual([]);
  });
  it("a LinkedIn document keeps every slide; auto alt text follows, hand-written alt text stays", () => {
    const hand = {
      ...carousel,
      slides: carousel.slides.map((s, i) => (i === 1 ? { ...s, alt: "Mine" } : s)),
    };
    const { spec } = reflow(hand, targetFor("linkedin", true), "v-1", measure);
    expect(spec.size).toBe("doc");
    expect(spec.slides).toHaveLength(carousel.slides.length);
    expect(spec.slides[1].alt).toBe("Mine");
    expect(spec.slides[0].alt).toBe(altText(spec, 0, measure));
  });
  it("lays out at 16:9 and every existing size", () => {
    for (const id of ["instagram", "tiktok", "linkedin", "story", "facebook", "x"] as const) {
      const { spec } = reflow(carousel, targetFor(id, true), "v-1", measure);
      const d = layoutVisual(toVisual(spec, 0), measure);
      expect(d.width).toBeGreaterThan(0);
      if (id === "x") expect([d.width, d.height]).toEqual([1600, 900]);
    }
  });
  it("finds a headline that no longer fits, with a character budget; Blip's shorter line fixes it", () => {
    const long = {
      ...carousel,
      slides: [
        {
          ...carousel.slides[0],
          headline: Array(40).fill("Longer words that keep going").join(" "),
        },
        ...carousel.slides.slice(1),
      ],
    };
    const { spec, overflow } = reflow(long, targetFor("x", true), "v-1", measure);
    expect(overflow).toHaveLength(1);
    expect(overflow[0].slide).toBe(0);
    expect(overflow[0].max).toBeGreaterThanOrEqual(8);
    expect(overflow[0].max).toBeLessThan(long.slides[0].headline.length);
    const fixed = applyShortened(spec, overflow, ["Myth vs fact: a shortcut"], measure);
    expect(fixed.shortened).toEqual([0]);
    expect(fixed.spec.slides[0].headline).toBe("Myth vs fact: a shortcut");
    expect(overflowOf(fixed.spec, measure)).toEqual([]);
    expect(applyShortened(spec, overflow, [null], measure).shortened).toEqual([]);
  });
});

describe("outdated", () => {
  it("changes when the words, style or photo change, not the size or alt text", () => {
    const { spec } = reflow(carousel, targetFor("tiktok", true), "v-1", measure);
    expect(isOutdated(spec, carousel)).toBe(false);
    expect(isOutdated(spec, { ...carousel, size: "1:1" })).toBe(false);
    expect(
      isOutdated(spec, { ...carousel, slides: carousel.slides.map((s) => ({ ...s, alt: "x" })) }),
    ).toBe(false);
    expect(
      isOutdated(spec, { ...carousel, style: carousel.style === "dark" ? "light" : "dark" }),
    ).toBe(true);
    expect(
      isOutdated(spec, {
        ...carousel,
        slides: [{ ...carousel.slides[0], headline: "New" }, ...carousel.slides.slice(1)],
      }),
    ).toBe(true);
    expect(isOutdated({ ...carousel }, carousel)).toBe(false); // not a version
  });
});
