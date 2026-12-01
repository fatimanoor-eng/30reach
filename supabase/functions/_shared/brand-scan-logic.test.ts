import { describe, expect, it } from "vitest";
import {
  cleanFamily,
  googleCssUrl,
  mergeNotes,
  normalizeHex,
  paletteFromBranding,
  photoSources,
  photosProblem,
  pillarId,
  safeFamily,
  sameColour,
  siteFonts,
  standInFor,
  systemStandIn,
  validateVoice,
  voiceSystem,
  withProblems,
} from "./brand-scan-logic";
import type { MappedPost } from "./pull-logic";
import site from "./fixtures/site-all-the-best.json";
import obu from "./fixtures/site-obuhealth.json";

const roles = (p: { role: string }[]) => p.map((s) => s.role);

describe("normalizeHex", () => {
  it("reads hex and opaque rgb()", () => {
    expect(normalizeHex("#abc")).toBe("#AABBCC");
    expect(normalizeHex("c8493f")).toBe("#C8493F");
    expect(normalizeHex("rgb(200, 73, 63)")).toBe("#C8493F");
    expect(normalizeHex("rgba(200,73,63,1)")).toBe("#C8493F");
  });
  it("refuses see-through and junk", () => {
    expect(normalizeHex("rgba(200,73,63,0.4)")).toBeNull();
    expect(normalizeHex("transparent")).toBeNull();
    expect(normalizeHex(12)).toBeNull();
  });
});

describe("paletteFromBranding", () => {
  it("gives text, background and the brand's own colours by role", () => {
    const p = paletteFromBranding(site.data.branding.colors);
    expect(p[0]).toEqual({ role: "text", hex: "#756F66" });
    expect(p[1]).toEqual({ role: "bg", hex: "#F7F5EF" });
    // primary #494238, accent #C8493F; secondary #4A4438 is the same colour as primary
    expect(p.slice(2)).toEqual([
      { role: "primary", hex: "#494238" },
      { role: "accent", hex: "#C8493F" },
    ]);
  });

  it("a black-and-white site is just Text + BG (the team adds colours)", () => {
    const p = paletteFromBranding(obu.data.branding.colors);
    expect(p).toEqual([
      { role: "text", hex: "#0A0A0A" },
      { role: "bg", hex: "#FFFFFF" },
    ]);
  });

  it("swaps unreadable text for ink or white", () => {
    expect(paletteFromBranding({ background: "#111111", textPrimary: "#222222" })[0].hex).toBe(
      "#FFFFFF",
    );
    expect(paletteFromBranding({ background: "#FFFFFF", textPrimary: "#FAFAFA" })[0].hex).toBe(
      "#0B0B0C",
    );
  });

  it("no colours at all → ink on white", () => {
    expect(paletteFromBranding(null)).toEqual([
      { role: "text", hex: "#0B0B0C" },
      { role: "bg", hex: "#FFFFFF" },
    ]);
  });

  it("at most 5 colours, each role once", () => {
    const p = paletteFromBranding({
      background: "#FFFFFF",
      textPrimary: "#000000",
      primary: "#FF0000",
      accent: "#00AA00",
      secondary: "#0000FF",
      link: "#FFAA00",
    });
    expect(roles(p)).toEqual(["text", "bg", "primary", "accent", "extra"]);
    expect(p).toHaveLength(5);
  });

  it("near-identical colours count once", () => {
    expect(sameColour("#0A0A0A", "#111111")).toBe(true);
    expect(sameColour("#494238", "#C8493F")).toBe(false);
  });
});

describe("fonts", () => {
  it("cleans a CSS font stack to its first real family", () => {
    expect(cleanFamily(`"Gilroy", sans-serif`)).toBe("Gilroy");
    expect(cleanFamily("'Inter Tight',  Arial")).toBe("Inter Tight");
    expect(cleanFamily("inherit, Lora")).toBe("Lora");
    expect(cleanFamily("var(--font-body)")).toBeNull();
    expect(cleanFamily(undefined)).toBeNull();
  });

  it("reads both shapes Firecrawl uses", () => {
    expect(
      siteFonts({
        typography: { fontFamilies: { heading: "Fraunces, serif", primary: "Inter Tight" } },
      }),
    ).toEqual({ heading: "Fraunces", body: "Inter Tight" });
    expect(siteFonts({ fonts: [{ family: "Gilroy" }, { family: "Lora" }] })).toEqual({
      heading: "Gilroy",
      body: "Lora",
    });
    expect(siteFonts({ fonts: ["Poppins"] })).toEqual({ heading: "Poppins", body: "Poppins" });
    expect(siteFonts({})).toEqual({ heading: null, body: null });
  });

  it("system fonts get a free stand-in without a problem", () => {
    expect(systemStandIn("Helvetica Neue")).toBe("Inter");
    expect(systemStandIn("-apple-system")).toBe("Inter");
    expect(systemStandIn("Georgia")).toBe("Source Serif 4");
    expect(systemStandIn("Gilroy")).toBeNull();
  });

  it("a paid font keeps its name so the team can pick a match (18g)", () => {
    expect(standInFor("Gilroy", "heading")).toEqual({
      family: "Inter",
      weight: 500,
      original: "Gilroy",
    });
    expect(standInFor("Tiempos Headline", "heading").family).toBe("Source Serif 4");
    expect(standInFor("Freight Sans Pro", "body")).toEqual({
      family: "Inter",
      weight: 400,
      original: "Freight Sans Pro",
    });
  });

  it("only safe family names go to Google Fonts / save_brand", () => {
    expect(safeFamily("Source Serif 4")).toBe(true);
    expect(safeFamily("Font<script>")).toBe(false);
    expect(googleCssUrl("Inter Tight", 500)).toBe(
      "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500&display=swap",
    );
  });
});

