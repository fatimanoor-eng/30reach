import { describe, expect, it } from "vitest";
import {
  coloursOk,
  labelSystem,
  labelUser,
  median,
  pillarStats,
  pillarsKey,
  sheetBytes,
  styleSystem,
  validateLabels,
  validateStyles,
  wholeShares,
} from "./brand-insights-logic";

const pillars = [
  { id: "myth-busting", name: "Myth-busting", description: "Clearing up myths" },
  { id: "real-stories", name: "Real stories", description: "" },
  { id: "tips", name: "Everyday tips", description: "" },
];

describe("style words (vision)", () => {
  it("one per row, tidied; unusable rows stay empty", () => {
    expect(
      validateStyles(
        {
          rows: [
            { row: 2, style: "Lifestyle and FOOD photos!" },
            { row: 1, style: "male body close-ups" },
            { row: 9, style: "out of range" },
          ],
        },
        3,
      ),
    ).toEqual(["male body close-ups", "lifestyle and food photos", ""]);
  });
  it("nothing usable → null", () => {
    expect(validateStyles({ rows: [] }, 2)).toBeNull();
    expect(validateStyles(null, 2)).toBeNull();
  });
  it("the prompts name no client", () => {
    expect(styleSystem() + labelSystem()).not.toMatch(/obu|glp/i);
  });
});

describe("pillar labels + note (text)", () => {
  it("keeps only known pillar ids; the rest are 'other'", () => {
    const v = validateLabels(
      {
        labels: [
          { i: 0, pillar: "tips" },
          { i: 1, pillar: "other" },
          { i: 2, pillar: "made-up" },
          { i: 7, pillar: "tips" },
        ],
        note: "  Everyone else is blue and white.  ",
      },
      3,
      pillars.map((p) => p.id),
    );
    expect(v).toEqual({ labels: ["tips", null, null], note: "Everyone else is blue and white." });
  });
  it("nothing usable → null", () => {
    expect(validateLabels({ labels: [], note: "" }, 2, ["tips"])).toBeNull();
  });
  it("the user prompt lists pillars, looks and numbered captions", () => {
    const u = labelUser(
      "ABCU",
      pillars,
      [
        { name: "ABCU", colours: "sage + coral", style: "warm photos", client: true },
        { name: "Rival", colours: "navy + white", style: "", client: false },
      ],
      ["First caption", "Second\n caption"],
    );
    expect(u).toContain("- myth-busting: Myth-busting (Clearing up myths)");
    expect(u).toContain("- ABCU (the client): sage + coral · warm photos");
    expect(u).toContain("- Rival: navy + white");
    expect(u).toContain("1: Second caption");
  });
});

describe("pillar stats", () => {
  it("shares add up to 100", () => {
    expect(wholeShares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(wholeShares([0, 0])).toEqual([0, 0]);
    expect(median([5, 1, 3, 2])).toBe(2.5);
  });

  it("share of labelled top posts per pillar, and the format that wins there", () => {
    const posts = [
      { pillar: "myth-busting", format: "carousel", engagement: 400 },
      { pillar: "myth-busting", format: "carousel", engagement: 300 },
      { pillar: "myth-busting", format: "reel", engagement: 50 },
      { pillar: "real-stories", format: "reel", engagement: 100 },
      { pillar: "real-stories", format: "reel", engagement: 120 },
      { pillar: null, format: "image", engagement: 999 }, // other: doesn't count
    ] as const;
    const s = pillarStats(
      pillars,
      posts.map((p) => ({ ...p })),
    );
    expect(s.map((x) => [x.id, x.share, x.posts])).toEqual([
      ["myth-busting", 60, 3],
      ["real-stories", 40, 2],
      ["tips", 0, 0],
    ]);
    // median of labelled top posts = 120; carousels 350 → 2.9×; reels 110 → 0.9×
    expect(s[0]).toMatchObject({ format: "Carousels", multiple: 2.9 });
    expect(s[1]).toMatchObject({ format: "Reels", multiple: 0.9 });
    expect(s[2]).toMatchObject({ format: null, multiple: null });
  });

  it("a format needs 2 posts in the pillar to win", () => {
    const s = pillarStats(pillars, [{ pillar: "tips", format: "reel", engagement: 10 }]);
    expect(s[2]).toMatchObject({ share: 100, format: null });
  });

  it("pillars key changes when a pillar is renamed or added", () => {
    expect(pillarsKey(pillars)).not.toBe(pillarsKey([...pillars, { id: "x", name: "X" }]));
    expect(pillarsKey([{ id: "a", name: "Tips" }])).toBe(pillarsKey([{ id: "a", name: "tips" }]));
  });
});

describe("request checks", () => {
  it("colour words and the sheet", () => {
    expect(coloursOk("navy + white")).toBe(true);
    expect(coloursOk("<script>")).toBe(false);
    expect(sheetBytes("data:image/jpeg;base64,AAAA")).toBe(3);
    expect(sheetBytes("data:image/png;base64,AAAA")).toBeNull();
    expect(sheetBytes(42)).toBeNull();
  });
});
