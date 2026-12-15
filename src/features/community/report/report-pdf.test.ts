// Builds real PDFs with the real fonts (public/fonts) and reads them back with pdf.js.
import { readFileSync } from "node:fs";
import { PDFDocument, type PDFFont, PDFName, PDFRawStream } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { buildFrozen, type FrozenReport } from "./report-data";
import { buildReportPdf, type PdfAssets, pdfFileName, pdfSafe, wrap } from "./report-pdf";
import { at, log, NOW, post, WEEK } from "./report-test-data";

// The real font files (public/fonts/pdf), read from disk.
const font = (f: string) =>
  new Uint8Array(
    readFileSync([__dirname, "..", "..", "..", "..", "public", "fonts", "pdf", f].join("/")),
  );
const fonts = {
  regular: font("BDOGrotesk-Regular.ttf"),
  medium: font("BDOGrotesk-Medium.ttf"),
  mono: font("DepartureMono-Regular.ttf"),
};
// Real-looking images (e2e/fixtures): a 512 px square logo (PNG) and a 1080 × 1350 phone screenshot (JPEG), as
// they come out of storage. The browser turns WebP and SVG into PNG before the build (pdf-assets.ts, e2e).
const fixture = (f: string) =>
  new Uint8Array(readFileSync([__dirname, "..", "..", "..", "..", "e2e", "fixtures", f].join("/")));
const LOGO_PNG = fixture("report-logo.png");
const SHOT_JPG = fixture("report-shot.jpg");

/** The images a PDF holds, as width × height. */
async function imagesIn(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const images = doc.context
    .enumerateIndirectObjects()
    .map(([, o]) => o)
    .filter((o): o is PDFRawStream => o instanceof PDFRawStream)
    .filter((o) => o.dict.get(PDFName.of("Subtype"))?.toString() === "/Image");
  // A transparent image's alpha is a second, grey image (its SMask): not one of ours.
  const masks = new Set(images.map((o) => o.dict.get(PDFName.of("SMask"))?.toString()));
  return images
    .filter((o) => !masks.has(doc.context.getObjectRef(o)?.toString()))
    .map((o) => `${o.dict.get(PDFName.of("Width"))}×${o.dict.get(PDFName.of("Height"))}`);
}

// A 1 × 1 PNG.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

const full: FrozenReport = buildFrozen({
  client: "Debbie Carol",
  week: WEEK,
  posts: [
    post({
      id: "p1",
      platform: "reddit",
      community: "Pageants",
      title: "Any tips for a first pageant? 🙏",
      status_at: at(2026, 12, 14),
      highlight: true,
      reply_url: "https://reddit.com/r/Pageants/c/1",
      outcome: "They asked for the guide",
      shot_path: "c/posts/p1-1.webp",
    }),
    ...Array.from({ length: 6 }, (_, i) =>
      post({
        id: `h${i}`,
        status_at: at(2026, 12, 15, 9 + i),
        highlight: true,
        body: "x ".repeat(120),
      }),
    ),
    post({ id: "p2", platform: "tiktok", status_at: at(2026, 12, 16) }),
  ],
  logs: [log({ id: "l1", platform: "facebook", kind: "group_post", done_on: "2026-12-17" })],
  draft: {
    themes: [
      {
        title: "Nerves before the first pageant",
        text: "First-timers worry about the interview.",
        count: 4,
      },
      { title: "Budget", text: "Gowns cost a lot.", count: 2 },
    ],
    ideas: ["A first-pageant checklist"],
    next: "Keep replying on Reddit\nTry TikTok",
  },
  rising: [{ query: "pageant interview", growth: "Breakout" }],
  personName: () => "Sam Rivers",
  frozenBy: "Sam Rivers",
  now: NOW,
});

const assets = (over: Partial<PdfAssets> = {}): PdfAssets => ({
  fonts,
  clientInitials: "DC",
  clientColor: "#7a3cff",
  shots: new Map([["c/posts/p1-1.webp", { bytes: PNG, type: "png" }]]),
  ...over,
});

async function textOf(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map((t) => ("str" in t ? t.str : "")).join(" "));
  }
  return pages;
}

