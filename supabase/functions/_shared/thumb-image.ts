// Community thumbnails (19 fix, 9 Dec): Instagram's hashtag pages only give the full-size photo (1080 px,
// often over the post-thumbs limit of 300 KB), and some sources send PNG. Shrink to a small JPEG.
// ImageScript's DENO build (see logo-image.ts). NEVER import this file statically: go through
// loadThumbTools() in thumb-safe.ts, so a failure here only costs a thumbnail, never a Find posts.
import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { THUMB_WIDTH } from "./thumb-logic.ts";

/** Decoded image → at most THUMB_WIDTH wide, JPEG. Null when it can't be read (WebP / HEIC / video). */
export async function shrinkToJpeg(bytes: Uint8Array, quality = 80): Promise<Uint8Array | null> {
  const img = await decode(bytes);
  if (!(img instanceof Image)) return null; // a GIF decodes to frames: skip
  if (img.width > THUMB_WIDTH) img.resize(THUMB_WIDTH, Image.RESIZE_AUTO);
  return await img.encodeJPEG(quality);
}
