import { describe, expect, it } from "vitest";
import {
  cssFacts,
  dnaBrief,
  dnaSystem,
  dnaUser,
  stylesheetUrls,
  toPx,
  validateDna,
} from "./design-dna-logic.ts";

const FROM = { screenshot: true, css: true };

describe("Design DNA: facts from the page", () => {
  it("reads px, rem and clamp sizes", () => {
    expect(toPx("18px")).toBe(18);
    expect(toPx("1.25rem")).toBe(20);
    expect(toPx("clamp(2rem, 5vw, 3.5rem)")).toBe(56);
    expect(toPx("inherit")).toBeNull();
  });

  it("counts sizes, weights, radii, spacing and case from CSS and style attributes", () => {
    const html = `<style>
      h1 { font-size: 3rem; font-weight: 800; letter-spacing: -0.02em; }
      h2 { font-size: 2rem; font-weight: 700 }
      p { font-size: 16px; font-weight: 400; margin: 0 0 16px }
      .btn { border-radius: 9999px; padding: 12px 24px; text-transform: uppercase; }
      .card { border-radius: 12px; padding: 24px; box-shadow: 0 1px 2px #0002 }
    </style><p style="font-size: 16px">x</p>`;
    const f = cssFacts(html);
    expect(f.fontSizes[0]).toEqual([16, 2]);
    expect(f.fontSizes.map(([v]) => v)).toEqual(expect.arrayContaining([48, 32, 16]));
    expect(f.weights.map(([v]) => v)).toEqual(expect.arrayContaining([800, 700, 400]));
    expect(f.radii.map(([v]) => v)).toEqual(expect.arrayContaining([9999, 12]));
    expect(f.spacing[0]).toEqual([24, 2]);
    expect(f.uppercase).toBe(1);
    expect(f.shadows).toBe(1);
    expect(f.tracking[0]).toEqual(["-0.02em", 1]);
  });

  it("reads Tailwind-style classes", () => {
    const f = cssFacts(
      `<h1 class="text-5xl md:text-7xl font-black tracking-tight">A</h1><a class="rounded-full px-6 py-3 uppercase">B</a><div class="rounded-2xl p-8 gap-4 shadow-lg">C</div>`,
    );
    expect(f.fontSizes.map(([v]) => v)).toEqual([48, 72]);
    expect(f.weights).toEqual([[900, 1]]);
    expect(f.radii.map(([v]) => v)).toEqual([9999, 16]);
    expect(f.spacing.map(([v]) => v)).toEqual(expect.arrayContaining([24, 12, 32, 16]));
    expect(f.uppercase).toBe(1);
    expect(f.shadows).toBe(1);
  });

  it("stylesheet links: absolute, no font CSS, no print sheets", () => {
    const html = `<link rel="stylesheet" href="/a.css"><link rel="stylesheet" media="print" href="/p.css">
      <link href="https://fonts.googleapis.com/css2?family=X" rel="stylesheet"><link rel="preload stylesheet" href="b.css?v=1&amp;x=2">`;
    expect(stylesheetUrls(html, "https://site.com/en/")).toEqual([
      "https://site.com/a.css",
      "https://site.com/en/b.css?v=1&x=2",
    ]);
  });
});

describe("Design DNA: Groq", () => {
  const good = {
    summary: "Bold, warm and friendly: big rounded type on soft cream.",
    type: {
      scale: [
        { role: "Body", size: 16, weight: 400, case: "sentence", tracking: "normal" },
        { role: "Display", size: 56.4, weight: 830, case: "title", tracking: "tight" },
        { role: "", size: 12, weight: 500, case: "upper", tracking: "wide" },
      ],
      hierarchy: "Size does the work; weight stays heavy for headings.",
    },
    spacing: { base: 8, rhythm: "Airy: generous room around each block." },
    radii: { small: 8, large: 9999, style: "pill buttons, soft cards" },
    composition: ["Big headline left, photo right", "One idea per screen"],
    do: ["Use the cream background", "Keep one headline"],
    dont: ["No drop shadows", "No more than two colours"],
    image_style: {
      recipe: "Bright daylight lifestyle photos of people at home, warm grade.",
      lighting: "soft daylight",
      subjects: "people at home",
      treatment: "warm grade, rounded crops",
    },
  };

  it("keeps a good answer, sorted biggest first, rounded and clamped", () => {
    const d = validateDna(good, FROM, "2026-12-02T00:00:00Z")!;
    expect(d.type.scale.map((s) => s.role)).toEqual(["Display", "Body"]);
    expect(d.type.scale[0]).toMatchObject({ size: 56, weight: 800 });
    expect(d.radii.large).toBe(9999);
    expect(d.imageStyle.lighting).toBe("soft daylight");
    expect(d.from).toEqual(FROM);
  });

  it("refuses an answer without the important parts", () => {
    expect(validateDna({ ...good, do: [] }, FROM)).toBeNull();
    expect(validateDna({ ...good, summary: "" }, FROM)).toBeNull();
    expect(validateDna(null, FROM)).toBeNull();
  });

  it("prompt and brief stay small", () => {
    expect(dnaSystem(true).length).toBeLessThan(2200);
    const user = dnaUser({
      palette: [{ hex: "#FF5A1F", role: "primary" }],
      fonts: { heading: "Inter", body: "Inter" },
      facts: cssFacts(`<style>h1{font-size:48px}</style>`),
    });
    expect(user).toContain("font sizes 48px×1");
    expect(user.length).toBeLessThan(1200);
    expect(dnaBrief(validateDna(good, FROM)!).length).toBeLessThan(1100);
  });

  it("says when the page couldn't be read", () => {
    expect(dnaUser({ palette: [], fonts: {}, facts: null })).toContain(
      "none (the page couldn't be read)",
    );
  });
});