describe("validateVoice", () => {
  const answer = {
    description: "  Warm and straight-talking.   Medically careful. ",
    traits: ["warm", "Straight-talking", "warm", "Medically careful", "Calm"],
    words_we_use: ["plan", "clinician", "Plan", "real"],
    words_we_avoid: ["miracle", "quick fix"],
    sounds_like: "“You don’t need more willpower.”",
    pillars: [
      { name: "Myth-busting", description: "Clearing up myths" },
      { name: "Real stories", description: "" },
      { name: "myth-busting", description: "duplicate" },
      { name: "", description: "no name" },
    ],
  };

  it("tidies Groq's answer to what save_brand accepts", () => {
    const v = validateVoice(answer)!;
    expect(v.voice).toEqual({
      description: "Warm and straight-talking. Medically careful.",
      traits: ["Warm", "Straight-talking", "Medically careful"],
      use: ["plan", "clinician", "real"],
      avoid: ["miracle", "quick fix"],
      sample: "You don’t need more willpower.",
    });
    expect(v.pillars).toEqual([
      { id: "myth-busting", name: "Myth-busting", description: "Clearing up myths" },
      { id: "real-stories", name: "Real stories", description: "" },
    ]);
  });

  it("no description → null (Blip couldn't write the voice)", () => {
    expect(validateVoice({ ...answer, description: "  " })).toBeNull();
    expect(validateVoice(null)).toBeNull();
  });

  it("keeps the limits: 3 traits, 8 words, 5 pillars, 40-character names", () => {
    const v = validateVoice({
      ...answer,
      words_we_use: Array.from({ length: 12 }, (_, i) => `word ${i}`),
      pillars: Array.from({ length: 7 }, (_, i) => ({
        name: `Pillar ${i} ${"x".repeat(50)}`,
        description: "d",
      })),
    })!;
    expect(v.voice.traits).toHaveLength(3);
    expect(v.voice.use).toHaveLength(8);
    expect(v.pillars).toHaveLength(5);
    expect(v.pillars.every((p) => p.name.length <= 40 && /^[a-z0-9-]{1,40}$/.test(p.id))).toBe(
      true,
    );
  });

  it("pillar ids are unique", () => {
    expect(pillarId("Tips", ["tips"])).toBe("tips-2");
    expect(pillarId("!!!", [])).toBe("pillar");
  });

  it("the prompt names no client", () => {
    expect(voiceSystem()).not.toMatch(/obu|glp/i);
  });
});

describe("photos", () => {
  const post = (id: string, at: string, src: string | null) =>
    ({ external_id: id, posted_at: at, thumbnail_source: src }) as MappedPost;

  it("newest first, one image per post, no repeats, at most 12", () => {
    const posts = [
      post("a", "2026-11-01", "https://cdn/a.jpg"),
      post("b", "2026-11-20", "https://cdn/b.jpg"),
      post("c", "2026-11-10", null),
      post("d", "2026-11-05", "https://cdn/b.jpg"),
    ];
    expect(photoSources(posts)).toEqual(["https://cdn/b.jpg", "https://cdn/a.jpg"]);
    const many = Array.from({ length: 20 }, (_, i) =>
      post(String(i), `2026-11-${String(i + 1).padStart(2, "0")}`, `https://cdn/${i}.jpg`),
    );
    expect(photoSources(many)).toHaveLength(12);
  });

  it("explains a missing Instagram in plain reasons", () => {
    expect(photosProblem("not_found")).toBe("not_found");
    expect(photosProblem("provider_error")).toBe("blocked");
  });
});

describe("scan notes", () => {
  it("adds up credits and merges steps and finds", () => {
    const a = mergeNotes(
      { credits: 1, steps: { site: "done" }, found: { logos: 2 } },
      { credits: 2, steps: { photos: "done" }, found: { photos: 12 } },
    );
    expect(a.credits).toBe(3);
    expect(a.steps).toEqual({ site: "done", photos: "done" });
    expect(a.found).toEqual({ logos: 2, photos: 12 });
  });

  it("a retry replaces that part's problems only", () => {
    const notes = {
      problems: [
        { part: "photos" as const, reason: "blocked" as const },
        { part: "font" as const, role: "heading" as const, original: "Gilroy" },
      ],
    };
    expect(withProblems(notes, "photos", [])).toEqual([
      { part: "font", role: "heading", original: "Gilroy" },
    ]);
  });
});
