import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  altTextFile,
  captionFile,
  defaultKind,
  downloadChoices,
  fileBase,
  pdfFromPngs,
  PRIMARY_LABEL,
  slideFile,
  textFiles,
  zipFiles,
} from "./download";
import type { Drawing } from "./layout";
import { toFigmaSvg } from "./svg";

const slides = (n: number, alt = "A clinician on a video call") =>
  Array.from({ length: n }, (_, i) => ({ layout: "point" as const, headline: `${i}`, alt }));

describe("19g choices", () => {
  it("a carousel gets a ZIP of PNGs: '5 slides, 1080 × 1350, for Instagram'", () => {
    const c = downloadChoices({ size: "4:5", slides: slides(5) }, "instagram");
    expect(c.map((x) => x.kind)).toEqual(["zip", "pdf", "figma"]);
    expect(c[0]).toEqual({
      kind: "zip",
      title: "ZIP of PNGs",
      detail: "5 slides, 1080 × 1350, for Instagram",
    });
    expect(c[1].detail).toBe("One file, for LinkedIn document posts");
    expect(c[2].detail).toBe("Paste into Figma as editable layers");
  });
  it("a single post gets one PNG; no platform → no 'for …'", () => {
    const c = downloadChoices({ size: "1:1", slides: slides(1) }, null);
    expect(c[0]).toEqual({ kind: "png", title: "PNG", detail: "One picture, 1080 × 1080" });
  });
  it("opens on PDF for LinkedIn documents, else the pictures", () => {
    expect(defaultKind("document", 6)).toBe("pdf");
    expect(defaultKind("carousel", 5)).toBe("zip");
    expect(defaultKind("post", 1)).toBe("png");
    expect(PRIMARY_LABEL.zip).toBe("Download ZIP");
  });
});

describe("file names and text files", () => {
  it("names files from the title, never empty", () => {
    expect(fileBase("Myth vs fact: GLP-1 is a shortcut")).toBe("myth-vs-fact-glp-1-is-a-shortcut");
    expect(fileBase("Café — crème brûlée")).toBe("cafe-creme-brulee");
    expect(fileBase("!!!")).toBe("post");
    expect(fileBase(null)).toBe("post");
    expect(fileBase("a".repeat(60))).toHaveLength(40);
    expect(slideFile("post", 1, 5)).toBe("post-2.png");
    expect(slideFile("post", 0, 1)).toBe("post.png");
  });
  it("alt text: one line per slide, and says when a slide has none", () => {
    expect(altTextFile({ slides: [...slides(1), ...slides(1, " ")] })).toBe(
      "Slide 1 of 2: A clinician on a video call\n\nSlide 2 of 2: (no alt text yet)\n",
    );
    expect(altTextFile({ slides: slides(1) })).toBe("A clinician on a video call\n");
  });
  it("caption: the card's words with their hashtags; nothing without a caption", () => {
    expect(captionFile("Weekly check-ins, real clinicians. #glp1")).toBe(
      "Weekly check-ins, real clinicians. #glp1\n",
    );
    expect(captionFile("  ")).toBeNull();
    expect(captionFile(null)).toBeNull();
  });
  it("only the ticked files, and no caption file without a caption", () => {
    const spec = { slides: slides(2) };
    expect(
      textFiles(spec, "Hi #glp1", "post", { alt: true, caption: true }).map((f) => f.name),
    ).toEqual(["post-alt-text.txt", "post-caption.txt"]);
    expect(textFiles(spec, null, "post", { alt: true, caption: true }).map((f) => f.name)).toEqual([
      "post-alt-text.txt",
    ]);
    expect(textFiles(spec, "Hi", "post", { alt: false, caption: false })).toEqual([]);
  });
});

describe("Copy for Figma", () => {
  // Only what toFigmaSvg reads (size and drawing steps).
  const drawing = (fill: string, words: string) =>
    ({
      width: 1080,
      height: 1350,
      ops: [
        { t: "rect", x: 0, y: 0, w: 1080, h: 1350, fill },
        {
          t: "text",
          x: 80,
          y: 1000,
          lines: [words],
          family: "Inter",
          weight: 700,
          size: 96,
          lineHeight: 1.1,
          fill: "#FFFFFF",
        },
      ] as Drawing["ops"],
    }) as unknown as Drawing;
  it("puts slides side by side as named groups, with real text and no embedded fonts", () => {
    const svg = toFigmaSvg([drawing("#111111", "One"), drawing("#222222", "Two & more")]);
    expect(svg).toContain('viewBox="0 0 2240 1350"');
    expect(svg).toContain('<g id="Slide 1">');
    expect(svg).toContain('<g id="Slide 2" transform="translate(1160 0)">');
    expect(svg).toContain(">Two &amp; more</tspan>");
    expect(svg).not.toContain("@font-face");
    expect(toFigmaSvg([drawing("#111111", "Solo")])).toContain('<g id="Post">');
    expect(toFigmaSvg([])).toBe("");
  });
});

// A 1 × 1 PNG.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

describe("ZIP and PDF", () => {
  it("zips the pictures and text files", async () => {
    const zip = await zipFiles([
      { name: "post-1.png", data: PNG },
      { name: "post-alt-text.txt", data: new TextEncoder().encode("Alt\n") },
    ]);
    const out = unzipSync(zip);
    expect(Object.keys(out)).toEqual(["post-1.png", "post-alt-text.txt"]);
    expect(out["post-1.png"]).toEqual(PNG);
    expect(new TextDecoder().decode(out["post-alt-text.txt"])).toBe("Alt\n");
  });
  it("one PDF page per slide, at the picture's size (1200 × 1500 px → 900 × 1125 pt)", async () => {
    const bytes = await pdfFromPngs([PNG, PNG, PNG], 1200, 1500);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getPage(0).getSize()).toEqual({ width: 900, height: 1125 });
  });
});
