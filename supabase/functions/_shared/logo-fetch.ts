// Logo fix (2 Dec 2026): downloading the logo candidates (logo-pick.ts), measuring them and storing the
// winners. Plain fetches only: no Firecrawl credits. Every failure means "no logo", never an error.
//   mark   the avatar (clients.logo_path, competitors' logo_path): SVG kept as SVG (padded to a square),
//          bitmaps → a 256 px square PNG (ImageScript, loaded lazily through logo-safe.ts).
//   brand  logos for the Brand page and Studio (brand_assets): kept as delivered (an ICO's PNG taken out),
//          ≤ 200 KB, SVGs only when safe (no scripts, nothing loaded from elsewhere).
import {
  type Candidate,
  CONTENT_TYPE,
  dataUrlBytes,
  type Found,
  icoLargestPng,
  measure,
  pickWordmark,
  rankMarks,
  squareBg,
  squareColor,
  squareSvg,
  svgInkColors,
  svgOnSquare,
  svgSafe,
} from "./logo-pick.ts";
import { squarePngSafely, wordmarkPngSafely } from "./logo-safe.ts";
import type { SupabaseClient } from "./server.ts";

/** = the client-logos bucket limit. */
export const LOGO_FILE_MAX = 200 * 1024;
/** Never download more than this for one candidate. */
const DOWNLOAD_MAX = 2_000_000;
const MARK_PX = 256;
// Some sites refuse requests without a browser-like user agent (the icon files are public either way).
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

/**
 * `p`, or `fallback` once `ms` have passed, whatever `p` is still doing (live fix, 2 Dec: "Fetch logo again"
 * spun until it failed). A timer of our own, not only the fetch's abort signal, so a site that trickles its
 * page out slowly can never hold the function past its time.
 */
export function deadline<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([p.catch(() => fallback), late]).finally(() => clearTimeout(timer));
}

/** The body, read until `max` bytes; `cut` keeps the first `max` (a page) instead of giving up (a file). */
async function readCapped(res: Response, max: number, cut: boolean): Promise<Uint8Array | null> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total >= max) {
      await reader.cancel().catch(() => {});
      if (!cut) return null;
      break;
    }
  }
  const out = new Uint8Array(Math.min(total, max));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.min(c.byteLength, out.byteLength - at));
    out.set(part, at);
    at += part.byteLength;
    if (at >= out.byteLength) break;
  }
  return out;
}

async function download(url: string, max: number): Promise<Uint8Array | null> {
  const ctrl = new AbortController();
  const work = (async () => {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "image/*,*/*;q=0.5" },
      signal: ctrl.signal,
    });
    const size = Number(res.headers.get("content-length") ?? 0);
    if (!res.ok || size > max) {
      await res.body?.cancel();
      return null;
    }
    return await readCapped(res, max + 1, false);
  })();
  const bytes = await deadline(work, 8_000, null);
  ctrl.abort();
  return bytes && bytes.byteLength <= max ? bytes : null;
}

/** Most of a homepage we read: icon and logo tags sit near the top. */
const PAGE_MAX = 400_000;

/** The homepage's HTML with a plain fetch ("Fetch logo again": free). Null when it won't load in 10 s. */
export async function homepageHtml(url: string): Promise<{ html: string; url: string } | null> {
  const ctrl = new AbortController();
  const work = (async () => {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      redirect: "follow",
      signal: ctrl.signal,
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.includes("html")) {
      await res.body?.cancel();
      return null;
    }
    // Only the first 400 KB is read (one real homepage was ~600 KB); the rest is never downloaded.
    const bytes = await readCapped(res, PAGE_MAX, true);
    return bytes ? { html: new TextDecoder().decode(bytes), url: res.url || url } : null;
  })();
  const page = await deadline(work, 10_000, null);
  ctrl.abort();
  return page;
}

/**
 * Find competitors fix (8 Dec): does this site answer, and what does its home page say? Free (a plain fetch).
 * Unlike `homepageHtml`, an error page or a bot check ("Just a moment…", status 403) still comes back with
 * its status: the site is there even when a robot can't read it. Null when nothing answers in 6 s (no such
 * domain, a timeout). `url` is where the redirects ended (fornorthwind.com → www.northwind.com).
 */
export async function homepageProbe(
  url: string,
): Promise<{ status: number; html: string; url: string } | null> {
  const ctrl = new AbortController();
  const work = (async () => {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      redirect: "follow",
      signal: ctrl.signal,
    });
    const type = res.headers.get("content-type") ?? "";
    const bytes = type.includes("html") ? await readCapped(res, 200_000, true) : null;
    if (!bytes) await res.body?.cancel().catch(() => {});
    return {
      status: res.status,
      html: bytes ? new TextDecoder().decode(bytes) : "",
      url: res.url || url,
    };
  })();
  const page = await deadline(work, 6_000, null);
  ctrl.abort();
  return page;
}

/**
 * A profile picture (Instagram / TikTok) → a 256 px square PNG, or null. Brand scan photos step: the picture
 * came free with the Instagram page; it's kept as a fallback mark for "Fetch logo again" (logo fix 2).
 */
