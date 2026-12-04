import { describe, expect, it } from "vitest";
import type { DesignDna } from "./dna-api";
import { dnaFileName, dnaMarkdown } from "./dna-markdown";

const DNA: DesignDna = {
  summary: "Calm, editorial and warm.",
  type: {
    scale: [
      { role: "Display", size: 56.4, weight: 800, case: "upper", tracking: "tight" },
      { role: "Body | copy", size: 16, weight: 400, case: "sentence", tracking: "normal" },
    ],
    hierarchy: "One big headline, then short lines.",
  },
  spacing: { base: 8, rhythm: "Generous gaps between sections." },
  radii: { small: 8, large: 999, style: "soft" },
  composition: ["Text left, photo right"],
  do: ["Lots of white space"],
  dont: ["Stock smiles"],
  imageStyle: {
    recipe: "Soft daylight portraits.",
    lighting: "Daylight",
    subjects: "",
    treatment: "Warm",
  },
  from: { screenshot: true, css: false },
  madeAt: "2026-12-02T10:00:00Z",
};

describe("Design DNA as Markdown", () => {
  it("every section, a type table, colours and fonts from the brand", () => {
    const md = dnaMarkdown(DNA, {
      brandName: "OBU Health",
      palette: [
        { role: "text", hex: "#0B0B0C" },
        { role: "accent", hex: "#F2684F" },
      ],
      fonts: {
        heading: { family: "Fraunces", weight: 500 },
        body: { family: "Inter Tight", weight: 400 },
      },
    });
    expect(md.startsWith("# OBU Health · Design DNA\n\nCalm, editorial and warm.")).toBe(true);
    expect(md).toContain("| Display | 56 px | 800 | caps, tight tracking |");
    expect(md).toContain("| Body \\| copy | 16 px | 400 |  |");
    expect(md).toContain("Headings: Fraunces · Body: Inter Tight");
    expect(md).toContain("## Colours\n\n- Text: #0B0B0C\n- Accent: #F2684F");
    expect(md).toContain("Small 8 px · large pill · soft");
    expect(md).toContain("## Don’t\n\n- Stock smiles");
    expect(md).toContain("- Lighting: Daylight\n- Treatment: Warm");
    expect(md).not.toContain("Subjects:");
    expect(md).toContain(
      "_Written by Blip from their homepage screenshot, the brand’s colours and fonts on 2026-12-02._",
    );
  });
  it("skips empty sections; a safe file name", () => {
    const md = dnaMarkdown(
      { ...DNA, composition: [], do: [], imageStyle: { ...DNA.imageStyle, recipe: "" } },
      { brandName: "X" },
    );
    expect(md).not.toContain("## Layouts");
    expect(md).not.toContain("## Do\n");
    expect(md).not.toContain("## Image style");
    expect(md).not.toContain("## Colours");
    expect(dnaFileName("obu-health")).toBe("30reach-obu-health-design-dna.md");
    expect(dnaFileName(undefined)).toBe("30reach-client-design-dna.md");
  });
});
