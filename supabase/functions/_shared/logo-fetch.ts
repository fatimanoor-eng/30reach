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
  rankMarks,
  squareSvg,
  svgSafe,
} from "./logo-pick.ts";
import { squarePngSafely } from "./logo-safe.ts";
import type { SupabaseClient } from "./server.ts";

/** = the client-logos bucket limit. */
export const LOGO_FILE_MAX = 200 * 1024;
/** Never download more than this for one candidate. */
const DOWNLOAD_MAX = 2_000_000;
const MARK_PX = 256;
// Some sites refuse requests without a browser-like user agent (the icon files are public either way).
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function download(url: string, max: number): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "image/*,*/*;q=0.5" },
      signal: AbortSignal.timeout(10_000),
    });
    const size = Number(res.headers.get("content-length") ?? 0);
    if (!res.ok || size > max) {
      await res.body?.cancel();
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.byteLength <= max ? bytes : null;
  } catch {
    return null;
  }
}

/** The homepage's HTML with a plain fetch ("Fetch logo again": free). Null when it won't load. */
export async function homepageHtml(url: string): Promise<{ html: string; url: string } | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.includes("html")) {
      await res.body?.cancel();
      return null;
    }
    const html = (await res.text()).slice(0, 400_000);
    return { html, url: res.url || url };
  } catch {
    return null;
  }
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
  const png = await squarePngSafely(f.bytes, MARK_PX);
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

/** A brand logo as delivered (ICO → its PNG), or null when it's too big to keep. */
export function brandLogoFile(f: Found): { bytes: Uint8Array; type: string; ext: string } | null {
  if (f.bytes.byteLength > LOGO_FILE_MAX) return null;
  const ext = f.type === "jpeg" ? "jpg" : f.type;
  return f.type === "ico" ? null : { bytes: f.bytes, type: CONTENT_TYPE[f.type], ext };
}
