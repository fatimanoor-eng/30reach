// Studio S2: a post (visual) as stored: size, style, slides (text, layout, photo, alt text) and a snapshot of
// the brand it was made with (so posts already made keep their look). Pure: tested in visual-spec.test.ts.
import { type BrandFonts, type Swatch } from "../brand/brand-rules";
import { colourName } from "../brand/look-rules";
import { drawingText, layoutVisual } from "./render/layout";
import {
  type LayoutId,
  type SizeId,
  type Slide,
  type StyleId,
  styleColours,
  type Visual,
} from "./render/spec";
import type { Measure } from "./render/text-fit";

export type AssetRef = { bucket: string; path: string };

export type SlideSpec = Omit<Slide, "photo" | "index" | "total"> & {
  /** Alt text for screen readers (≤ 250 characters, S3 checks every slide has one). */
  alt: string;
  photo?: AssetRef | null;
};

export type BrandSnapshot = {
  name: string;
  palette: Swatch[];
  fonts: BrandFonts;
  upper?: boolean;
  logo?: AssetRef | null;
};

/** What Blip wrote for the options (make-options), kept so Shuffle can re-dress it for free. */
export type OptionText = {
  pillar: string;
  headlines: string[];
  small: string;
  label: string;
  number: { value: string; label: string } | null;
  points: string[];
};

export type VisualFormat = "post" | "carousel" | "story" | "document" | "cover";

export type VisualSpec = {
  size: SizeId;
  style: StyleId;
  slides: SlideSpec[];
  brand: BrandSnapshot;
  text?: OptionText;
  /** The option layouts shown last (Shuffle never shows them again straight away). */
  shown?: LayoutId[];
  /** Design with Blip: an asked-for background colour (may be off-palette; flagged in the checks). */
  bg?: string | null;
};

// ───────────────────────────────────────────── format and size

/** A card's platform + format → the visual's format and size (19d). Videos get a cover; LinkedIn documents. */
export function formatFor(
  platform: string | null,
  format: string | null,
): { format: VisualFormat; size: SizeId } {
  const f = (format ?? "").toLowerCase();
  if (f === "carousel") return { format: "carousel", size: "4:5" };
  if (f === "document") return { format: "document", size: "doc" };
  if (f === "story") return { format: "story", size: "9:16" };
  if (["reel", "video", "short"].includes(f)) return { format: "cover", size: "9:16" };
  if (platform === "linkedin" || platform === "x" || platform === "facebook")
    return { format: "post", size: "1:1" };
  return { format: "post", size: "4:5" };
}

export const FORMAT_LABEL: Record<VisualFormat, string> = {
  post: "Post",
  carousel: "Carousel",
  story: "Story",
  document: "Document",
  cover: "Video cover",
};

export const hasSlides = (f: VisualFormat) => f === "carousel" || f === "document";

// ───────────────────────────────────────────── the 4 options (19b) and Shuffle

const OPTION_STYLES: StyleId[] = ["dark", "light", "brand", "light"];

/** Layouts that can open a post, in the order options try them. */
const COVER_LAYOUTS: LayoutId[] = ["cover", "quote", "number", "photo", "list"];

/**
 * Four different layouts for the first slide: never the ones shown last time when there are enough others
 * (Shuffle), "number" only when Blip found a number, "list" only with points, "photo" only with a photo.
 */
export function pickLayouts(
  text: OptionText,
  o: { hasPhoto: boolean; avoid?: readonly LayoutId[]; turn?: number },
): LayoutId[] {
  const usable = COVER_LAYOUTS.filter(
    (l) =>
      (l !== "number" || !!text.number) &&
      (l !== "list" || text.points.length >= 2) &&
      (l !== "photo" || o.hasPhoto),
  );
  const turn = o.turn ?? 0;
  const rotated = [...usable.slice(turn % usable.length), ...usable.slice(0, turn % usable.length)];
  const fresh = rotated.filter((l) => !o.avoid?.includes(l));
  const out = [...fresh, ...rotated.filter((l) => !fresh.includes(l))];
  // Fewer than 4 layouts usable: the statement again, in another style.
  while (out.length < 4) out.push("cover");
  return out.slice(0, 4);
}

