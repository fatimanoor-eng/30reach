import { describe, expect, it } from "vitest";
import type { OverviewPost } from "../overview/metrics";
import type { Brand } from "./brand-rules";
import {
  captionPosts,
  clientColours,
  colourName,
  colourWords,
  dominantColours,
  headlineWords,
  lookLine,
  pillarLines,
  pillarsKey,
  sheetPosts,
  statsOutOfDate,
  type PullLook,
} from "./look-rules";

describe("colour names", () => {
  it("names 18c's colours the way a person would", () => {
    expect(
      [
        "#9DB0A0",
        "#F2684F",
        "#0B2545",
        "#FFFFFF",
        "#F4F1EA",
        "#0B0B0C",
        "#C9DDF0",
        "#3457BA",
        "#F4EB02",
      ].map(colourName),
    ).toEqual(["sage", "coral", "navy", "white", "cream", "black", "light blue", "blue", "yellow"]);
  });
  it("two different names, in order", () => {
    expect(colourWords(["#0B2545", "#FFFFFF", "#10305A", "#3457BA"])).toBe("navy + white");
    expect(colourWords(["#FFFFFF"])).toBe("white");
    expect(colourWords([])).toBe("");
  });
});

describe("colours from pictures", () => {
  const px = (rgb: [number, number, number], n: number) =>
    Array.from({ length: n }, () => [...rgb, 255]).flat();
  it("most common first; near-identical colours merge; see-through pixels don't count", () => {
    const pixels = [
      ...px([250, 250, 250], 50),
      ...px([245, 248, 252], 20),
      ...px([20, 40, 90], 40),
      ...px([240, 100, 80], 10),
      ...[0, 0, 0, 0, 0, 0, 0, 0],
    ];
    const out = dominantColours(pixels, 3);
    expect(out).toHaveLength(3);
    expect(out.map(colourName)).toEqual(["white", "navy", "coral"]);
  });
});

describe("which posts", () => {
  const post = (id: string, brand: string, likes: number, extra: Partial<OverviewPost> = {}) =>
    ({
      id,
      competitor_id: brand,
      likes,
      comments: 0,
      counts_hidden: false,
      thumbnail_path: `t/${id}.jpg`,
      caption: `caption ${id}`,
      posted_at: "2026-11-20T10:00:00Z",
      ...extra,
    }) as OverviewPost;
  const posts = [
    post("a1", "a", 10),
    post("a2", "a", 50),
    post("a3", "a", 30, { thumbnail_path: null }),
    post("a4", "a", 99, { counts_hidden: true }),
    post("b1", "b", 5, { caption: "  " }),
  ];
  it("the sheet: each competitor's top posts with a picture, best first", () => {
    const m = sheetPosts(posts, 6);
    expect(m.get("a")!.map((p) => p.id)).toEqual(["a2", "a1"]);
    expect(m.get("b")!.map((p) => p.id)).toEqual(["b1"]);
  });
  it("captions: top posts with words, at most 10 per brand", () => {
    expect(captionPosts(posts).map((p) => p.id)).toEqual(["a2", "a3", "a1"]);
    const many = Array.from({ length: 15 }, (_, i) => post(`x${i}`, "x", i));
    expect(captionPosts(many)).toHaveLength(10);
  });
});

describe("lines on the card", () => {
  const brand = {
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
  } as unknown as Brand;
  it("the client's row: its own colours and headline style", () => {
    expect(clientColours(brand)).toBe("sage + coral");
    expect(headlineWords(brand)).toBe("serif headlines");
    expect(lookLine("sage + coral", "", "serif headlines")).toBe("sage + coral · serif headlines");
  });
  it("pillar lines and stale stats", () => {
    expect(
      pillarLines({ id: "a", name: "A", share: 34, posts: 10, format: "Carousels", multiple: 2.1 }),
    ).toEqual({ share: "34% of competitors’ top posts", wins: "Carousels win · 2.1×" });
    expect(pillarLines(undefined)).toEqual({ share: null, wins: null });
    const pillars = [{ id: "a", name: "A", description: "" }];
    const look = { pillars_key: pillarsKey(pillars) } as PullLook;
    expect(statsOutOfDate(look, pillars)).toBe(false);
    expect(statsOutOfDate(look, [...pillars, { id: "b", name: "B", description: "" }])).toBe(true);
  });
});
