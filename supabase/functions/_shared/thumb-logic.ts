// Community thumbnails: what to keep as it came and what to shrink first. Pure, tested in thumb-logic.test.ts.

/** = the post-thumbs bucket's file size limit. */
export const THUMB_MAX_BYTES = 300 * 1024;
/** The feed shows 88 × 110 px (21a): 480 px wide is sharp on any screen and ~30–60 KB as JPEG. */
export const THUMB_WIDTH = 480;
/** Never download more than this for one thumbnail. */
export const THUMB_DOWNLOAD_MAX = 5 * 1024 * 1024;

const STORED_AS_IS = /^image\/(jpeg|webp)\b/i;
const SHRINKABLE = /^image\/(jpeg|png)\b/i;

/** "store" as it came · "shrink" to a small JPEG first · "skip" (not an image we can store or read). */
export function thumbPlan(contentType: string, bytes: number): "store" | "shrink" | "skip" {
  if (bytes <= 0 || bytes > THUMB_DOWNLOAD_MAX) return "skip";
  if (STORED_AS_IS.test(contentType) && bytes <= THUMB_MAX_BYTES) return "store";
  return SHRINKABLE.test(contentType) ? "shrink" : "skip";
}
