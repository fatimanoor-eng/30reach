import { describe, expect, it } from "vitest";
import {
  type Brand,
  cleanPalette,
  cleanPillars,
  cleanVoice,
  contrastLevel,
  contrastNote,
  contrastRatio,
  fontPair,
  isSetUp,
  lookProblem,
  normalizeHex,
  parseWords,
  pillarId,
  pillarsSummary,
  readableOn,
  samplePosts,
  studioReady,
  voiceSummary,
} from "./brand-rules";
import { FONT_LIBRARY, fontLabel, fontStack, googleFontsHref, safeFamily } from "./fonts";
import { lookFontsLabel, STARTER_LOOKS } from "./starter-looks";

const brand = (o: Partial<Brand> = {}): Brand => ({
  client_id: "c1",
  status: "to_check",
  source: "starter",
  starter_look: "warm",
  palette: [],
  fonts: {},
  voice: {},
  pillars: [],
  confirmed: {},
  updated_at: "2026-12-01T10:00:00Z",
  ...o,
});

describe("colours", () => {
  it("normalises hex codes", () => {
    expect(normalizeHex("#f2684f")).toBe("#F2684F");
    expect(normalizeHex("abc")).toBe("#AABBCC");
    expect(normalizeHex(" #9db0a0 ")).toBe("#9DB0A0");
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex(null)).toBeNull();
  });

  it("measures WCAG contrast", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    // 18c: ink on cream reads well; coral on cream is large-text only.
    expect(contrastLevel(contrastRatio("#0B0B0C", "#F4F1EA"))).toBe("aa");
    expect(contrastLevel(contrastRatio("#F2684F", "#F4F1EA"))).toBe("low");
    expect(contrastLevel(4.5)).toBe("aa");
    expect(contrastLevel(3)).toBe("large");
    expect(contrastLevel(2.99)).toBe("low");
    expect(contrastNote("#0B0B0C", "#F4F1EA").text).toBe("AA on background ✓");
  });

  it("picks ink or white for labels on a colour", () => {
    expect(readableOn("#0B0B0C")).toBe("#FFFFFF");
    expect(readableOn("#F4F1EA")).toBe("#0B0B0C");
    expect(readableOn("#9DB0A0")).toBe("#0B0B0C");
  });

  it("keeps palette rows in role order, drops empty or bad ones", () => {
    expect(
      cleanPalette([
        { role: "accent", hex: "f2684f" },
        { role: "bg", hex: "#F4F1EA" },
        { role: "primary", hex: "" },
        { role: "text", hex: "#0b0b0c" },
        { role: "extra", hex: "nope" },
      ]),
    ).toEqual([
      { role: "text", hex: "#0B0B0C" },
      { role: "bg", hex: "#F4F1EA" },
      { role: "accent", hex: "#F2684F" },
    ]);
  });

  it("needs text, background and both fonts before a look saves", () => {
    const fonts = {
      heading: { family: "Fraunces", weight: 500 },
      body: { family: "Inter", weight: 400 },
    };
    expect(lookProblem([{ role: "bg", hex: "#FFFFFF" }], fonts)).toMatch(/text colour/);
    expect(lookProblem([{ role: "text", hex: "#000000" }], fonts)).toMatch(/background/);
    const ok = [
      { role: "text" as const, hex: "#000000" },
      { role: "bg" as const, hex: "#FFFFFF" },
    ];
    expect(lookProblem(ok, { heading: fonts.heading })).toMatch(/font/);
    expect(lookProblem(ok, fonts)).toBeNull();
  });
});

describe("voice and pillars", () => {
  it("splits word lists on commas, semicolons and lines, without repeats", () => {
    expect(parseWords("plan, clinician;real\nsupport, Plan ,,")).toEqual([
      "plan",
      "clinician",
      "real",
      "support",
    ]);
    expect(parseWords("a,b,c", 2)).toEqual(["a", "b"]);
    expect(parseWords("x".repeat(50))[0]).toHaveLength(40);
  });

  it("cleans a voice; a description is required; quotes come off the sample", () => {
    expect(cleanVoice({ description: " ", traits: "", use: "", avoid: "", sample: "" })).toEqual({
      problem: expect.stringMatching(/Describe/),
    });
    const r = cleanVoice({
      description: " Warm and straight-talking. ",
      traits: "Warm, Straight-talking, Medically careful, a, b, c",
      use: "plan, clinician",
      avoid: "miracle",
      sample: "“You need a plan.”",
    });
    expect(r).toEqual({
      voice: {
        description: "Warm and straight-talking.",
        traits: ["Warm", "Straight-talking", "Medically careful", "a", "b"],
        use: ["plan", "clinician"],
        avoid: ["miracle"],
        sample: "You need a plan.",
      },
    });
  });

  it("makes stable, unique pillar ids", () => {
    expect(pillarId("Myth-busting", [])).toBe("myth-busting");
    expect(pillarId("Real stories!", [])).toBe("real-stories");
    expect(pillarId("Myth busting", ["myth-busting"])).toBe("myth-busting-2");
    expect(pillarId("???", [])).toBe("pillar");
    const rows = cleanPillars([
      { id: "myth-busting", name: "Myth-busting", description: "Clearing up myths" },
      { name: " ", description: "dropped" },
      { id: "myth-busting", name: "Myth busting again", description: "" },
      ...Array.from({ length: 8 }, (_, i) => ({ name: `P${i}`, description: "" })),
    ]);
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.id).slice(0, 2)).toEqual(["myth-busting", "myth-busting-again"]);
  });

  it("summarises for the phone rows", () => {
    expect(voiceSummary({ traits: ["Warm", "Straight-talking", "Medically careful"] })).toBe(
      "Warm, straight-talking, medically careful",
    );
    expect(voiceSummary({})).toBe("Not written yet");
    expect(pillarsSummary([])).toBe("None yet");
    expect(
      pillarsSummary(
        ["Myth-busting", "Real stories", "How it works", "Everyday tips"].map((name, i) => ({
          id: String(i),
          name,
          description: "",
        })),
      ),
    ).toBe("4 pillars · Myth-busting, Real stories…");
  });
});