/** One option: the first slide in a layout and style; the carousel's other slides from Blip's points. */
export function optionSpec(
  text: OptionText,
  layout: LayoutId,
  style: StyleId,
  i: number,
  base: { size: SizeId; format: VisualFormat; brand: BrandSnapshot; photo?: AssetRef | null },
): VisualSpec {
  const headline = text.headlines[i % text.headlines.length] ?? text.headlines[0] ?? "";
  const cover: SlideSpec = {
    layout,
    headline,
    small: layout === "quote" ? text.label : layout === "number" ? text.number?.label : text.small,
    number: layout === "number" ? text.number?.value : undefined,
    items: layout === "list" ? text.points.slice(0, 5) : undefined,
    photo: layout === "photo" ? (base.photo ?? null) : null,
    alt: "",
  };
  const inner: SlideSpec[] = hasSlides(base.format)
    ? text.points.slice(0, 6).map((p) => ({ layout: "point", headline: p, alt: "" }))
    : [];
  return { size: base.size, style, slides: [cover, ...inner], brand: base.brand, text };
}

/** The 4 options: different layouts, styles in turn (dark, light, brand, light as in 19b). */
export function buildOptions(
  text: OptionText,
  base: { size: SizeId; format: VisualFormat; brand: BrandSnapshot; photo?: AssetRef | null },
  o: { avoid?: readonly LayoutId[]; turn?: number } = {},
): VisualSpec[] {
  const layouts = pickLayouts(text, { hasPhoto: !!base.photo, ...o });
  return layouts.map((layout, i) => ({
    ...optionSpec(text, layout, OPTION_STYLES[(i + (o.turn ?? 0)) % OPTION_STYLES.length], i, base),
    shown: layouts,
  }));
}

// ───────────────────────────────────────────── render and alt text

/** A stored slide → what the renderer draws (photo / logo URLs from the signed-URL map). */
export function toVisual(
  spec: VisualSpec,
  index: number,
  urls?: ReadonlyMap<string, string>,
): Visual {
  const slide = spec.slides[index] ?? spec.slides[0];
  const url = (ref?: AssetRef | null) => (ref ? (urls?.get(ref.path) ?? null) : null);
  return {
    size: spec.size,
    style: spec.style,
    bg: spec.bg ?? null,
    brand: { ...spec.brand, logo: url(spec.brand.logo) },
    slide: {
      ...slide,
      photo: url(slide.photo),
      index: index + 1,
      total: spec.slides.length,
    },
  };
}

/**
 * Alt text written from what the slide shows (19b: "Black slide with white text: Myth vs fact, GLP-1 is a
 * shortcut. Client logo top left."): its colours, its words in reading order, the photo and the logo.
 */
export function altText(spec: VisualSpec, index: number, measure: Measure): string {
  const v = toVisual(spec, index);
  const d = layoutVisual(v, measure);
  const c = styleColours(spec.brand.palette, spec.style, spec.bg);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const slide = spec.slides[index];
  const brand = spec.brand.name;
  const words = drawingText(d)
    .split(". ")
    .filter((w) => w && w !== brand && w.toLowerCase() !== brand.toLowerCase())
    .join(". ");
  const photo = !slide?.photo
    ? ""
    : slide.layout === "photo"
      ? " A photo above the words."
      : " A picture behind the words.";
  const logo = spec.brand.logo
    ? ` ${brand} logo ${slide?.layout === "quote" ? "bottom" : "top"} left.`
    : "";
  return `${cap(colourName(c.bg))} slide with ${colourName(c.fg)} text: ${words}.${photo}${logo}`
    .replace(/\.\./g, ".")
    .slice(0, 250);
}

// ───────────────────────────────────────────── Why this post (19b)

export type WhyPost = {
  text: string;
  source: {
    brand: string;
    date: string | null;
    format: string | null;
    likes: number | null;
  } | null;
  pillar: string | null;
};

type WhyInput = {
  id: string;
  competitor_id: string;
  platform: string;
  format: string | null;
  likes: number | null;
  comments: number | null;
  posted_at: string | null;
  counts_hidden?: boolean;
};

