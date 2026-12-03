import { describe, expect, it } from "vitest";
import {
  avoidedWords,
  brandVoice,
  needsModel,
  validateVisualCheck,
  visualDraft,
  voiceIsSet,
} from "./visual-check-logic.ts";
import { visualCheckSystem } from "./ai-prompts.ts";

const spec = {
  slides: [
    {
      headline: "Myth vs fact: GLP-1 is a shortcut",
      small: "Swipe",
      alt: "Black slide with white text.",
    },
    { headline: "Lose 10 lbs in a week, guaranteed", alt: "" },
    { headline: "Our clinicians check in weekly", items: ["Real people", "Real plans"] },
  ],
};

describe("visualDraft: what the checks read", () => {
  it("slides, then alt text, then the caption", () => {
    expect(visualDraft(spec, "Weekly check-ins. #glp1")).toBe(
      [
        "Slide 1: Myth vs fact: GLP-1 is a shortcut · Swipe",
        "Slide 2: Lose 10 lbs in a week, guaranteed",
        "Slide 3: Our clinicians check in weekly · Real people · Real plans",
        "Alt 1: Black slide with white text.",
        "Caption: Weekly check-ins. #glp1",
      ].join("\n"),
    );
    expect(visualDraft({ slides: [] }, null)).toBe("");
  });
});

describe("words to avoid are found in code", () => {
  it("whole words, any case, not inside other words", () => {
    const draft = visualDraft({
      slides: [{ headline: "A Miracle plan, not a diet-friendly fad" }],
    });
    expect(avoidedWords(draft, ["miracle", "diet", "fa"]).map((i) => i.quote)).toEqual([
      "Miracle",
      "diet",
    ]);
  });
});

describe("validateVisualCheck", () => {
  const draft = visualDraft(spec);
  it("keeps only real quotes; adds avoided words; claims use the card check's code list too", () => {
    const out = validateVisualCheck(
      {
        voice: {
          status: "off",
          issues: [
            { quote: "GLP-1 is a shortcut", why: "Sounds flippant." },
            { quote: "not in the post", why: "made up" },
          ],
        },
        claims: { status: "clear", issues: [] },
      },
      draft,
      { health: true, avoid: ["guaranteed"], voiceSet: true },
    )!;
    expect(out.voice.status).toBe("off");
    expect(out.voice.issues.map((i) => i.quote)).toEqual(["guaranteed", "GLP-1 is a shortcut"]);
    // The code red flags still catch the weight-loss promise even though the model said clear.
    expect(out.claims.status).toBe("flagged");
    expect(out.claims.issues.length).toBeGreaterThan(0);
  });
  it("health check off: no claims; no voice written: only avoided words count", () => {
    const out = validateVisualCheck(
      {
        voice: { status: "off", issues: [{ quote: "Swipe", why: "x" }] },
        claims: { status: "flagged", issues: [] },
      },
      draft,
      { health: false, avoid: [], voiceSet: false },
    )!;
    expect(out).toEqual({
      voice: { status: "ok", issues: [] },
      claims: { status: "clear", issues: [] },
    });
  });
  it("rejects what isn't an object (asked again)", () => {
    expect(
      validateVisualCheck(null, draft, { health: true, avoid: [], voiceSet: true }),
    ).toBeNull();
  });
});

describe("brand voice and when to ask the model", () => {
  it("reads brands.voice", () => {
    const v = brandVoice({
      description: " Warm  and straight ",
      use: ["plan", 3],
      avoid: ["miracle"],
    });
    expect(v).toEqual({ description: "Warm and straight", use: ["plan"], avoid: ["miracle"] });
    expect(voiceIsSet(v)).toBe(true);
    expect(voiceIsSet(brandVoice(null))).toBe(false);
  });
  it("skips Groq when there's nothing it could check", () => {
    expect(needsModel({ voiceSet: false, health: false, rules: 0 })).toBe(false);
    expect(needsModel({ voiceSet: true, health: false, rules: 0 })).toBe(true);
  });
  it("the prompt carries the voice and only the checks that are on", () => {
    const sys = visualCheckSystem({
      today: "Thu 3 Dec 2026",
      client: "OBU Health",
      voice: { description: "Warm, plain words.", use: ["plan"], avoid: ["miracle"] },
      ctx: { brief: "", checks: { health: true, finance: false, age: false, kids: false } },
    });
    expect(sys).toContain("How OBU Health sounds: Warm, plain words.");
    expect(sys).toContain("Words they never use: miracle.");
    expect(sys).toContain("Health: medical or efficacy claims");
    expect(sys).not.toContain("Finance:");
  });
});
