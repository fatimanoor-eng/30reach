// Studio S1: a visual → PNG, in the browser. The fonts (Google Fonts, decision 1 Dec) and pictures are put
// inside the SVG as data URLs, so the PNG looks exactly like the screen and doesn't depend on the page.
// Waits for the fonts first (decision 5). No new dependencies: SVG → <img> → canvas → PNG.
import type { BrandFont } from "../../brand/brand-rules";
import { googleFontsHref } from "../../brand/fonts";
import { type Drawing, layoutVisual } from "./layout";
import type { Measure } from "./text-fit";
import { SIZES, type Visual } from "./spec";
import { toSvg } from "./svg";

export type FontFace = {
  family: string;
  weight: string;
  style: string;
  url: string;
  unicodeRange: string | null;
};

/**
 * The @font-face rules in a Google Fonts CSS2 stylesheet, latin subset only (what posts use; the other
 * subsets would make every export heavier). A face without a unicode-range is kept too.
 */
export function parseFontFaces(css: string): FontFace[] {
  const out: FontFace[] = [];
  for (const m of css.matchAll(/(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*{([^}]*)}/g)) {
    const [, subset, block] = m;
    const prop = (name: string) =>
      block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1].trim() ?? null;
    const url = block.match(/url\((['"]?)([^'")]+)\1\)/)?.[2];
    const family = prop("font-family")?.replace(/^['"]|['"]$/g, "");
    if (!url || !family) continue;
    if (subset && subset !== "latin") continue;
    out.push({
      family,
      weight: prop("font-weight") ?? "400",
      style: prop("font-style") ?? "normal",
      url,
      unicodeRange: prop("unicode-range"),
    });
  }
  return out;
}

/** @font-face CSS with each font file inlined. */
export function fontFaceCss(faces: readonly (FontFace & { data: string })[]): string {
  return faces
    .map(
      (f) =>
        `@font-face{font-family:'${f.family.replace(/'/g, "")}';font-style:${f.style};font-weight:${f.weight};src:url(${f.data}) format('woff2');${f.unicodeRange ? `unicode-range:${f.unicodeRange};` : ""}}`,
    )
    .join("");
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** A picture's URL → a data URL (null if it can't be fetched: the export goes on without it). */
export async function toDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  try {
    const res = await fetch(url);
    return res.ok ? await blobToDataUrl(await res.blob()) : null;
  } catch {
    return null;
  }
}

const fontCache = new Map<string, Promise<string>>();

/** The brand fonts as inline @font-face CSS (cached per font set). "" if Google Fonts can't be reached. */
export function embeddedFonts(fonts: readonly (BrandFont | undefined)[]): Promise<string> {
  const href = googleFontsHref(fonts);
  if (!href) return Promise.resolve("");
  let css = fontCache.get(href);
  if (!css) {
    css = (async () => {
      try {
        const res = await fetch(href);
        if (!res.ok) return "";
        const faces = parseFontFaces(await res.text());
        const withData = await Promise.all(
          faces.map(async (f) => ({ ...f, data: (await toDataUrl(f.url)) ?? "" })),
        );
        return fontFaceCss(withData.filter((f) => f.data));
      } catch {
        return "";
      }
    })();
    fontCache.set(href, css);
  }
  return css;
}

/** The SVG for exporting: pictures and fonts inside it. */
export async function exportSvg(v: Visual, measure: Measure, title?: string) {
  const [logo, photo, fontCss] = await Promise.all([
    toDataUrl(v.brand.logo),
    toDataUrl(v.slide.photo),
    embeddedFonts([v.brand.fonts.heading, v.brand.fonts.body]),
  ]);
  const drawing: Drawing = layoutVisual(
    { ...v, brand: { ...v.brand, logo }, slide: { ...v.slide, photo } },
    measure,
  );
  return { svg: toSvg(drawing, { fontCss, title }), drawing };
}

/** The visual as a PNG at full size (1080 × 1350 for 4:5). */
export async function renderPng(v: Visual, measure: Measure, title?: string): Promise<Blob> {
  const { svg } = await exportSvg(v, measure, title);
  const { w, h } = SIZES[v.size];
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("png failed"))), "image/png"),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
