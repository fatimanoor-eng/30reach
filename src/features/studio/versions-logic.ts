// S6 (4 Dec 2026, Figma 19l): versions for other platforms. One post, re-flowed for each size by our own
// renderer: the words, style, photo and logo carry over, the text is re-fitted, the layout moves. Pure: tested
// in versions-logic.test.ts.
//
// A version is its own post (visuals.parent_id = the original), a draft with its own review, and its own
// calendar card on the same day when the original has one. It remembers which content of the original it was
// made from (`source.key`), so the original can offer "Update versions" once it changes.
import { layoutVisual } from "./render/layout";
import type { SizeId } from "./render/spec";
import type { Measure } from "./render/text-fit";
import { altText, hasSlides, toVisual, type VisualFormat, type VisualSpec } from "./visual-spec";

export type TargetId = "instagram" | "tiktok" | "linkedin" | "story" | "facebook" | "x";
export const TARGET_IDS: TargetId[] = ["instagram", "tiktok", "linkedin", "story", "facebook", "x"];

export type Target = {
  id: TargetId;
  /** "TikTok cover" */
  label: string;
  /** "9:16", "1:1 · PDF carousel" */
  meta: string;
  platform: "instagram" | "tiktok" | "linkedin" | "facebook" | "x";
  size: SizeId;
  format: VisualFormat;
  /** The calendar card's format (calendar-ui FORMATS). */
  cardFormat: string;
};

/** The sizes for a post with or without slides (a carousel stays a carousel where the platform has one). */
export function targetFor(id: TargetId, slides: boolean): Target {
  switch (id) {
    case "instagram":
      return slides
        ? {
            id,
            label: "Instagram",
            meta: "4:5 · Carousel",
            platform: "instagram",
            size: "4:5",
            format: "carousel",
            cardFormat: "carousel",
          }
        : {
            id,
            label: "Instagram",
            meta: "4:5",
            platform: "instagram",
            size: "4:5",
            format: "post",
            cardFormat: "image",
          };
    case "tiktok":
      return {
        id,
        label: "TikTok cover",
        meta: "9:16",
        platform: "tiktok",
        size: "9:16",
        format: "cover",
        cardFormat: "video",
      };
    case "linkedin":
      return slides
        ? {
            id,
            label: "LinkedIn",
            meta: "PDF carousel",
            platform: "linkedin",
            size: "doc",
            format: "document",
            cardFormat: "document",
          }
        : {
            id,
            label: "LinkedIn",
            meta: "1:1",
            platform: "linkedin",
            size: "1:1",
            format: "post",
            cardFormat: "image",
          };
    case "story":
      return {
        id,
        label: "Story",
        meta: "9:16",
        platform: "instagram",
        size: "9:16",
        format: "story",
        cardFormat: "story",
      };
    case "facebook":
      return {
        id,
        label: "Facebook",
        meta: "1:1",
        platform: "facebook",
        size: "1:1",
        format: "post",
        cardFormat: "image",
      };
    case "x":
      return {
        id,
        label: "X",
        meta: "16:9",
        platform: "x",
        size: "16:9",
        format: "post",
        cardFormat: "image",
      };
  }
}

/** Which target a post already is (its platform, format and size), if any: "Original" in the picker. */
export function targetOf(v: {
  platform: string | null;
  format: VisualFormat;
  spec: Pick<VisualSpec, "size">;
}): TargetId | null {
  if (v.format === "story") return "story";
  if (v.platform === "tiktok") return "tiktok";
  const p = v.platform as TargetId | null;
  if (p && (TARGET_IDS as string[]).includes(p)) {
    const t = targetFor(p, hasSlides(v.format));
    if (t.size === v.spec.size) return p;
  }
  return null;
}

/** The picker's ticks to start with (Figma 19l: TikTok and LinkedIn for an Instagram carousel). */
export function defaultTicks(original: TargetId | null, made: readonly TargetId[]): TargetId[] {
  const order: TargetId[] =
    original === "instagram" || original === null
      ? ["tiktok", "linkedin"]
      : original === "linkedin" || original === "x" || original === "facebook"
        ? ["instagram", "story"]
        : ["instagram", "linkedin"];
  return order.filter((t) => t !== original && !made.includes(t));
}

// ───────────────────────────────────────────── the content fingerprint

/**
 * What a version is made from: each slide's words, layout and photo, the style and background (not the size,
 * not the alt text, not the brand snapshot). Two posts with the same key say and look the same.
 */