describe("week report PDF", () => {
  it("builds the three pages with the fonts embedded", async () => {
    const { bytes, pages } = await buildReportPdf(full, assets());
    expect(pages).toBe(3);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
    expect([Math.round(w), Math.round(h)]).toEqual([595, 842]); // A4
    const text = await textOf(bytes);
    expect(text[0]).toContain("Debbie Carol");
    expect(text[0]).toMatch(/THIS\s+WEEK\s+AT\s+A\s+GLANCE/);
    expect(text[0]).not.toMatch(/PROOF\s+OF\s+WORK/i);
    expect(text[0]).toContain("Replied to us");
    expect(text[1]).toContain("r/Pageants");
    expect(text[1]).toContain("They asked for the guide");
    expect(text[2]).toContain("Nerves before the first pageant");
    expect(text[2]).toMatch(/NEXT\s+WEEK’S\s+FOCUS/);
    expect(text[2]).toMatch(/Finalized\s+by\s+Sam\s+Rivers/);
    expect(text.join(" ")).not.toMatch(/frozen/i);
    expect(text[2]).toContain("Sam Rivers");
    for (const [i, t] of text.entries()) expect(t).toContain(`${i + 1} / 3`);
  });

  it("links each highlight to its reply", async () => {
    const { bytes } = await buildReportPdf(full, assets());
    const doc = await getDocument({ data: bytes.slice() }).promise;
    const links = (await (await doc.getPage(2)).getAnnotations()).map((a) => a.url);
    expect(links).toContain("https://reddit.com/r/Pageants/c/1");
  });

  it("builds a numbers-only week on one page, with a logo or none", async () => {
    const quiet = buildFrozen({
      client: "Client",
      week: WEEK,
      posts: [post({})],
      logs: [],
      draft: {},
      rising: [],
      personName: () => "Sam Rivers",
      frozenBy: "Sam Rivers",
      now: NOW,
    });
    expect((await buildReportPdf(quiet, assets())).pages).toBe(1);
    const wide = await buildReportPdf(
      quiet,
      assets({ clientLogo: { bytes: PNG, type: "png", wide: true } }),
    );
    expect(wide.pages).toBe(1);
    const square = await buildReportPdf(
      quiet,
      assets({ clientLogo: { bytes: PNG, type: "png", wide: false }, clientInitials: "" }),
    );
    expect(square.pages).toBe(1);
  });

  it("builds with a real-looking logo and screenshot, both in the file", async () => {
    const { bytes, pages } = await buildReportPdf(
      full,
      assets({
        clientLogo: { bytes: LOGO_PNG, type: "png", wide: false },
        shots: new Map([["c/posts/p1-1.webp", { bytes: SHOT_JPG, type: "jpg" }]]),
      }),
    );
    expect(pages).toBe(3);
    const images = await imagesIn(bytes);
    expect(images).toContain("512×512");
    expect(images).toContain("1080×1350");
    expect((await textOf(bytes))[1]).toContain("They asked for the guide");
  });

  it("still builds when the fonts couldn't load, with the standard PDF fonts", async () => {
    const odd = { ...full, client: "Zoë 🌸 健康", frozenBy: "Łukasz → Sam" };
    const { bytes, pages } = await buildReportPdf(odd, assets({ fonts: null }));
    expect(pages).toBe(3);
    const text = await textOf(bytes);
    expect(text[0]).toContain("Zoë");
    expect(text[1]).toContain("They asked for the guide");
  });

  it("says the week's total time only when the team chose to show hours", async () => {
    const timed = { ...full, numbers: { ...full.numbers, minutes: 390 } };
    const hidden = await textOf((await buildReportPdf(timed, assets())).bytes);
    expect(hidden[0]).not.toMatch(/Time\s+the\s+team\s+spent/);
    const shown = await textOf(
      (await buildReportPdf({ ...timed, showHours: true }, assets())).bytes,
    );
    expect(shown[0]).toMatch(/Time\s+the\s+team\s+spent\s+this\s+week/);
    expect(shown[0]).toMatch(/6\s+h\s+30\s+min/);
  });

  it("skips a screenshot it can't read", async () => {
    const broken = new Map([
      ["c/posts/p1-1.webp", { bytes: new Uint8Array([1, 2, 3]), type: "png" as const }],
    ]);
    expect((await buildReportPdf(full, assets({ shots: broken }))).pages).toBe(3);
  });
});

describe("PDF text", () => {
  it("drops characters the fonts don't have", () => {
    expect(pdfSafe("Thanks 🙏 so  much ❤️‍🔥 !")).toBe("Thanks so much !");
    expect(pdfSafe("line one\nline two")).toBe("line one\nline two");
  });

  it("wraps words to the width, cutting a word longer than a line", () => {
    // One unit per character.
    const font = { widthOfTextAtSize: (s: string) => s.length } as unknown as PDFFont;
    expect(wrap("aa bb cc", font, 1, 5)).toEqual(["aa bb", "cc"]);
    expect(wrap("abcdefghij", font, 1, 4)).toEqual(["abcd", "efgh", "ij"]);
    expect(wrap("one\ntwo", font, 1, 10)).toEqual(["one", "two"]);
  });

  it("names the file by client and week", () => {
    expect(pdfFileName(full)).toBe("community-report-debbie-carol-2026-12-14.pdf");
  });
});
