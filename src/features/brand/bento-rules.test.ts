import { describe, expect, it } from "vitest";
import { shortLine, spacingSteps, specimens, styleChip, voiceQuote } from "./bento-rules";

describe("Brand page, refined (18i): one short line per tile", () => {
  it("first sentence, cut at a word when long", () => {
    expect(shortLine("Weight loss with real clinicians. Online, in all 50 states.")).toBe(
      "Weight loss with real clinicians.",
    );
    expect(
      shortLine(
        "Prescription weight loss, GLP-1, NAD+ and peptide treatments online, with US board-certified doctors",
        60,
      ),
    ).toBe("Prescription weight loss, GLP-1, NAD+ and peptide…");
    expect(shortLine(null)).toBe("");
  });
  it("voice: the sounds-like line, else the description's first sentence", () => {
    expect(voiceQuote({ sample: "You need a plan.", description: "Warm." })).toBe(
      "You need a plan.",
    );
    expect(voiceQuote({ sample: "", description: "Warm and straight. Never preachy." })).toBe(
      "Warm and straight.",
    );
  });
  it("Design DNA: a style chip, 4 specimens biggest first, spacing steps", () => {
    expect(styleChip({ summary: "Calm and clinical: lots of white, one teal accent." })).toBe(
      "Calm and clinical",
    );
    const s = specimens({
      type: {
        hierarchy: "",
        scale: [
          { role: "Body", size: 16, weight: 400, case: "sentence", tracking: "normal" },
          { role: "Display", size: 56.4, weight: 700, case: "sentence", tracking: "tight" },
          { role: "Label", size: 12, weight: 600, case: "upper", tracking: "wide" },
          { role: "Heading", size: 28, weight: 600, case: "sentence", tracking: "normal" },
          { role: "Tiny", size: 10, weight: 400, case: "sentence", tracking: "normal" },
        ],
      },
    });
    expect(s.map((x) => x.label)).toEqual(["Display 56", "Heading 28", "Body 16", "Label 12"]);
    expect(spacingSteps(8)).toEqual([8, 16, 24, 32, 48]);
  });
});

describe("Brand page edge cases (18j)", () => {
  it("their font file: type from the name, and the name it goes by", async () => {
    const { fontFileType, fontFamilyFrom } = await import("./bento-rules");
    expect(fontFileType("Gilroy-Bold.WOFF2")).toEqual({ ext: "woff2", type: "font/woff2" });
    expect(fontFileType("gilroy.zip")).toBeNull();
    expect(fontFamilyFrom("Gilroy", "x.woff2")).toBe("Gilroy");
    expect(fontFamilyFrom(undefined, "Gilroy-Bold_v2.woff2")).toBe("Gilroy Bold v2");
    expect(fontFamilyFrom(undefined, "!!!.ttf")).toBe("Their font");
  });
  it("photos: up to 6 places, the last one +N when there are more", async () => {
    const { photoPlaces } = await import("./bento-rules");
    expect(photoPlaces(4)).toEqual({ shown: 4, more: 0 });
    expect(photoPlaces(6)).toEqual({ shown: 6, more: 0 });
    expect(photoPlaces(12)).toEqual({ shown: 5, more: 7 });
  });
});
