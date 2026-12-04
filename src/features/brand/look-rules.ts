// Brand B4 (Figma 18c "Next to competitors" + pillar stats): pure rules, tested in look-rules.test.ts.
// The browser reads colours from top-post thumbnails, names them, picks which posts go on the contact sheet
// and which captions Blip sorts into pillars. brand-insights (Edge Function) does the AI part.

import { engagement, type OverviewPost } from "../overview/metrics";
import { type Brand, colorOf, type Pillar, type PaletteRole } from "./brand-rules";
import { libraryFont } from "./fonts";

export const SHEET_POSTS = 6; // per row on the contact sheet
export const MAX_COMPETITOR_ROWS = 8;
export const CAPTIONS_PER_BRAND = 10;
export const MAX_CAPTIONS = 80;

// ───────────────────────────────────────────── colour names

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function hsl(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === r
      ? ((g - b) / d + (g < b ? 6 : 0)) * 60
      : max === g
        ? ((b - r) / d + 2) * 60
        : ((r - g) / d + 4) * 60;
  return { h, s, l };
}

/** A plain colour word for a hex ("#9DB0A0" → "sage", "#F2684F" → "coral", "#0B2545" → "navy"). */
export function colourName(hex: string): string {
  const { h, s, l } = hsl(hex);
  if (l < 0.13) return "black";
  if (l > 0.97 || (l > 0.93 && s < 0.2)) return "white";
  if (l > 0.84 && s < 0.7 && h >= 30 && h < 65) return "cream";
  if (s < 0.08) return l > 0.7 ? "light grey" : "grey";
  if (h < 15 || h >= 345) {
    if (l > 0.7) return "pink";
    if (l < 0.3) return "burgundy";
    return l > 0.55 ? "coral" : "red";
  }
  if (h < 40) {
    if (l < 0.35 || (s < 0.35 && l < 0.6)) return "brown";
    if (l > 0.75) return "beige";
    return h < 25 && l > 0.5 ? "coral" : "orange";
  }
  if (h < 65) {
    if (l < 0.35) return "olive";
    if (s < 0.35) return "beige";
    return "yellow";
  }
  if (h < 165) {
    if (s < 0.35) return "sage";
    return l < 0.3 ? "dark green" : "green";
  }
  if (h < 195) return "teal";
  if (h < 250) {
    if (l < 0.3) return "navy";
    if (l > 0.72) return "light blue";
    return "blue";
  }
  if (h < 290) return l > 0.72 ? "lilac" : "purple";
  return l > 0.6 ? "pink" : "magenta";
}

/** "navy + white": the first two different colour names, in order. */
export function colourWords(hexes: readonly string[]): string {
  const names: string[] = [];
  for (const hex of hexes) {
    const n = colourName(hex);
    if (!names.includes(n)) names.push(n);
    if (names.length === 2) break;
  }
  return names.join(" + ");
}

// ───────────────────────────────────────────── colours from pictures

const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b]
    .map((v) => Math.round(v).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;

/**
 * The main colours of some pictures (RGBA pixels, already shrunk): pixels are grouped into coarse bins,
 * each bin's real average is its colour, near-identical colours are merged, most common first.
 */
export function dominantColours(pixels: Uint8ClampedArray | number[], max = 4): string[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue; // see-through
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bin.n++;
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bins.set(key, bin);
  }
  const groups: { n: number; r: number; g: number; b: number }[] = [];
  const sorted = [...bins.values()].sort((a, b) => b.n - a.n);
  for (const bin of sorted) {
    const [r, g, b] = [bin.r / bin.n, bin.g / bin.n, bin.b / bin.n];
    const near = groups.find((x) => Math.hypot(x.r / x.n - r, x.g / x.n - g, x.b / x.n - b) < 48);
    if (near) {
      near.n += bin.n;
      near.r += bin.r;
      near.g += bin.g;
      near.b += bin.b;
    } else groups.push({ ...bin });
  }
  return groups
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((x) => toHex(x.r / x.n, x.g / x.n, x.b / x.n));
}

// ───────────────────────────────────────────── which posts

type Post = Pick<
  OverviewPost,
  | "id"
  | "competitor_id"
  | "likes"
  | "comments"
  | "counts_hidden"
  | "thumbnail_path"
  | "caption"
  | "posted_at"