export async function profilePicturePng(url: string): Promise<Uint8Array | null> {
  const bytes = await download(url, DOWNLOAD_MAX);
  return bytes ? await deadline(squarePngSafely(bytes, MARK_PX), 10_000, null) : null;
}

/** Download (in parallel, ≤ `max`) and measure each candidate; keeps the ones that are usable images. */
export async function measureCandidates(list: readonly Candidate[], max = 10): Promise<Found[]> {
  const out = await Promise.all(
    list.slice(0, max).map(async (c): Promise<Found | null> => {
      let bytes = c.url.startsWith("data:")
        ? dataUrlBytes(c.url)
        : await download(c.url, DOWNLOAD_MAX);
      if (!bytes) return null;
      const m = measure(bytes);
      if (!m) return null;
      if (m.type === "ico") {
        bytes = icoLargestPng(bytes);
        if (!bytes) return null;
        return { ...c, bytes, type: "png", width: m.width, height: m.height };
      }
      if (
        m.type === "svg" &&
        (bytes.byteLength > LOGO_FILE_MAX || !svgSafe(new TextDecoder().decode(bytes)))
      )
        return null;
      return { ...c, bytes, ...m };
    }),
  );
  return out.filter((f): f is Found => !!f);
}

/** A mark ready to store: { bytes, type, ext }, or null when this candidate can't be one. */
async function markFile(
  f: Found,
): Promise<{ bytes: Uint8Array; type: string; ext: string } | null> {
  if (f.type === "svg") {
    const bytes = new TextEncoder().encode(squareSvg(new TextDecoder().decode(f.bytes)));
    return bytes.byteLength <= LOGO_FILE_MAX ? { bytes, type: CONTENT_TYPE.svg, ext: "svg" } : null;
  }
  if (f.type === "webp") {
    // ImageScript can't read WebP: kept as is when it's already square and small.
    const square = Math.abs(f.width - f.height) <= Math.min(f.width, f.height) * 0.05;
    return square && f.bytes.byteLength <= LOGO_FILE_MAX
      ? { bytes: f.bytes, type: CONTENT_TYPE.webp, ext: "webp" }
      : null;
  }
  const png = await deadline(squarePngSafely(f.bytes, MARK_PX), 10_000, null);
  if (png) return { bytes: png, type: CONTENT_TYPE.png, ext: "png" };
  // The image code didn't load: a small square PNG / JPEG is still fine as is.
  return f.bytes.byteLength <= LOGO_FILE_MAX && (f.type === "png" || f.type === "jpeg")
    ? { bytes: f.bytes, type: CONTENT_TYPE[f.type], ext: f.type === "jpeg" ? "jpg" : "png" }
    : null;
}

/** The best mark, stored at `{base}.{ext}` in client-logos. Returns the path, or null. */
export async function saveMark(
  admin: SupabaseClient,
  found: readonly Found[],
  base: string,
): Promise<string | null> {
  for (const f of rankMarks(found).slice(0, 4)) {
    const file = await markFile(f);
    if (!file) continue;
    const path = `${base}.${file.ext}`;
    const { error } = await admin.storage
      .from("client-logos")
      .upload(path, file.bytes, { contentType: file.type, upsert: true });
    if (!error) return path;
  }
  return null;
}

/**
 * 4 Dec: no big square icon and no Instagram picture → the site's wordmark centred on a padded square in the
 * brand's background colour, stored at `{base}.{ext}` in client-logos. Returns the path, or null.
 */
export async function saveWordmark(
  admin: SupabaseClient,
  found: readonly Found[],
  base: string,
  bg: string,
  /** The brand's text colour: the square when the wordmark barely shows on `bg` (white on white). */
  alt: string | null = null,
): Promise<string | null> {
  const f = pickWordmark(found);
  if (!f) return null;
  let file: { bytes: Uint8Array; type: string; ext: string } | null = null;
  if (f.type === "svg") {
    const text = new TextDecoder().decode(f.bytes);
    const bytes = new TextEncoder().encode(
      svgOnSquare(text, squareColor(svgInkColors(text), bg, alt)),
    );
    if (bytes.byteLength <= LOGO_FILE_MAX) file = { bytes, type: CONTENT_TYPE.svg, ext: "svg" };
  } else {
    const png = await deadline(
      wordmarkPngSafely(f.bytes, squareBg(bg), MARK_PX, alt),
      10_000,
      null,
    );
    if (png) file = { bytes: png, type: CONTENT_TYPE.png, ext: "png" };
  }
  if (!file) return null;
  const path = `${base}.${file.ext}`;
  const { error } = await admin.storage
    .from("client-logos")
    .upload(path, file.bytes, { contentType: file.type, upsert: true });
  return error ? null : path;
}

/** A brand logo as delivered (ICO → its PNG), or null when it's too big to keep. */
export function brandLogoFile(f: Found): { bytes: Uint8Array; type: string; ext: string } | null {
  if (f.bytes.byteLength > LOGO_FILE_MAX) return null;
  const ext = f.type === "jpeg" ? "jpg" : f.type;
  return f.type === "ico" ? null : { bytes: f.bytes, type: CONTENT_TYPE[f.type], ext };
}
