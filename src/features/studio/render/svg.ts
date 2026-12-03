// Studio S1: drawing steps → one SVG string. The screen shows it, the PNG export draws it onto a canvas, and
// "Copy for Figma" (S5) puts it on the clipboard: one source, so they always match.
import type { Drawing, Op } from "./layout";

/** Text and attribute values are escaped: brand names and headlines are people's words. */
export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const num = (n: number) => String(Math.round(n * 100) / 100);
const family = (f: string) => `'${f.replace(/['\\]/g, "")}', sans-serif`;

/** First baseline of a text block whose top is at `y` (ascent ≈ 0.8 em, the extra line height split). */
export const firstBaseline = (y: number, size: number, lineHeight: number) =>
  y + size * ((lineHeight - 1) / 2 + 0.8);

function op(o: Op, i: number | string): string {
  if (o.t === "rect")
    return `<rect x="${num(o.x)}" y="${num(o.y)}" width="${num(o.w)}" height="${num(o.h)}"${o.r ? ` rx="${num(o.r)}"` : ""} fill="${esc(o.fill)}"${o.opacity !== undefined ? ` fill-opacity="${o.opacity}"` : ""}/>`;
  if (o.t === "image") {
    const aspect =
      o.fit === "cover" ? "xMidYMid slice" : `${o.align === "end" ? "xMax" : "xMin"}YMid meet`;
    const clip = o.r
      ? `<clipPath id="c${i}"><rect x="${num(o.x)}" y="${num(o.y)}" width="${num(o.w)}" height="${num(o.h)}" rx="${num(o.r)}"/></clipPath>`
      : "";
    return `${clip}<image href="${esc(o.href)}" x="${num(o.x)}" y="${num(o.y)}" width="${num(o.w)}" height="${num(o.h)}" preserveAspectRatio="${aspect}"${o.r ? ` clip-path="url(#c${i})"` : ""}/>`;
  }
  const base = firstBaseline(o.y, o.size, o.lineHeight);
  const spans = o.lines
    .map(
      (line, n) =>
        `<tspan x="${num(o.x)}" y="${num(base + n * o.size * o.lineHeight)}">${esc(line)}</tspan>`,
    )
    .join("");
  return `<text font-family="${esc(family(o.family))}" font-weight="${o.weight}" font-size="${num(o.size)}" fill="${esc(o.fill)}"${o.spacing ? ` letter-spacing="${num(o.spacing * o.size)}"` : ""}${o.opacity !== undefined ? ` fill-opacity="${o.opacity}"` : ""}${o.anchor === "end" ? ' text-anchor="end"' : ""}>${spans}</text>`;
}

/**
 * The whole drawing as SVG. `fontCss`: @font-face rules with the fonts inlined (exports), so the picture
 * doesn't depend on the page's fonts. `title`: what it says, for screen readers.
 */
export function toSvg(d: Drawing, o: { fontCss?: string; title?: string } = {}): string {
  const style = o.fontCss ? `<style>${o.fontCss}</style>` : "";
  const title = o.title ? `<title>${esc(o.title)}</title>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.width} ${d.height}" width="${d.width}" height="${d.height}">${title}${style}${d.ops.map(op).join("")}</svg>`;
}

/**
 * S5 "Copy for Figma": every slide side by side in one SVG, each a group named "Slide N", with no
 * embedded fonts (Figma uses its own copy of the Google font, so the words stay editable text layers;
 * checked by importing this SVG in Figma, 3 Dec). Pictures stay inside as data URLs.
 */
export function toFigmaSvg(drawings: readonly Drawing[], gap = 80): string {
  if (!drawings.length) return "";
  const height = Math.max(...drawings.map((d) => d.height));
  let x = 0;
  const groups = drawings.map((d, n) => {
    const name = drawings.length > 1 ? `Slide ${n + 1}` : "Post";
    const g = `<g id="${name}"${x ? ` transform="translate(${num(x)} 0)"` : ""}>${d.ops.map((o, i) => op(o, `${n}-${i}`)).join("")}</g>`;
    x += d.width + gap;
    return g;
  });
  const width = x - gap;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(width)} ${num(height)}" width="${num(width)}" height="${num(height)}">${groups.join("")}</svg>`;
}