describe("states", () => {
  it("is set up once started; Studio needs Look and Voice confirmed", () => {
    expect(isSetUp(null)).toBe(false);
    expect(isSetUp(brand({ status: "none" }))).toBe(false);
    expect(isSetUp(brand())).toBe(true);
    const at = { by: "u1", at: "2026-12-01T10:00:00Z" };
    expect(studioReady(brand({ confirmed: { look: at } }))).toBe(false);
    expect(studioReady(brand({ confirmed: { look: at, voice: at } }))).toBe(true);
    expect(studioReady(brand({ confirmed: { voice: at, pillars: at, rules: at } }))).toBe(false);
  });
});

describe("starter looks (18f)", () => {
  it("has the six looks from Figma, each readable and with library fonts", () => {
    expect(STARTER_LOOKS.map((l) => l.name)).toEqual([
      "Clean",
      "Bold",
      "Warm",
      "Playful",
      "Editorial",
      "Minimal",
    ]);
    for (const look of STARTER_LOOKS) {
      expect(lookProblem(look.palette, look.fonts)).toBeNull();
      const text = look.palette.find((s) => s.role === "text")!.hex;
      const bg = look.palette.find((s) => s.role === "bg")!.hex;
      expect(contrastLevel(contrastRatio(text, bg))).toBe("aa");
      for (const f of [look.fonts.heading, look.fonts.body]) {
        const lib = FONT_LIBRARY.find((x) => x.family === f.family);
        expect(lib, f.family).toBeDefined();
        expect(lib!.weights).toContain(f.weight);
      }
    }
    expect(lookFontsLabel(STARTER_LOOKS[3])).toBe("Bricolage · DM Sans");
    expect(lookFontsLabel(STARTER_LOOKS[4])).toBe("Playfair · Source Sans");
  });
});

describe("fonts", () => {
  it("builds one Google Fonts URL with merged weights, sorted", () => {
    expect(
      googleFontsHref([
        { family: "Inter Tight", weight: 400 },
        { family: "Fraunces", weight: 500 },
        { family: "Inter Tight", weight: 600 },
        { family: "Inter Tight", weight: 400 },
        undefined,
      ]),
    ).toBe(
      "https://fonts.googleapis.com/css2?family=Fraunces:wght@500&family=Inter+Tight:wght@400;600&display=swap",
    );
    expect(googleFontsHref([])).toBeNull();
  });

  it("never puts an odd name into a URL or CSS", () => {
    expect(safeFamily("Source Sans 3")).toBe(true);
    expect(safeFamily('Inter"); x')).toBe(false);
    expect(googleFontsHref([{ family: "a&b=c", weight: 400 }])).toBeNull();
  });

  it("labels and stacks", () => {
    expect(fontLabel({ family: "Fraunces", weight: 500 })).toBe("Fraunces · Medium");
    expect(fontStack("Fraunces")).toBe('"Fraunces", serif');
    expect(fontStack("Inter")).toBe('"Inter", sans-serif');
    expect(
      fontPair({
        heading: { family: "Fraunces", weight: 500 },
        body: { family: "Inter Tight", weight: 400 },
      }),
    ).toBe("Fraunces · Inter Tight");
  });
});

describe("brand in action (18c samples)", () => {
  const look = [
    { role: "text" as const, hex: "#0B0B0C" },
    { role: "bg" as const, hex: "#F4F1EA" },
    { role: "primary" as const, hex: "#9DB0A0" },
    { role: "accent" as const, hex: "#F2684F" },
  ];
  it("uses the brand's own words, with placeholders while they're empty", () => {
    const empty = samplePosts(brand({ palette: look }), 0);
    expect(empty.map((s) => s.headline)).toEqual([
      "Your headline goes right here",
      "Your headline goes right here",
      "Three things to know",
    ]);
    const full = samplePosts(
      brand({
        palette: look,
        voice: { sample: "You need a plan that works with your body." },
        pillars: [
          { id: "a", name: "Myth-busting", description: "Clearing up myths" },
          { id: "b", name: "Real stories", description: "" },
        ],
      }),
      0,
    );
    expect(full[0].headline).toBe("You need a plan that works with your body.");
    expect(full[1]).toMatchObject({
      headline: "Myth-busting",
      small: "Clearing up myths",
      bgRole: "primary",
    });
    expect(full[2].items).toEqual(["Myth-busting", "Real stories"]);
  });

  it("Shuffle rotates the big sample and the brand colour behind the second", () => {
    const b = brand({ palette: look });
    expect(samplePosts(b, 1)[0].kind).toBe("cover");
    expect(samplePosts(b, 1)[0].bgRole).toBe("accent");
    expect(samplePosts(b, 2)[0].kind).toBe("list");
    // No tint colours: everything sits on the background.
    expect(samplePosts(brand({ palette: look.slice(0, 2) }), 0)[1].bgRole).toBe("bg");
  });
});
