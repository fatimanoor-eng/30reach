// Shared I/O for scan-site's brand modes (B2 first scan, B3 Scan again): limits, the client's Instagram
// handle, the credits check, brand row writes, and resolving a site's font to one Studio can use.

import { photoSafely, screenshotSafely } from "../_shared/logo-safe.ts";
import {
  imageSize,
  PHOTO_MAX_BYTES,
  PHOTO_TYPES,
  sha256Hex,
  sitePhotoOk,
  cleanFamily,
  googleCssUrl,
  safeFamily,
  type ScanFont,
  standInFor,
  systemStandIn,
  weightsToTry,
} from "../_shared/brand-scan-logic.ts";
import {
  fetchCreditUsage,
  json,
  saveCreditsCache,
  type SupabaseClient,
} from "../_shared/server.ts";

export const MAX_LOGOS = 3;

/**
 * Logo fix 2 (2 Dec): the client's Instagram / TikTok profile picture, which came free with the page the
 * photos step already read, kept as client-logos/{client}/profile-{platform}.png (256 px square). "Fetch
 * logo again" uses it when the website blocks a plain fetch. Never throws; overwritten on the next scan.
 */
export async function saveProfilePicture(
  admin: SupabaseClient,
  clientId: string,
  platform: "instagram" | "tiktok",
  url: string | null | undefined,
): Promise<boolean> {
  if (!url) return false;
  try {
    const { profilePicturePng } = await import("../_shared/logo-fetch.ts");
    const png = await profilePicturePng(url);
    if (!png) return false;
    const { error } = await admin.storage
      .from("client-logos")
      .upload(`${clientId}/profile-${platform}.png`, png, {
        contentType: "image/png",
        upsert: true,
      });
    return !error;
  } catch {
    return false;
  }
}
export const MAX_PHOTOS = 24; // = brand_assets_limit

export async function instagramHandle(
  admin: SupabaseClient,
  clientId: string,
): Promise<string | null> {
  const { data } = await admin
    .from("client_platforms")
    .select("account_handle, state")
    .eq("client_id", clientId)
    .eq("platform", "instagram")
    .maybeSingle();
  return data?.state === "on" && data.account_handle ? String(data.account_handle) : null;
}

/** Credits check before spending; a Response when we can't go on. */
export async function creditsGate(admin: SupabaseClient, floor: number): Promise<Response | null> {
  const credits = await fetchCreditUsage();
  if (!credits) return json({ error: "credits_unavailable" }, 502);
  await saveCreditsCache(admin, credits);
  if (credits.remaining < floor)
    return json({ error: "low_credits", remaining: credits.remaining }, 409);
  return null;
}

export async function saveNotes(
  admin: SupabaseClient,
  clientId: string,
  patch: Record<string, unknown>,
) {
  const { error } = await admin
    .from("brands")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("client_id", clientId);
  if (error) throw new Error(`brands update failed (${error.code})`);
}

