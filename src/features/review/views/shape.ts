import type { PreviewMedia } from "../identity";

/** Shape for a single photo or video in a text-first card: its own ratio, kept between 4:5 and 1.91:1. */
export function singleAspect(m: PreviewMedia | undefined) {
  const r = m?.width && m.height ? m.width / m.height : 1;
  return { aspectRatio: String(Math.min(1.91, Math.max(0.8, r))) };
}

/** What can be pinned, one per slide: the photos and videos, or a PDF once per page. */
export function slidesOf(media: PreviewMedia[]): PreviewMedia[] {
  const first = media[0];
  if (media.length === 1 && first.type === "pdf")
    return Array.from({ length: Math.max(1, first.pages ?? 1) }, () => first);
  return media;
}

/**
 * Round D (kit 8012:210): Facebook's photo collage. One photo alone; two side by side; three or more = one on top
 * and two under it, the last with "+N" for the ones not shown.
 */
export function fbCollage(count: number): { shown: number; more: number } {
  const shown = Math.min(Math.max(0, count), 3);
  return { shown, more: Math.max(0, count - 3) };
}
