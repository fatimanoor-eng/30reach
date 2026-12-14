// Round D (15 Dec 2026, phone kits 8009–8016): rules the phone views follow, and a guard: icons are real icons
// (lucide), never text characters drawn as icons.
import { describe, expect, it } from "vitest";
import { feedCut, gridTiles } from "../review-rules";
import { fbCollage, slidesOf } from "./shape";

const sources = import.meta.glob(["./*.tsx", "../PhoneFrame.tsx", "../PinLayer.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("phone views draw icons with icons, not characters", () => {
  // ▷ ▶ ♪ ♫ ← → ‹ › ··· • ✕ ×: text standing in for an icon.
  const ICON_CHARS = /[▷▶►♪♫←→‹›✕×•]|···/;
  it.each(Object.keys(sources))("%s", (file) => {
    // Comments may name them; the markup may not.
    const code = sources[file]
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l))
      .join("\n");
    expect(code).not.toMatch(ICON_CHARS);
  });
  it("found the views", () => {
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(9);
  });
});

describe("Facebook's photo collage (kit 8012:210)", () => {
  it("one alone, two side by side", () => {
    expect(fbCollage(0)).toEqual({ shown: 0, more: 0 });
    expect(fbCollage(1)).toEqual({ shown: 1, more: 0 });
    expect(fbCollage(2)).toEqual({ shown: 2, more: 0 });
  });
  it("three or more: one over two, +N on the last", () => {
    expect(fbCollage(3)).toEqual({ shown: 3, more: 0 });
    expect(fbCollage(6)).toEqual({ shown: 3, more: 3 });
    expect(fbCollage(10)).toEqual({ shown: 3, more: 7 });
  });
});

describe("profile grids (kits): this post first, then the link's posts, then grey", () => {
  it("fills 12 tiles", () => {
    const tiles = gridTiles("this", ["a", "b"], 12);
    expect(tiles).toHaveLength(12);
    expect(tiles[0]).toEqual({ kind: "current", item: "this" });
    expect(tiles.slice(1, 3).map((t) => t.kind)).toEqual(["other", "other"]);
    expect(tiles.slice(3).every((t) => t.kind === "empty")).toBe(true);
  });
});

describe("feed captions are cut the way each kit shows them", () => {
  const text =
    "What if hunger was never really the problem? Swipe to see what’s really happening in your body, and why it’s not about willpower. #GLP1 #OurBestUs";
  it("Instagram: about 90 characters, then “… more”", () => {
    const cut = feedCut(text, 90, 2);
    expect(cut.cut).toBe(true);
    expect(cut.text.length).toBeLessThanOrEqual(90);
  });
  it("a short caption isn't cut", () => {
    expect(feedCut("Small steps.", 70, 2).cut).toBe(false);
  });
});

describe("a PDF's slides are its pages (pins on LinkedIn documents)", () => {
  it("one slide per page", () => {
    const pdf = { key: "d", type: "pdf" as const, url: null, width: 1, height: 1, pages: 4 };
    expect(slidesOf([pdf])).toHaveLength(4);
  });
});
