// Brand page, refined (Figma 18i, 4 Dec 2026): "show, don't tell". The short pieces each tile shows; long
// descriptions live in the Edit drawers. Pure: tested in bento-rules.test.ts.
import type { DesignDna } from "./dna-api";

/** One short line: the first sentence, at most ~90 characters (cut at a word, with "…"). */
export function shortLine(text: string | null | undefined, max = 90): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const sentence = t.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? t;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max).replace(/\s+\S*$/, "");
  return `${cut.replace(/[,;:]$/, "")}…`;
}

/** Voice tile: the "sounds like" line; without one, the first sentence of the description. */
export function voiceQuote(v: { sample?: string | null; description?: string | null }): string {
  return v.sample?.trim() || shortLine(v.description, 120);
}

/** Design DNA tile: one style chip ("Calm and clinical"), from the summary's first clause. */
export function styleChip(dna: Pick<DesignDna, "summary">): string {
  const first = dna.summary.split(/[:;.,–—]/)[0]?.trim() ?? "";
  return first.length > 40 ? shortLine(first, 40) : first;
}

/** Up to 4 specimens, biggest first, labelled like "H1 64" (size capped for the tile in the view). */
export function specimens(dna: Pick<DesignDna, "type">) {
  return [...dna.type.scale]
    .sort((a, b) => b.size - a.size)
    .slice(0, 4)
    .map((s) => ({ ...s, label: `${s.role} ${Math.round(s.size)}` }));
}

/** The spacing tile: the base step and its multiples (bars that grow), in px. */
export const spacingSteps = (base: number) =>
  [1, 2, 3, 4, 6].map((n) => Math.max(2, Math.round(base * n)));

// ───────────────────────────────────────────── 18j edge cases (4 Dec)

/** Their own font file: .woff2 / .woff / .ttf / .otf, its content type; anything else → null. */
export const FONT_TYPES: Record<string, string> = {
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
};
export const MAX_FONT_BYTES = 1024 * 1024;
export function fontFileType(name: string): { ext: string; type: string } | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return FONT_TYPES[ext] ? { ext, type: FONT_TYPES[ext] } : null;
}

/**
 * The name an uploaded font goes by: the font the scan found ("Gilroy"), else the file's name
 * ("Gilroy-Bold.woff2" → "Gilroy Bold"). Only letters, digits and spaces (the database's rule), ≤ 60.
 */
export function fontFamilyFrom(original: string | undefined, fileName: string): string {
  const clean = (s: string) =>
    s
      .replace(/[^A-Za-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60)
      .trim();
  return clean(original ?? "") || clean(fileName.replace(/\.[^.]+$/, "")) || "Their font";
}

/** Photos tile: up to `max` places; with more photos than that, the last place is "+N" (the rest). */
export function photoPlaces(total: number, max = 6): { shown: number; more: number } {
  if (total <= max) return { shown: total, more: 0 };
  return { shown: max - 1, more: total - (max - 1) };
}
