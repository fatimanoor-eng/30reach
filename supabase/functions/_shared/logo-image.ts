// Competitor logos (Discovery 2.0): download → square → 128 × 128 PNG → the private client-logos bucket.
// ImageScript (MIT) — its DENO build: pure JS + WebAssembly codecs loaded from the module's own URL. NOT the
// npm build: that one loads a native Node binary per CPU and crashed scan-site at start-up in the edge
// runtime (26 Nov: "unsupported arch/platform"). Decodes PNG / JPEG / GIF / TIFF; SVG, WebP and ICO are
// skipped (the next candidate is tried). Rule 8: stored small (a few KB) whatever the source size.
//
// NEVER import this file statically: go through logo-safe.ts, which loads it lazily inside try/catch, so a
// failure here can only cost a logo (initials instead), never a scan or a pull.
import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { fitsSquare, LOGO_PX, type LogoCandidate, MAX_LOGO_BYTES } from "./logo-logic.ts";
import { measure, squareColor } from "./logo-pick.ts";
import { looksLikePhoto, pixelVariety, sitePhotoOk } from "./brand-scan-logic.ts";
import type { SupabaseClient } from "./server.ts";

/** One image, if it answers with an image type and isn't huge. */
async function download(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const type = (res.headers.get("content-type") ?? "").toLowerCase();
    const size = Number(res.headers.get("content-length") ?? 0);
    if (!res.ok || !type.startsWith("image/") || size > MAX_LOGO_BYTES) {
      await res.body?.cancel();
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.byteLength <= MAX_LOGO_BYTES ? bytes : null;
  } catch {
    return null;
  }
}

/** Image bytes → a 128 × 128 PNG (centred on a transparent square), or null if it doesn't fit. */
export async function squarePng(
  bytes: Uint8Array,
  kind: LogoCandidate["kind"],
  px: number = LOGO_PX,
): Promise<Uint8Array | null> {
  try {
    const decoded = await decode(bytes);
    const img = (Array.isArray(decoded) ? decoded[0] : decoded) as Image | undefined;
    if (!img || !fitsSquare(img.width, img.height, kind)) return null;
    const side = Math.max(img.width, img.height);
    const square = new Image(side, side); // transparent
    square.composite(img, Math.floor((side - img.width) / 2), Math.floor((side - img.height) / 2));
    square.resize(px, px);
    return await square.encode(3);
  } catch {
    return null; // SVG / WebP / ICO / broken file
  }
}

/**
 * 4 Dec: a wordmark (wider than square) centred on a `px` square of the brand's background colour, with room
 * around it (≤ 76% wide, ≤ 50% tall). Null when it can't be read (SVG / WebP / ICO are handled elsewhere).
 */
export async function wordmarkPng(
  bytes: Uint8Array,
  bgHex: string,
  px = 256,
  altHex: string | null = null,
): Promise<Uint8Array | null> {
  try {
    const decoded = await decode(bytes);
    const img = (Array.isArray(decoded) ? decoded[0] : decoded) as Image | undefined;
    if (!img || !img.width || !img.height) return null;
    // Contrast (4 Dec): the wordmark's own colour (the average of its visible pixels) decides the square.
    const hex = squareColor([inkOf(img)], bgHex, altHex);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const square = new Image(px, px);
    square.fill(Image.rgbaToColor(r, g, b, 255));
    const ratio = Math.min((px * 0.76) / img.width, (px * 0.5) / img.height);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));
    img.resize(w, h);
    square.composite(img, Math.floor((px - w) / 2), Math.floor((px - h) / 2));
    return await square.encode(3);
  } catch {
    return null;
  }
}