/** Is this family on Google Fonts at this weight? (The CSS API answers 400 for an unknown family.) */
export async function onGoogleFonts(family: string, weight: number): Promise<boolean> {
  try {
    const res = await fetch(googleCssUrl(family, weight), { signal: AbortSignal.timeout(5_000) });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * The site's font → what Studio uses. A Google font is used as is; a system font (Arial, Georgia) gets a
 * near-identical free stand-in; anything else (a paid font like Gilroy) gets a stand-in and keeps its
 * name in `original`, so 18g asks the team to pick the closest match. Nothing found → Inter.
 */
export async function resolveFont(raw: string | null, role: "heading" | "body"): Promise<ScanFont> {
  const fallbackWeight = role === "heading" ? 500 : 400;
  const family = cleanFamily(raw);
  if (!family) return { family: "Inter", weight: fallbackWeight };
  const standIn = systemStandIn(family);
  if (standIn) return { family: standIn, weight: fallbackWeight };
  if (safeFamily(family)) {
    for (const weight of weightsToTry(role))
      if (await onGoogleFonts(family, weight)) return { family, weight };
  }
  return standInFor(family, role);
}

// ───────────────────────────────────────────── website photos (B5)

export type SitePhoto = { bytes: Uint8Array; type: string; hash: string };

/** Biggest picture we download to check (a 1000 px PNG is often 0.5–1 MB before re-encoding). */
const PHOTO_DOWNLOAD_MAX = 4_000_000;

/**
 * Downloads the site's candidate pictures (4 at a time) and keeps real photos (2 Dec fix): each is decoded,
 * checked for pixel variety (no blank or flat backgrounds, gradients, icons or illustrations) and saved as
 * a JPEG ≤ 1600 px, ~200 KB (rule 8). JPEG / PNG are asked for (the image code can't read WebP). If the
 * image code can't load, the old header check is used instead (WebP / JPEG ≤ 300 KB, big enough), so a
 * scan never loses every photo. Stops at `max`. No credits: plain downloads from their site.
 */
export async function fetchSitePhotos(urls: readonly string[], max: number): Promise<SitePhoto[]> {
  const out: SitePhoto[] = [];
  for (let i = 0; i < urls.length && out.length < max; i += 4) {
    const batch = await Promise.all(
      urls.slice(i, i + 4).map(async (url) => {
        try {
          const res = await fetch(url, {
            headers: { Accept: "image/jpeg,image/png;q=0.9,image/*;q=0.5" },
            signal: AbortSignal.timeout(15_000),
          });
          const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
          if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) {
            await res.body?.cancel();
            return null;
          }
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (bytes.byteLength > PHOTO_DOWNLOAD_MAX) return null;
          return await keepPhoto(bytes, type);
        } catch {
          return null;
        }
      }),
    );
    for (const p of batch)
      if (p && out.length < max && !out.some((x) => x.hash === p.hash)) out.push(p);
  }
  return out;
}

/**
 * One downloaded picture → what to store, or null when it isn't a real photo. Used for website and
 * Instagram photos alike.
 */
export async function keepPhoto(bytes: Uint8Array, type: string): Promise<SitePhoto | null> {
  const checked = await photoSafely(bytes);
  if (checked && checked !== "unavailable")
    return { bytes: checked.bytes, type: "image/jpeg", hash: await sha256Hex(checked.bytes) };
  if (checked === null) return null;
  // The image code didn't load: the header check only (as before 2 Dec).
  if (!PHOTO_TYPES.test(type) || bytes.byteLength > PHOTO_MAX_BYTES) return null;
  if (!sitePhotoOk(imageSize(bytes))) return null;
  return { bytes, type, hash: await sha256Hex(bytes) };
}

// ───────────────────────────────────────────── homepage screenshot (B5 fix, 2 Dec)

/**
 * "Their website": Firecrawl's screenshot of the homepage (a link it keeps 24 hours) → a JPEG in
 * brand-assets/{client}/site-…, replacing the previous one (it's a style reference, not part of the brand,
 * so a new scan simply updates it, dated). Never throws; false = no screenshot this time.
 */
export async function saveScreenshot(
  admin: SupabaseClient,
  clientId: string,
  url: string | null,
): Promise<boolean> {
  if (!url) return false;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) {
      await res.body?.cancel();
      return false;
    }
    const raw = new Uint8Array(await res.arrayBuffer());
    if (raw.byteLength > 12_000_000) return false;
    const shot = await screenshotSafely(raw);
    if (!shot) return false;
    const path = `${clientId}/site-${crypto.randomUUID()}.jpg`;
    const { error } = await admin.storage
      .from("brand-assets")
      .upload(path, shot.bytes, { contentType: "image/jpeg", upsert: false });
    if (error) return false;
    const { data: old } = await admin
      .from("brand_assets")
      .select("id, path")
      .eq("client_id", clientId)
      .eq("kind", "screenshot");
    if (old?.length) {
      await admin
        .from("brand_assets")
        .delete()
        .in(
          "id",
          old.map((o) => o.id),
        );
      await admin.storage.from("brand-assets").remove(old.map((o) => o.path as string));
    }
    const { error: rowError } = await admin.from("brand_assets").insert({
      client_id: clientId,
      kind: "screenshot",
      source: "website",
      bucket: "brand-assets",
      path,
      width: shot.width,
      height: shot.height,
      bytes: shot.bytes.byteLength,
      hash: await sha256Hex(shot.bytes),
    });
    if (rowError) {
      await admin.storage.from("brand-assets").remove([path]);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
