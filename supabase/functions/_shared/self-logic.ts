// Self-audit, "us vs them" (2 Dec 2026, Figma 06e–06f): the client's own accounts (client_platforms, from
// Client settings) → the competitor columns its self row is pulled with. Pure; tested in self-logic.test.ts.
import {
  facebookPageUrl,
  linkedInSlug,
  linkedInUrl,
  type Platform,
  PLATFORMS,
  TARGET_COLUMN,
  xHandle,
} from "./pull-logic.ts";
import { youtubeTarget } from "./youtube-logic.ts";

/** Same rules as the browser and check-handle: lowercase, no "@". */
const HANDLE: Record<"instagram" | "tiktok", RegExp> = {
  instagram: /^[a-z0-9._]{1,30}$/,
  tiktok: /^[a-z0-9._]{2,24}$/,
};
const HOST: Record<"instagram" | "tiktok", string> = {
  instagram: "instagram\\.com",
  tiktok: "tiktok\\.com",
};

/**
 * One saved account (a handle, "@handle" or a profile / page link) → what the competitor column stores:
 * Instagram / TikTok / X handles, the canonical LinkedIn / Facebook page URL, a YouTube @handle or channel
 * id. Null when it can't be read (that platform just isn't pulled for "You").
 */
export function selfTarget(platform: Platform, input: string | null | undefined): string | null {
  const v = (input ?? "").trim();
  if (!v) return null;
  if (platform === "linkedin") {
    const slug = linkedInSlug(v);
    return slug ? linkedInUrl(slug) : null;
  }
  if (platform === "facebook") return facebookPageUrl(v);
  if (platform === "x") return xHandle(v);
  if (platform === "youtube") return youtubeTarget(v);
  const link = v.match(
    new RegExp(`^(?:https?://)?(?:www\\.|m\\.)?${HOST[platform]}/@?([^/?#]+)`, "i"),
  );
  if (!link && /[/:]/.test(v)) return null; // some other link
  const h = (link ? link[1] : v).replace(/^@/, "").toLowerCase();
  return HANDLE[platform].test(h) ? h : null;
}

export type ClientPlatformRow = {
  platform: string;
  state: string;
  account_handle: string | null;
  account_url: string | null;
};

/**
 * The self row's columns: every pullable platform the client tracks (on) with an account it can read;
 * the rest null, so an account removed in Client settings stops being pulled.
 */
export function selfColumns(
  rows: readonly ClientPlatformRow[],
): Record<(typeof TARGET_COLUMN)[Platform], string | null> {
  const out = Object.fromEntries(PLATFORMS.map((p) => [TARGET_COLUMN[p], null])) as Record<
    (typeof TARGET_COLUMN)[Platform],
    string | null
  >;
  for (const r of rows) {
    if (r.state !== "on" || !PLATFORMS.includes(r.platform as Platform)) continue;
    const p = r.platform as Platform;
    out[TARGET_COLUMN[p]] = selfTarget(p, r.account_handle) ?? selfTarget(p, r.account_url);
  }
  return out;
}

/** Platforms with an account in `selfColumns` (what "You" is pulled on). */
export const selfPlatforms = (cols: Record<string, string | null>): Platform[] =>
  PLATFORMS.filter((p) => !!cols[TARGET_COLUMN[p]]);

/**
 * The Refresh picker's "incl. ~6 for your accounts" (06e): what the self row adds to each platform's
 * expected cost = the estimate with it minus the estimate without it (X shares one search, so ~0).
 */
export function selfCredits(
  withSelf: Record<Platform, { expected: number }>,
  withoutSelf: Record<Platform, { expected: number }>,
): Partial<Record<Platform, number>> {
  const out: Partial<Record<Platform, number>> = {};
  for (const p of PLATFORMS) {
    const d = (withSelf[p]?.expected ?? 0) - (withoutSelf[p]?.expected ?? 0);
    if (d > 0) out[p] = d;
  }
  return out;
}
