// Studio S1: what a visual is made of. Pure data: the templates (layout.ts) turn it into drawing steps, svg.ts
// into one SVG (the screen and every export use the same SVG). Specs are stored as JSON with a visual's
// versions in S2, never as a picture.
import {
  type BrandFonts,
  colorOf,
  contrastRatio,
  luminance,
  readableOn,
  type Swatch,
} from "../../brand/brand-rules";

export type SizeId = "4:5" | "1:1" | "9:16" | "16:9" | "doc";
export const SIZES: Record<SizeId, { w: number; h: number; label: string }> = {
  "4:5": { w: 1080, h: 1350, label: "Portrait 4:5" },
  "1:1": { w: 1080, h: 1080, label: "Square 1:1" },
  "9:16": { w: 1080, h: 1920, label: "Story 9:16" },
  "16:9": { w: 1600, h: 900, label: "Wide 16:9" },
  doc: { w: 1200, h: 1500, label: "LinkedIn document" },
};

/**
 * cover   a statement (19b option 1/2): logo, a big headline at the bottom, a small line ("Swipe →")
 * quote   a myth or a quote (option 3): small label, the words in quotes, logo at the bottom
 * number  a big number with what it means ("12+ weeks…")
 * list    a headline and up to 5 numbered points
 * photo   a photo on top, the headline below (option 4)
 * point   an inner carousel slide: "01" and one point (19b slides 2–5)
 */
export type LayoutId = "cover" | "quote" | "number" | "list" | "photo" | "point";
export const LAYOUTS: LayoutId[] = ["cover", "quote", "number", "list", "photo", "point"];

/** Light: the brand's background. Dark: its text colour (or ink) behind light words. Brand: its main colour. */
export type StyleId = "light" | "dark" | "brand";
export const STYLES: StyleId[] = ["light", "dark", "brand"];

export type Slide = {
  layout: LayoutId;
  headline: string;
  /** cover: "Swipe"; quote: the label ("Myth"); number / photo / point: a line under it. */
  small?: string;
  /** list: the points. */
  items?: string[];
  /** number: "12+". point: "01" when left out. */
  number?: string;
  /** quote (Design with Blip, 2 Dec): the fact under a myth, after a divider and a "Fact" label. */
  fact?: string;
  /** Design with Blip: "bigger headline": the headline may grow 25 % (still fitted, so it never spills). */
  big?: boolean;
  /** photo: an image URL (a data URL when exporting). Other layouts (Design with Blip): a background
   * picture, full-bleed under a scrim of the background colour so the words still read. */
  photo?: string | null;
  /** In a carousel: this slide's place ("1/5" in the corner). */
  index?: number;
  total?: number;
};

export type BrandKit = {
  name: string;
  palette: Swatch[];
  fonts: BrandFonts;
  /** The logo's URL (data URL when exporting); none → the name in the heading font. */
  logo?: string | null;
  /** Bold-style brands set headlines in capitals. */
  upper?: boolean;
};

export type Visual = {
  size: SizeId;
  style: StyleId;
  slide: Slide;
  brand: BrandKit;
  /** Design with Blip (2 Dec): a background colour someone asked for, maybe off-palette ("purple"). */
  bg?: string | null;
};

/** A #RRGGBB colour, or null. */
export const hexColour = (v: unknown): string | null =>
  typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toUpperCase() : null;

/**
 * bg / fg: background and words (AA). accent: small words and numbers in the accent colour (≥ 3:1, else the
 * words' colour). mark: shapes that only decorate (the bar under a headline): the brand's accent whenever it
 * shows at all, as in 19b's coral bar on cream.
 */
export type Colours = { bg: string; fg: string; accent: string; mark: string };

const INK = "#0B0B0C";
const WHITE = "#FFFFFF";

/** The words' colour on `bg`: the brand's own text or background colour when it reads (AA), else ink / white. */
function wordsOn(bg: string, palette: readonly Swatch[]): string {
  for (const role of ["text", "bg"] as const) {
    const hex = colorOf(palette, role);
    if (hex && contrastRatio(hex, bg) >= 4.5) return hex;
  }
  return readableOn(bg);
}

/**
 * The three styles from the brand's palette. Text always reads (AA, ≥ 4.5); the accent is used for bars and
 * big numbers only when it shows against the background (≥ 3), else the words' colour.
 */
export function styleColours(
  palette: readonly Swatch[],
  style: StyleId,
  /** An asked-for background (off-palette allowed): the words still read, AA. */
  custom?: string | null,
): Colours {
  const text = colorOf(palette, "text") ?? INK;
  const back = colorOf(palette, "bg") ?? WHITE;
  const bg =
    hexColour(custom) ??
    (style === "light"
      ? back
      : style === "dark"
        ? luminance(text) < 0.2
          ? text
          : INK
        : (colorOf(palette, "primary") ?? colorOf(palette, "accent") ?? text));
  const fg = wordsOn(bg, palette);
  const accent = colorOf(palette, "accent");
  return {
    bg,
    fg,
    accent: accent && accent !== bg && contrastRatio(accent, bg) >= 3 ? accent : fg,
    mark: accent && contrastRatio(accent, bg) >= 1.5 ? accent : fg,
  };
}
