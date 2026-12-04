// Design with Blip (2 Dec 2026, Figma 19m / 19n / M28d): the browser's part. Blip's drafts (checked and with
// their photos resolved by design-chat) → posts our renderer draws; the canvas checks; the scenes allowance.
// Draft types mirror supabase/functions/_shared/design-chat-logic.ts (kept in sync by hand).
import { styleColours } from "./render/spec";
import type { LayoutId, SizeId, StyleId } from "./render/spec";
import type { Drawing } from "./render/layout";
import type { Measure } from "./render/text-fit";
import {
  altText,
  type AssetRef,
  type BrandSnapshot,
  type VisualFormat,
  type VisualSpec,
} from "./visual-spec";

export type BlipSlide = {
  layout: LayoutId;
  headline: string;
  small: string;
  number: string;
  items: string[];
  fact: string;
  big: boolean;
  photo: AssetRef | null;
};
export type BlipDraft = { style: StyleId; bg: string | null; slides: BlipSlide[] };

export type ChatMessage = {
  id: string;
  chat_id: string;
  role: "user" | "blip";
  body: string;
  chips: string[] | null;
  options: BlipDraft[] | null;
  change: BlipDraft | null;
  visual_id: string | null;
  before: VisualSpec | null;
  scene: AssetRef | null;
  photo: AssetRef | null;
  /** Live test: an inspiration image's design, as Blip read it (the image itself is never kept). */
  inspiration?: { layout: string; mood: string; hierarchy: string } | null;
  created_at: string;
};

export type ChatRow = {
  id: string;
  client_id: string;
  title: string;
  platform: string | null;
  size: SizeId | null;
  visual_id: string | null;
  /** Private chats (3 Dec): the idea / dated moment a smart start made it from. Missing before the migration. */
  idea_id?: string | null;
  moment_key?: string | null;
  created_at: string;
  updated_at: string;
};

/** Workers AI's free day (mirrors design-chat-logic: 10,000 units, ~173 a scene, off below 2 left). */
export const DAILY_UNITS = 10_000;
export const SCENE_UNITS = 173;
export const scenesLeft = (usedUnits: number) =>
  Math.max(0, Math.floor((DAILY_UNITS - Math.max(0, usedUnits)) / SCENE_UNITS));

/** A draft → the post the renderer draws (alt text written from what it shows). */
export function draftToSpec(
  d: BlipDraft,
  base: { size: SizeId; brand: BrandSnapshot },
  measure: Measure,
): VisualSpec {
  const spec: VisualSpec = {
    size: base.size,
    style: d.style,
    bg: d.bg,
    brand: base.brand,
    slides: d.slides.map((s) => ({
      layout: s.layout,
      headline: s.headline,
      small: s.small || undefined,
      number: s.number || undefined,
      items: s.items.length ? s.items : undefined,
      fact: s.fact || undefined,
      big: s.big || undefined,
      photo: s.photo,
      alt: "",
    })),
  };
  return { ...spec, slides: spec.slides.map((s, i) => ({ ...s, alt: altText(spec, i, measure) })) };
}

/** carousel when there's more than one slide; else the size's own kind. */
/**
 * Live test (3 Dec): the request is a carousel (2 options come back, not 4). Mirrors wantsCarousel in
 * supabase/functions/_shared/design-chat-logic.ts (kept in sync by hand): only for the waiting state.
 */
export function wantsCarousel(message: string): boolean {
  if (/\b(single|one|1)[- ](post|slide|image|picture|graphic)\b/i.test(message)) return false;
  if (/\b(carousel|slides|slideshow|swipe)\b/i.test(message)) return true;
  if (
    /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|a few|several|some)\s+(?:[a-z-]+\s+)?(?:tips|steps|points|ways|reasons|myths|habits|mistakes|facts|rules|signs|lessons|tricks|hacks|ideas|things|questions)\b/i.test(
      message,
    )
  )
    return true;
  return /\b(tips|steps|ways|reasons|myths|habits|mistakes|facts|rules|signs|lessons|tricks|hacks)\b/i.test(
    message,
  );
}

/** "5 slides" on an option card (carousels only). */
export const slidesTag = (n: number) => (n > 1 ? `${n} slides` : null);

export function formatOf(spec: VisualSpec): VisualFormat {
  if (spec.slides.length > 1) return spec.size === "doc" ? "document" : "carousel";
  return spec.size === "9:16" ? "story" : "post";
}

export type Check = { id: "read" | "contrast" | "colour"; label: string; ok: boolean };

/**
 * The canvas checks Studio can work out itself (S3 adds voice and health claims): text big enough to read
 * (≥ 24 px at full size for a post 1080 px across its shorter side; in proportion for others, so the wide 16:9
 * for X is judged like the rest; nothing cut), words AA on the background, and an asked-for colour that isn't one
 * of the brand's (allowed, flagged so a reviewer notices).
 */
export function canvasChecks(spec: VisualSpec, drawings: readonly Drawing[]): Check[] {
  const read = drawings.every(
    (d) => d.fits && (d.smallestText * 1080) / Math.min(d.width, d.height) >= 24,
  );
  const c = styleColours(spec.brand.palette, spec.style, spec.bg);
  const contrast = contrastOk(c.fg, c.bg);
  const brandColours = new Set(spec.brand.palette.map((p) => p.hex.toUpperCase()));
  const offPalette = !!spec.bg && !brandColours.has(spec.bg.toUpperCase());
  return [
    { id: "read", label: "Text is easy to read", ok: read },
    { id: "contrast", label: "Good contrast (AA)", ok: contrast },
    ...(offPalette
      ? [{ id: "colour" as const, label: `Not a brand colour (${spec.bg})`, ok: false }]
      : []),
  ];
}

function lum(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastOk(fg: string, bg: string): boolean {
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05) >= 4.5;
}

/** "Option 1 · Version 2" over the canvas. */
export const canvasLabel = (option: number | null, version: number | null) =>
  [option ? `Option ${option}` : null, version ? `Version ${version}` : null]
    .filter(Boolean)
    .join(" · ");
