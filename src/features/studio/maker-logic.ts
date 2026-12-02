// Studio S2: editing a post in the maker (19b, M28). Pure: tested in visual-spec.test.ts. Alt text follows the
// slide (headline, style, photo) until someone edits it by hand; then it's theirs.
import type { Measure } from "./render/text-fit";
import type { LayoutId, StyleId } from "./render/spec";
import {
  altText,
  type AssetRef,
  FORMAT_LABEL,
  hasSlides,
  type SlideSpec,
  type VisualFormat,
  type VisualSpec,
} from "./visual-spec";

export const MAX_SLIDES = 10;

/** Re-writes each slide's alt text that still matches what code wrote for `before` (hand edits are kept). */
function followAlt(before: VisualSpec, after: VisualSpec, measure: Measure): VisualSpec {
  return {
    ...after,
    slides: after.slides.map((s, i) => {
      const prev = before.slides[i];
      const wasAuto = !prev || !s.alt || prev.alt === altText(before, i, measure);
      return wasAuto ? { ...s, alt: altText(after, i, measure) } : s;
    }),
  };
}

/** Pick an option (19b): its first slide and style; the carousel's other slides stay as edited. */
export function applyOption(spec: VisualSpec, option: VisualSpec, measure: Measure): VisualSpec {
  const next: VisualSpec = {
    ...spec,
    style: option.style,
    slides: [{ ...option.slides[0], alt: "" }, ...spec.slides.slice(1)],
  };
  return followAlt(spec, next, measure);
}

/** Is this option the one on screen (its first slide and style)? */
export function isPicked(spec: VisualSpec, option: VisualSpec): boolean {
  const a = spec.slides[0];
  const b = option.slides[0];
  return (
    spec.style === option.style &&
    a?.layout === b?.layout &&
    a?.headline === b?.headline &&
    (a?.small ?? "") === (b?.small ?? "")
  );
}

export function updateSlide(
  spec: VisualSpec,
  i: number,
  patch: Partial<SlideSpec>,
  measure: Measure,
): VisualSpec {
  const next = { ...spec, slides: spec.slides.map((s, n) => (n === i ? { ...s, ...patch } : s)) };
  // Alt text typed by hand: keep it exactly.
  if ("alt" in patch) return next;
  return followAlt(spec, next, measure);
}

/** A photo on a slide switches it to the photo layout; "None" on a photo slide makes it a statement again. */
export function setPhoto(
  spec: VisualSpec,
  i: number,
  photo: AssetRef | null,
  measure: Measure,
): VisualSpec {
  const layout: LayoutId | undefined = photo
    ? "photo"
    : spec.slides[i]?.layout === "photo"
      ? i === 0
        ? "cover"
        : "point"
      : undefined;
  return updateSlide(spec, i, { photo, ...(layout ? { layout } : {}) }, measure);
}

export function setStyle(spec: VisualSpec, style: StyleId, measure: Measure): VisualSpec {
  return followAlt(spec, { ...spec, style }, measure);
}

export function addSlide(spec: VisualSpec, measure: Measure): VisualSpec {
  if (spec.slides.length >= MAX_SLIDES) return spec;
  const next = {
    ...spec,
    slides: [...spec.slides, { layout: "point" as const, headline: "A new point", alt: "" }],
  };
  return followAlt(spec, next, measure);
}

export function removeSlide(spec: VisualSpec, i: number, measure: Measure): VisualSpec {
  if (spec.slides.length <= 1) return spec;
  return followAlt(spec, { ...spec, slides: spec.slides.filter((_, n) => n !== i) }, measure);
}

/** Move a slide one place earlier (-1) or later (+1). Slide numbers on the inner slides follow. */
export function moveSlide(spec: VisualSpec, i: number, dir: -1 | 1, measure: Measure): VisualSpec {
  const j = i + dir;
  if (j < 0 || j >= spec.slides.length) return spec;
  const slides = [...spec.slides];
  [slides[i], slides[j]] = [slides[j], slides[i]];
  return followAlt(spec, { ...spec, slides }, measure);
}

/** "Instagram carousel", "TikTok video cover". */
export function postKind(platform: string | null, format: VisualFormat): string {
  const p = platform
    ? ({
        instagram: "Instagram",
        tiktok: "TikTok",
        linkedin: "LinkedIn",
        facebook: "Facebook",
        x: "X",
        youtube: "YouTube",
      }[platform] ?? "")
    : "";
  const f = {
    post: "post",
    carousel: "carousel",
    story: "story",
    document: "document",
    cover: "video cover",
  }[format];
  return p ? `${p} ${f}` : f.charAt(0).toUpperCase() + f.slice(1);
}

/** "Carousel · 5 slides" (09, M28c). */
export function slidesLabel(format: VisualFormat, slides: number): string {
  const name = FORMAT_LABEL[format];
  return hasSlides(format) ? `${name} · ${slides} ${slides === 1 ? "slide" : "slides"}` : name;
}

/** "Sam changed the style to Dark"; Blip's first options read "Blip made 4 options". */
export function versionLine(v: {
  reason: string;
  note: string | null;
  actor: { full_name: string | null } | null;
}): string {
  const note = v.note || "edited the post";
  if (v.reason === "create") return note;
  const first = v.actor?.full_name?.trim().split(/\s+/)[0];
  // Design with Blip: the note is what was asked ("Fatima asked Blip: warmer").
  if (v.reason === "blip") return `${first ? `${first} asked Blip` : "Blip"}: ${note}`;
  return first ? `${first} ${note}` : note.charAt(0).toUpperCase() + note.slice(1);
}
