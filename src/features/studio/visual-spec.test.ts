import { describe, expect, it } from "vitest";
import {
  addSlide,
  applyOption,
  isPicked,
  moveSlide,
  postKind,
  removeSlide,
  setPhoto,
  setStyle,
  slidesLabel,
  updateSlide,
  versionLine,
} from "./maker-logic";
import type { Measure } from "./render/text-fit";
import {
  altText,
  buildOptions,
  changeNote,
  formatFor,
  type OptionText,
  pickLayouts,
  snapshotBrand,
  type VisualSpec,
  weekLine,
  whyThisPost,
} from "./visual-spec";

const measure: Measure = (t, f) => [...t].length * f.size * 0.55;

const brand = snapshotBrand({
  name: "Acme",
  palette: [
    { role: "text", hex: "#111111" },
    { role: "bg", hex: "#F5F1EA" },
    { role: "primary", hex: "#9DB09C" },
    { role: "accent", hex: "#E0533D" },
  ],
  fonts: {
    heading: { family: "Inter", weight: 600 },
    body: { family: "Inter", weight: 400 },
  },
  logo: { bucket: "client-logos", path: "acme.png" },
});

const text: OptionText = {
  pillar: "Myth-busting",
  headlines: ["Myth vs fact: sleep", "Is sleep a shortcut?", "Sleep, explained", "Real talk"],
  small: "Swipe",
  label: "Myth",
  number: { value: "12+", label: "weeks to see steady results" },
  points: ["It’s a habit", "It takes time", "Ask a clinician"],
};
const base = { size: "4:5" as const, format: "carousel" as const, brand };

describe("formatFor", () => {
  it("maps a card's format to the visual's format and size", () => {
    expect(formatFor("instagram", "carousel")).toEqual({ format: "carousel", size: "4:5" });
    expect(formatFor("linkedin", "document")).toEqual({ format: "document", size: "doc" });
    expect(formatFor("instagram", "story")).toEqual({ format: "story", size: "9:16" });
    expect(formatFor("tiktok", "video")).toEqual({ format: "cover", size: "9:16" });
    expect(formatFor("instagram", "reel")).toEqual({ format: "cover", size: "9:16" });
    expect(formatFor("linkedin", "image")).toEqual({ format: "post", size: "1:1" });
    expect(formatFor("instagram", "image")).toEqual({ format: "post", size: "4:5" });
    expect(formatFor(null, null)).toEqual({ format: "post", size: "4:5" });
  });
});

describe("options and Shuffle", () => {
  it("makes 4 options with different layouts, styles in turn", () => {
    const opts = buildOptions(text, base);
    expect(opts).toHaveLength(4);
    expect(new Set(opts.map((o) => o.slides[0].layout)).size).toBe(4);
    expect(opts.map((o) => o.style)).toEqual(["dark", "light", "brand", "light"]);
    // a carousel: cover + one slide per point
    expect(opts[0].slides).toHaveLength(1 + text.points.length);
  });

  it("uses only layouts that have what they need", () => {
    const bare = { ...text, number: null, points: [] };
    const l = pickLayouts(bare, { hasPhoto: false });
    expect(l).not.toContain("number");
    expect(l).not.toContain("list");
    expect(l).not.toContain("photo");
    expect(l).toHaveLength(4);
  });

  it("Shuffle doesn't repeat the layouts shown last when others are left", () => {
    const first = buildOptions(text, { ...base, photo: { bucket: "b", path: "p.jpg" } });
    const shown = first[0].shown!;
    const next = buildOptions(
      text,
      { ...base, photo: { bucket: "b", path: "p.jpg" } },
      { avoid: shown, turn: 1 },
    );
    const fresh = ["cover", "quote", "number", "photo", "list"].filter(
      (l) => !shown.includes(l as never),
    );
    expect(fresh.length).toBe(1);
    expect(next[0].slides[0].layout).toBe(fresh[0]);
  });
});

describe("alt text", () => {
  it("describes the colours, the words and the logo", () => {
    const [o] = buildOptions(text, base);
    const alt = altText(o, 0, measure);
    expect(alt).toMatch(/slide with .* text: /);
    expect(alt).toContain("Myth vs fact: sleep");
    expect(alt).toContain("Acme logo");
    expect(alt.length).toBeLessThanOrEqual(250);
  });
});

describe("whyThisPost", () => {
  const post = (id: string, format: string, likes: number) => ({
    id,
    competitor_id: "c1",
    platform: "instagram",
    format,
    likes,
    comments: 0,
    posted_at: "2026-11-09T10:00:00Z",
  });
  const names = new Map([["c1", "Rival"]]);

  it("names the competitor whose posts in this format beat its others", () => {
    const posts = [
      post("1", "carousel", 400),
      post("2", "carousel", 200),
      post("3", "reel", 100),
      post("4", "reel", 100),
    ];
    const why = whyThisPost(
      posts,
      names,
      { platform: "instagram", format: "carousel" },
      "Acme",
      "Tips",
    );
    expect(why.text).toBe("Rival’s carousels get 3× more engagement than its other posts.");
    expect(why.source).toMatchObject({ brand: "Rival", likes: 400, format: "carousel" });
    expect(why.pillar).toBe("Tips");
  });

  it("falls back to the brand's own reason without comparable posts", () => {
    const why = whyThisPost([], names, { platform: "instagram", format: "carousel" }, "Acme", null);
    expect(why.source).toBeNull();
    expect(why.text).toContain("Acme’s brand and voice");
  });
});

