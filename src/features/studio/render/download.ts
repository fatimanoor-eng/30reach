// Studio S5 (19g): Download. One PNG for a single post, a ZIP of PNGs for a carousel (fflate), a PDF for
// LinkedIn documents (pdf-lib, loaded only when someone exports one), and Copy for Figma (SVG on the
// clipboard: Figma pastes it as editable layers). Alt text and the caption go with it as text files by default.
// The pure parts (choices, names, text files) are tested in download.test.ts.
import { loadBrandFonts } from "../../brand/fonts";
import { PLATFORM_NAME, type Platform } from "../../../lib/platforms";
import type { VisualFormat, VisualSpec } from "../visual-spec";
import { toVisual } from "../visual-spec";
import { exportSvg, renderPng } from "./export";
import { canvasMeasure, clearMeasureCache } from "./measure";
import { SIZES } from "./spec";
import { toFigmaSvg } from "./svg";

export type DownloadKind = "png" | "zip" | "pdf" | "figma";

export type DownloadChoice = { kind: DownloadKind; title: string; detail: string };

const platformName = (p: string | null | undefined) =>
  p && p in PLATFORM_NAME ? PLATFORM_NAME[p as Platform] : null;

/** "1080 × 1350" */
export const sizeText = (spec: Pick<VisualSpec, "size">) =>
  `${SIZES[spec.size].w} × ${SIZES[spec.size].h}`;

/**
 * The three choices in 19g. The first is a single PNG for one-slide posts, a ZIP of PNGs for more:
 * "5 slides, 1080 × 1350, for Instagram".
 */
export function downloadChoices(
  spec: Pick<VisualSpec, "size" | "slides">,
  platform: string | null | undefined,
): DownloadChoice[] {
  const n = spec.slides.length;
  const forWhere = platformName(platform) ? `, for ${platformName(platform)}` : "";
  return [
    n > 1
      ? { kind: "zip", title: "ZIP of PNGs", detail: `${n} slides, ${sizeText(spec)}${forWhere}` }
      : { kind: "png", title: "PNG", detail: `One picture, ${sizeText(spec)}${forWhere}` },
    { kind: "pdf", title: "PDF", detail: "One file, for LinkedIn document posts" },
    { kind: "figma", title: "Copy for Figma", detail: "Paste into Figma as editable layers" },
  ];
}

/** What's picked when the dialog opens: PDF for LinkedIn documents, else the pictures. */
export function defaultKind(format: VisualFormat, slides: number): DownloadKind {
  if (format === "document") return "pdf";
  return slides > 1 ? "zip" : "png";
}

export const PRIMARY_LABEL: Record<DownloadKind, string> = {
  png: "Download PNG",
  zip: "Download ZIP",
  pdf: "Download PDF",
  figma: "Copy for Figma",
};

/** "Myth vs fact: GLP-1 is a shortcut" → "myth-vs-fact-glp-1-is-a-shortcut" (never empty). */
export function fileBase(title: string | null | undefined): string {
  const base = (title ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return base || "post";
}

/** "post-1.png" … for a carousel, "post.png" for one picture. */
export const slideFile = (base: string, i: number, n: number, ext = "png") =>
  n > 1 ? `${base}-${i + 1}.${ext}` : `${base}.${ext}`;

/** The alt text file: one line per slide ("Slide 2 of 5: …"); a slide without any says so. */
export function altTextFile(spec: Pick<VisualSpec, "slides">): string {
  const n = spec.slides.length;
  const lines = spec.slides.map((s, i) => {
    const alt = s.alt?.trim() || "(no alt text yet)";
    return n > 1 ? `Slide ${i + 1} of ${n}: ${alt}` : alt;
  });
  return `${lines.join("\n\n")}\n`;
}

/** The caption file (the card's caption, hashtags included), or null when there's no caption yet. */
export function captionFile(caption: string | null | undefined): string | null {
  const text = caption?.trim();
  return text ? `${text}\n` : null;
}

export type Extras = { alt: boolean; caption: boolean };

/** The text files that go with the pictures. */
export function textFiles(
  spec: Pick<VisualSpec, "slides">,
  caption: string | null | undefined,
  base: string,
  extras: Extras,
): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  if (extras.alt) out.push({ name: `${base}-alt-text.txt`, text: altTextFile(spec) });
  const cap = extras.caption ? captionFile(caption) : null;
  if (cap) out.push({ name: `${base}-caption.txt`, text: cap });
  return out;
}

