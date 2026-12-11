import type { PreviewMedia } from "../identity";

/** Shape for a single photo or video in a text-first card: its own ratio, kept between 4:5 and 1.91:1. */
export function singleAspect(m: PreviewMedia | undefined) {
  const r = m?.width && m.height ? m.width / m.height : 1;
  return { aspectRatio: String(Math.min(1.91, Math.max(0.8, r))) };
}