>;
const byEngagement = (a: Post, b: Post) =>
  engagement(b as OverviewPost) - engagement(a as OverviewPost) ||
  (b.posted_at ?? "").localeCompare(a.posted_at ?? "");

/** Each competitor's top posts that have a picture (for the sheet and its colours), best first. */
export function sheetPosts<T extends Post>(
  posts: readonly T[],
  perBrand = SHEET_POSTS,
): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const p of [...posts]
    .filter((x) => x.thumbnail_path && !x.counts_hidden)
    .sort(byEngagement)) {
    const list = out.get(p.competitor_id) ?? [];
    if (list.length < perBrand) list.push(p);
    out.set(p.competitor_id, list);
  }
  return out;
}

/** Competitors' top posts with a caption (Blip sorts them into pillars): ≤ 10 each, ≤ 80 in all. */
export function captionPosts<T extends Post>(posts: readonly T[]): T[] {
  const per = new Map<string, number>();
  const out: T[] = [];
  for (const p of [...posts]
    .filter((x) => x.caption?.trim() && !x.counts_hidden)
    .sort(byEngagement)) {
    const n = per.get(p.competitor_id) ?? 0;
    if (n >= CAPTIONS_PER_BRAND) continue;
    per.set(p.competitor_id, n + 1);
    out.push(p);
    if (out.length === MAX_CAPTIONS) break;
  }
  return out;
}

// ───────────────────────────────────────────── lines on the card

/** The client's own colours for its row: brand colours first (primary, accent, extra), then bg / text. */
export function clientPalette(brand: Brand): string[] {
  const order: PaletteRole[] = ["text", "bg", "primary", "accent"];
  return order.map((r) => colorOf(brand.palette, r)).filter((h): h is string => !!h);
}

export function clientColours(brand: Brand): string {
  const own = (["primary", "accent", "extra"] as const)
    .map((r) => colorOf(brand.palette, r))
    .filter((h): h is string => !!h);
  return colourWords(own.length ? own : clientPalette(brand).slice().reverse());
}

/** "serif headlines" from the heading font (18c's client row). */
export function headlineWords(brand: Brand): string | null {
  const cat = libraryFont(brand.fonts.heading?.family)?.category;
  return cat === "serif"
    ? "serif headlines"
    : cat === "display"
      ? "bold headlines"
      : cat
        ? "sans headlines"
        : null;
}

/** "NAVY + WHITE · STUDIO PRODUCT SHOTS" (shown upper-case by the mono label style). */
export const lookLine = (...parts: (string | null | undefined)[]) =>
  parts.filter((p) => p && p.trim()).join(" · ");

// ───────────────────────────────────────────── the saved look

export type LookBrand = {
  key: string;
  name: string;
  palette: string[];
  colours: string;
  style: string;
};
export type PillarStat = {
  id: string;
  name: string;
  share: number;
  posts: number;
  format: string | null;
  multiple: number | null;
};
export type PullLook = {
  pull_id: string;
  brands: LookBrand[];
  note: string | null;
  pillars: PillarStat[];
  pillars_key: string;
  missing: ("style" | "note" | "pillars")[];
  updated_at: string;
};

/** Same key as brand-insights: the pillars the stats were made for. */
export const pillarsKey = (pillars: readonly Pick<Pillar, "id" | "name">[]) =>
  pillars.map((p) => `${p.id}:${p.name.toLowerCase()}`).join("|");

/** The client's pillars changed since the stats were made (18c: "Update"). */
export const statsOutOfDate = (look: PullLook, pillars: readonly Pillar[]) =>
  pillars.length > 0 && look.pillars_key !== pillarsKey(pillars);

/** "34% of competitors’ top posts" and "Carousels win · 2.1×" for a pillar, or nulls. */
export function pillarLines(stat: PillarStat | undefined): {
  share: string | null;
  wins: string | null;
} {
  if (!stat) return { share: null, wins: null };
  return {
    share: `${stat.share}% of competitors’ top posts`,
    wins: stat.format ? `${stat.format} win${stat.multiple ? ` · ${stat.multiple}×` : ""}` : null,
  };
}
