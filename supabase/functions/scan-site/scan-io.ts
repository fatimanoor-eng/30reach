// Shared I/O for scan-site's brand modes (B2 first scan, B3 Scan again): limits, the client's Instagram
// handle, the credits check, brand row writes, and resolving a site's font to one Studio can use.

import {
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

export const LOGO_MAX = 200 * 1024; // = client-logos bucket limit
export const LOGO_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};
export const MAX_LOGOS = 3;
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