// ───────────────────────────────────────────── in the browser

/**
 * Wait for the brand fonts (decision 5: never export in a fallback font). Measured widths taken before
 * they loaded are forgotten, so the words wrap as they will in the picture.
 */
export async function fontsReady(spec: VisualSpec): Promise<void> {
  const ok = await loadBrandFonts([spec.brand.fonts.heading, spec.brand.fonts.body]);
  await document.fonts.ready;
  if (!ok) throw new Error("fonts");
  clearMeasureCache();
}

async function pngs(spec: VisualSpec, urls?: ReadonlyMap<string, string>): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  for (let i = 0; i < spec.slides.length; i++) {
    const blob = await renderPng(toVisual(spec, i, urls), canvasMeasure, spec.slides[i].alt);
    out.push(new Uint8Array(await blob.arrayBuffer()));
  }
  return out;
}

const encode = (s: string) => new TextEncoder().encode(s);

/** Save one file (an <a download> click). */
export function saveFile(data: BlobPart, name: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** PNGs → one PDF, a page per slide at the picture's size (1200 × 1500 px → 900 × 1125 pt). */
export async function pdfFromPngs(list: Uint8Array[], w: number, h: number): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const pw = w * 0.75;
  const ph = h * 0.75;
  for (const bytes of list) {
    const img = await doc.embedPng(bytes);
    doc.addPage([pw, ph]).drawImage(img, { x: 0, y: 0, width: pw, height: ph });
  }
  return doc.save();
}

/** Files → a ZIP (PNGs are already compressed: stored as they are). */
export async function zipFiles(files: { name: string; data: Uint8Array }[]): Promise<Uint8Array> {
  const { zipSync } = await import("fflate");
  return zipSync(
    Object.fromEntries(
      files.map((f) => [f.name, [f.data, { level: f.name.endsWith(".png") ? 0 : 6 }]]),
    ),
  );
}

/** Every slide as one SVG for Figma. */
export async function figmaSvg(
  spec: VisualSpec,
  urls?: ReadonlyMap<string, string>,
): Promise<string> {
  const drawings = [];
  for (let i = 0; i < spec.slides.length; i++)
    drawings.push((await exportSvg(toVisual(spec, i, urls), canvasMeasure)).drawing);
  return toFigmaSvg(drawings);
}

/**
 * Run one download. PNG / PDF: the file, then the text files beside it. ZIP: the text files inside it.
 * Figma: the SVG on the clipboard (no files).
 */
export async function runDownload(args: {
  kind: DownloadKind;
  spec: VisualSpec;
  title: string;
  caption: string | null | undefined;
  extras: Extras;
  urls?: ReadonlyMap<string, string>;
}): Promise<void> {
  const { kind, spec, caption, extras, urls } = args;
  await fontsReady(spec);
  const base = fileBase(args.title);
  const n = spec.slides.length;

  if (kind === "figma") {
    const svg = await figmaSvg(spec, urls);
    await navigator.clipboard.writeText(svg);
    return;
  }
  const texts = textFiles(spec, caption, base, extras);
  const pictures = await pngs(spec, urls);

  if (kind === "zip") {
    const zip = await zipFiles([
      ...pictures.map((data, i) => ({ name: slideFile(base, i, n), data })),
      ...texts.map((t) => ({ name: t.name, data: encode(t.text) })),
    ]);
    saveFile(zip as BlobPart, `${base}.zip`, "application/zip");
    return;
  }
  if (kind === "pdf") {
    const { w, h } = SIZES[spec.size];
    saveFile((await pdfFromPngs(pictures, w, h)) as BlobPart, `${base}.pdf`, "application/pdf");
  } else {
    pictures.forEach((data, i) => saveFile(data as BlobPart, slideFile(base, i, n), "image/png"));
  }
  for (const t of texts) saveFile(t.text, t.name, "text/plain;charset=utf-8");
}