describe("changeNote and versions", () => {
  const [first] = buildOptions(text, base);
  const o = {
    ...first,
    slides: first.slides.map((s, i) => ({ ...s, alt: altText(first, i, measure) })),
  };
  it("says what changed", () => {
    expect(changeNote(o, setStyle(o, "brand", measure))).toBe("changed the style to Brand");
    expect(changeNote(o, { ...o, size: "1:1" })).toBe("changed the size to 1:1");
    expect(changeNote(o, addSlide(o, measure))).toBe("added a slide");
    expect(changeNote(o, removeSlide(o, 1, measure))).toBe("removed a slide");
    expect(changeNote(o, moveSlide(o, 1, 1, measure))).toBe("reordered the slides");
    expect(changeNote(o, updateSlide(o, 2, { headline: "New" }, measure))).toBe("edited slide 3");
    expect(changeNote(o, updateSlide(o, 0, { alt: "Mine" }, measure))).toBe(
      "edited the alt text on slide 1",
    );
  });

  it("writes the version line", () => {
    expect(
      versionLine({ reason: "edit", note: "edited slide 3", actor: { full_name: "Sam Lee" } }),
    ).toBe("Sam edited slide 3");
    expect(versionLine({ reason: "create", note: "Blip made 4 options", actor: null })).toBe(
      "Blip made 4 options",
    );
    expect(versionLine({ reason: "edit", note: null, actor: null })).toBe("Edited the post");
  });
});

describe("editing in the maker", () => {
  const start = (): VisualSpec => {
    const [o] = buildOptions(text, base);
    return { ...o, slides: o.slides.map((s, i) => ({ ...s, alt: altText(o, i, measure) })) };
  };

  it("alt text follows the slide until someone edits it", () => {
    const s = start();
    const edited = updateSlide(s, 0, { headline: "A fresh headline" }, measure);
    expect(edited.slides[0].alt).toContain("A fresh headline");
    const mine = updateSlide(edited, 0, { alt: "My own words" }, measure);
    const after = updateSlide(mine, 0, { headline: "Another" }, measure);
    expect(after.slides[0].alt).toBe("My own words");
  });

  it("picking an option keeps the carousel's other slides", () => {
    const s = updateSlide(start(), 2, { headline: "Kept" }, measure);
    const opts = buildOptions(text, base);
    const next = applyOption(s, opts[2], measure);
    expect(next.slides[0].layout).toBe(opts[2].slides[0].layout);
    expect(next.style).toBe(opts[2].style);
    expect(next.slides[2].headline).toBe("Kept");
    expect(isPicked(next, opts[2])).toBe(true);
    expect(isPicked(next, opts[0])).toBe(false);
  });

  it("a photo switches to the photo layout and None switches back", () => {
    const s = start();
    const withPhoto = setPhoto(s, 1, { bucket: "b", path: "p.jpg" }, measure);
    expect(withPhoto.slides[1]).toMatchObject({ layout: "photo", photo: { path: "p.jpg" } });
    expect(setPhoto(withPhoto, 1, null, measure).slides[1].layout).toBe("point");
  });

  it("adds, moves and removes slides within 1–10", () => {
    let s = start();
    while (s.slides.length < 10) s = addSlide(s, measure);
    expect(addSlide(s, measure).slides).toHaveLength(10);
    const one = { ...s, slides: [s.slides[0]] };
    expect(removeSlide(one, 0, measure).slides).toHaveLength(1);
    expect(moveSlide(one, 0, -1, measure)).toBe(one);
    const moved = moveSlide(start(), 1, 1, measure);
    expect(moved.slides[2].headline).toBe(text.points[0]);
  });
});

describe("labels", () => {
  it("names the post and its slides", () => {
    expect(postKind("instagram", "carousel")).toBe("Instagram carousel");
    expect(postKind("tiktok", "cover")).toBe("TikTok video cover");
    expect(postKind(null, "post")).toBe("Post");
    expect(slidesLabel("carousel", 5)).toBe("Carousel · 5 slides");
    expect(slidesLabel("post", 1)).toBe("Post");
  });

  it("counts the week for the strip", () => {
    const opts = buildOptions(text, base);
    expect(weekLine(opts)).toBe("4 posts · 4 layouts · 3 styles");
    expect(weekLine([])).toBe("0 posts · 0 layouts · 0 styles");
  });
});