const median = (list: number[]) => {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const FORMAT_WORDS: Record<string, string> = {
  reel: "reels",
  carousel: "carousels",
  image: "single images",
  video: "videos",
  short: "shorts",
  document: "documents",
  text: "text posts",
};

/**
 * "Brand A’s carousels get 2.1× more engagement than its other posts." Built in code from the latest pull: the
 * competitor whose posts in this format (on this platform) beat its own other posts by the most (≥ 2 posts
 * of each), with its best such post as the example. No pull or nothing comparable → the brand's own reason.
 */
export function whyThisPost(
  posts: readonly WhyInput[],
  names: ReadonlyMap<string, string>,
  card: { platform: string | null; format: string | null },
  client: string,
  pillar: string | null,
): WhyPost {
  const fmt = (card.format ?? "").toLowerCase();
  const pool = posts.filter(
    (p) => !p.counts_hidden && (!card.platform || p.platform === card.platform),
  );
  const eng = (p: WhyInput) => (p.likes ?? 0) + (p.comments ?? 0);
  let best: { brand: string; ratio: number; post: WhyInput } | null = null;
  for (const [id, brand] of names) {
    const mine = pool.filter((p) => p.competitor_id === id);
    const these = mine.filter((p) => p.format === fmt);
    const others = mine.filter((p) => p.format !== fmt);
    if (these.length < 2 || others.length < 2) continue;
    const base = median(others.map(eng));
    if (base <= 0) continue;
    const ratio = median(these.map(eng)) / base;
    if (ratio > 1 && (!best || ratio > best.ratio))
      best = { brand, ratio, post: [...these].sort((a, b) => eng(b) - eng(a))[0] };
  }
  if (!best)
    return {
      text: pillar
        ? `Based on ${client}’s pillar ${pillar}. There’s no competitor data for this format yet.`
        : `Based on ${client}’s brand and voice. There’s no competitor data for this format yet.`,
      source: null,
      pillar,
    };
  const what = FORMAT_WORDS[fmt] ?? "posts like this";
  return {
    text: `${best.brand}’s ${what} get ${Math.round(best.ratio * 10) / 10}× more engagement than its other posts.`,
    source: {
      brand: best.brand,
      date: best.post.posted_at,
      format: best.post.format,
      likes: best.post.likes,
    },
    pillar,
  };
}

// ───────────────────────────────────────────── versions (19i)

const STYLE_WORD: Record<StyleId, string> = { light: "Light", dark: "Dark", brand: "Brand" };

/** What changed between two saves, for the version list ("changed the style to Dark"). */
export function changeNote(prev: VisualSpec, next: VisualSpec): string {
  if (prev.style !== next.style) return `changed the style to ${STYLE_WORD[next.style]}`;
  if (prev.size !== next.size)
    return `changed the size to ${next.size === "doc" ? "document" : next.size}`;
  if (next.slides.length > prev.slides.length) return "added a slide";
  if (next.slides.length < prev.slides.length) return "removed a slide";
  const moved =
    prev.slides.map((s) => s.headline).join("|") !== next.slides.map((s) => s.headline).join("|") &&
    [...prev.slides.map((s) => s.headline)].sort().join("|") ===
      [...next.slides.map((s) => s.headline)].sort().join("|");
  if (moved) return "reordered the slides";
  const i = next.slides.findIndex((s, n) => JSON.stringify(s) !== JSON.stringify(prev.slides[n]));
  if (i < 0) return "edited the post";
  const a = prev.slides[i];
  const b = next.slides[i];
  if ((a.photo?.path ?? null) !== (b.photo?.path ?? null))
    return `changed the photo on slide ${i + 1}`;
  if (a.alt !== b.alt && a.headline === b.headline) return `edited the alt text on slide ${i + 1}`;
  return `edited slide ${i + 1}`;
}

// ───────────────────────────────────────────── Studio home (19a)

/** "5 posts · 4 layouts · 3 styles" for the week strip (repetition is easy to spot). */
export function weekLine(specs: readonly VisualSpec[]): string {
  const n = specs.length;
  const layouts = new Set(specs.map((s) => s.slides[0]?.layout)).size;
  const styles = new Set(specs.map((s) => s.style)).size;
  const p = (k: number, one: string) => `${k} ${k === 1 ? one : `${one}s`}`;
  return [p(n, "post"), p(layouts, "layout"), p(styles, "style")].join(" · ");
}

/** The brand as it is now, for a new post (what the post keeps if the brand changes later). */
export function snapshotBrand(o: {
  name: string;
  palette: Swatch[];
  fonts: BrandFonts;
  logo?: AssetRef | null;
  upper?: boolean;
}): BrandSnapshot {
  return { name: o.name, palette: o.palette, fonts: o.fonts, logo: o.logo ?? null, upper: o.upper };
}
