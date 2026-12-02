// Studio S1: measuring text with the real font, in the browser (canvas). Use it only after the brand fonts
// have loaded (useBrandFonts / loadBrandFonts), or widths come from the fallback font.
import type { FontSpec, Measure } from "./text-fit";

let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

export const canvasMeasure: Measure = (text: string, f: FontSpec) => {
  const key = `${f.weight}|${f.size}|${f.family}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * f.size * 0.55;
  ctx.font = `${f.weight} ${f.size}px '${f.family.replace(/'/g, "")}', sans-serif`;
  const width = ctx.measureText(text).width;
  if (cache.size > 5000) cache.clear();
  cache.set(key, width);
  return width;
};

/** Measured widths go stale when a font finishes loading; forget them then. */
export const clearMeasureCache = () => cache.clear();