/** The average colour of an image's visible pixels (every few pixels), as #RRGGBB. */
function inkOf(img: Image): string {
  const px = img.bitmap;
  let [r, g, b, n] = [0, 0, 0, 0];
  const step = Math.max(4, Math.floor(px.length / 4 / 20_000) * 4);
  for (let i = 0; i + 3 < px.length; i += step) {
    if (px[i + 3] < 128) continue;
    r += px[i];
    g += px[i + 1];
    b += px[i + 2];
    n++;
  }
  if (!n) return "#000000";
  const h = (v: number) =>
    Math.round(v / n)
      .toString(16)
      .padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

/** The first candidate that works, saved at `path` in client-logos. Null when none does. */
export async function saveLogo(
  admin: SupabaseClient,
  candidates: readonly LogoCandidate[],
  path: string,
): Promise<string | null> {
  for (const c of candidates.slice(0, 4)) {
    const bytes = await download(c.url);
    const png = bytes ? await squarePng(bytes, c.kind) : null;
    if (!png) continue;
    const { error } = await admin.storage
      .from("client-logos")
      .upload(path, png, { contentType: "image/png", upsert: true });
    return error ? null : path;
  }
  return null;
}

/** A signed URL for showing a just-saved logo (an hour). */
export async function signedLogoUrl(admin: SupabaseClient, path: string | null) {
  if (!path) return null;
  const { data } = await admin.storage.from("client-logos").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

// ───────────────────────────────────────────── brand photos (B5 fix, 2 Dec)

/** Long side of a stored brand photo, and the size it aims for (rule 8: ~1600 px, ~200 KB). */
const PHOTO_PX = 1600;
const PHOTO_TARGET = 200 * 1024;
const PHOTO_MAX = 300 * 1024; // = brand-assets bucket limit

/**
 * A downloaded picture → a JPEG to store, or null when it isn't a real photo: blank or flat, a smooth
 * gradient, or an icon / illustration (pixel variety, measured on a 48 × 48 copy). Transparent parts go on
 * white; the long side is capped at 1600 px and the quality stepped down until it's ~200 KB.
 */
export async function photoJpeg(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  try {
    const decoded = await decode(bytes);
    const img = (Array.isArray(decoded) ? decoded[0] : decoded) as Image | undefined;
    if (!img || !sitePhotoOk({ width: img.width, height: img.height })) return null;
    const small = img.clone().resize(48, 48);
    if (!looksLikePhoto(pixelVariety(small.bitmap, 48, 48))) return null;
    const flat = new Image(img.width, img.height).fill(0xffffffff);
    flat.composite(img, 0, 0);
    if (Math.max(flat.width, flat.height) > PHOTO_PX) {
      if (flat.width >= flat.height) flat.resize(PHOTO_PX, Image.RESIZE_AUTO);
      else flat.resize(Image.RESIZE_AUTO, PHOTO_PX);
    }
    for (const quality of [82, 72, 62]) {
      const jpeg = await flat.encodeJPEG(quality);
      if (jpeg.byteLength <= PHOTO_TARGET || (quality === 62 && jpeg.byteLength <= PHOTO_MAX))
        return { bytes: jpeg, width: flat.width, height: flat.height };
    }
    return null;
  } catch {
    return null; // WebP / SVG / broken file
  }
}

/** Width of the stored homepage screenshot, and the tallest it's kept (a very long page is cut there). */
export const SHOT_WIDTH = 800;
export const SHOT_MAX_HEIGHT = 6000;
const SHOT_MAX_PIXELS = 30_000_000;

/**
 * The homepage screenshot (full page since the logo fix, 2 Dec) → a JPEG 800 px wide, ≤ 6000 px tall and
 * ≤ 300 KB (the brand-assets limit; aims for 200 KB), or null. 800 px keeps the page's text readable; a
 * 1920 × 12149 page measured 211 KB at quality 60 (800 × 5062). Rule 8's 1600 px long side can't hold a
 * whole page and stay readable, so a screenshot is the one picture allowed to be taller.
 */
export async function screenshotJpeg(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  try {
    // Memory: a decoded page is 4 bytes a pixel (1920 × 12149 ≈ 93 MB). Longer than ~30 M pixels it isn't
    // decoded at all (no screenshot), so a very long page can never take the scan down.
    const size = measure(bytes);
    if (!size || size.width * size.height > SHOT_MAX_PIXELS) return null;
    const decoded = await decode(bytes);
    const img = (Array.isArray(decoded) ? decoded[0] : decoded) as Image | undefined;
    if (!img) return null;
    // Shrink first, then put on white (no second full-size copy).
    if (img.width > SHOT_WIDTH) img.resize(SHOT_WIDTH, Image.RESIZE_AUTO);
    if (img.height > SHOT_MAX_HEIGHT) img.crop(0, 0, img.width, SHOT_MAX_HEIGHT);
    const flat = new Image(img.width, img.height).fill(0xffffffff);
    flat.composite(img, 0, 0);
    for (const quality of [70, 60, 50, 40]) {
      const jpeg = await flat.encodeJPEG(quality);
      if (jpeg.byteLength <= PHOTO_TARGET || (quality === 40 && jpeg.byteLength <= PHOTO_MAX))
        return { bytes: jpeg, width: flat.width, height: flat.height };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Design with Blip (2 Dec): a FLUX scene → a stored JPEG (rule 8: long side ≤ 1600 px, ~200 KB; FLUX gives
 * 1024 × 1024, ~400 KB). No photo check: it's a picture someone asked for.
 */
export async function sceneJpeg(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  try {
    const decoded = await decode(bytes);
    const img = (Array.isArray(decoded) ? decoded[0] : decoded) as Image | undefined;
    if (!img) return null;
    if (Math.max(img.width, img.height) > PHOTO_PX) {
      if (img.width >= img.height) img.resize(PHOTO_PX, Image.RESIZE_AUTO);
      else img.resize(Image.RESIZE_AUTO, PHOTO_PX);
    }
    for (const quality of [80, 70, 60, 50]) {
      const jpeg = await img.encodeJPEG(quality);
      if (jpeg.byteLength <= PHOTO_TARGET || (quality === 50 && jpeg.byteLength <= PHOTO_MAX))
        return { bytes: jpeg, width: img.width, height: img.height };
    }
    return null;
  } catch {
    return null;
  }
}