export function contentKey(spec: VisualSpec): string {
  const parts = [
    spec.style,
    spec.bg ?? "",
    ...spec.slides.map((s) =>
      [
        s.layout,
        s.headline,
        s.small ?? "",
        (s.items ?? []).join("|"),
        s.number ?? "",
        s.fact ?? "",
        s.photo?.path ?? "",
        s.big ? "big" : "",
      ].join("¦"),
    ),
  ].join("§");
  // djb2: short and stable (not for security; only "has it changed").
  let h = 5381;
  for (let i = 0; i < parts.length; i++) h = ((h << 5) + h + parts.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export type VersionSource = { id: string; key: string };
export type SpecWithSource = VisualSpec & { source?: VersionSource };

/** A version made from older content than the original has now. */
export function isOutdated(version: SpecWithSource, original: VisualSpec): boolean {
  return !!version.source && version.source.key !== contentKey(original);
}

// ───────────────────────────────────────────── re-flow

export type Overflow = { slide: number; text: string; max: number };

/**
 * The original, re-flowed for a target: its size; all slides where the target takes slides (carousel,
 * document), otherwise the first one (a cover, a story, a single post). Alt text is written again for the new
 * size unless someone wrote it by hand. `overflow`: headlines that don't fit even at their smallest size, with
 * about how many characters would (for Blip to shorten).
 */
export function reflow(
  original: VisualSpec,
  target: Pick<Target, "size" | "format">,
  sourceId: string,
  measure: Measure,
): { spec: SpecWithSource; overflow: Overflow[] } {
  const slides = hasSlides(target.format) ? original.slides : original.slides.slice(0, 1);
  const base: VisualSpec = {
    ...original,
    size: target.size,
    slides: slides.map((s) => ({ ...s })),
    shown: undefined,
  };
  const spec: SpecWithSource = {
    ...base,
    slides: base.slides.map((s, i) => {
      const wasAuto = !s.alt || s.alt === altText(original, i, measure);
      return wasAuto ? { ...s, alt: altText(base, i, measure) } : s;
    }),
    source: { id: sourceId, key: contentKey(original) },
  };
  return { spec, overflow: overflowOf(spec, measure) };
}

/** Slides whose text doesn't fit, with a character budget for the headline (what fits at the smallest size). */
export function overflowOf(spec: VisualSpec, measure: Measure): Overflow[] {
  const out: Overflow[] = [];
  spec.slides.forEach((s, i) => {
    if (layoutVisual(toVisual(spec, i), measure).fits) return;
    out.push({ slide: i, text: s.headline, max: fittingChars(spec, i, measure) });
  });
  return out;
}

/** About how many characters of the headline fit: the longest word-boundary cut that lays out cleanly. */
function fittingChars(spec: VisualSpec, i: number, measure: Measure): number {
  const words = spec.slides[i].headline.split(/\s+/).filter(Boolean);
  for (let n = words.length - 1; n > 0; n--) {
    const cut = words.slice(0, n).join(" ");
    const trial: VisualSpec = {
      ...spec,
      slides: spec.slides.map((s, j) => (j === i ? { ...s, headline: cut } : s)),
    };
    if (layoutVisual(toVisual(trial, i), measure).fits)
      return Math.max(8, Math.floor(cut.length * 0.95));
  }
  return 8;
}

/** Blip's shorter lines into the spec (null keeps a line). Returns which slides changed. */
export function applyShortened(
  spec: SpecWithSource,
  overflow: readonly Overflow[],
  lines: readonly (string | null)[],
  measure: Measure,
): { spec: SpecWithSource; shortened: number[] } {
  const shortened: number[] = [];
  let next = spec;
  overflow.forEach((o, k) => {
    const line = lines[k];
    if (!line) return;
    const trial: SpecWithSource = {
      ...next,
      slides: next.slides.map((s, j) => (j === o.slide ? { ...s, headline: line } : s)),
    };
    // Only if it now fits (or at least is shorter than what was there, which can only help).
    if (layoutVisual(toVisual(trial, o.slide), measure).fits || line.length < o.text.length) {
      const auto = next.slides[o.slide].alt === altText(next, o.slide, measure);
      next = auto
        ? {
            ...trial,
            slides: trial.slides.map((s, j) =>
              j === o.slide ? { ...s, alt: altText(trial, j, measure) } : s,
            ),
          }
        : trial;
      shortened.push(o.slide);
    }
  });
  return { spec: next, shortened };
}

/** "Make 2 versions" · "Make 1 version". */
export const makeLabel = (n: number) => `Make ${n} ${n === 1 ? "version" : "versions"}`;

const NAME: Record<TargetId, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  story: "Stories",
  facebook: "Facebook",
  x: "X",
};

/** "Make versions for TikTok, LinkedIn and Stories" (19l, under the canvas). */
export function makeVersionsText(
  original: Parameters<typeof targetOf>[0],
  versions: readonly Parameters<typeof targetOf>[0][],
): string {
  const self = targetOf(original);
  const made = versions.map((v) => targetOf(v));
  const next = defaultTicks(
    self,
    made.filter((t): t is TargetId => !!t),
  );
  const rest = TARGET_IDS.filter((t) => t !== self && !made.includes(t) && !next.includes(t));
  const names = [...next, ...rest].slice(0, 3).map((t) => NAME[t]);
  if (!names.length) return "Make versions for other platforms";
  return `Make versions for ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`}`;
}
