// Self-audit, "us vs them" (2 Dec 2026, Figma 06e–06f / M06e): the client's own accounts sit among the
// competitors as "You". Pure helpers, tested in self-audit.test.ts.
import { displayName } from "../../lib/names";
import { PLATFORMS } from "../../lib/platforms";
import type { Competitor } from "../../lib/useCompetitors";
import type { BrandRef, LeaderRow, LeaderSort, OverviewPost } from "./metrics";

/** Brand rows → what pills, boards and charts use (short names shown; the full name in tooltips). */
export const brandRefs = (rows: readonly Competitor[]): BrandRef[] =>
  rows.map(({ id, name, short_name, initials, logo_path, is_self }) => ({
    id,
    name: displayName({ name, short_name }),
    fullName: name,
    initials,
    logo_path,
    ...(is_self ? { isSelf: true } : {}),
  }));

/** The client's own row, if it has one. */
export const selfOf = (brands: readonly BrandRef[]) => brands.find((b) => b.isSelf) ?? null;

/**
 * "What's working for competitors" (KPIs, formats, hashtags, best times, What's new tags) leaves the
 * client's own posts out; picked brands (the client included) are always their own posts.
 */
export function rivalPosts<T extends Pick<OverviewPost, "competitor_id">>(
  posts: readonly T[],
  brands: readonly BrandRef[],
  selected: readonly string[] = [],
): T[] {
  if (selected.length) return [...posts];
  const me = selfOf(brands);
  return me ? posts.filter((p) => p.competitor_id !== me.id) : [...posts];
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st… */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

/** What the board is sorted on, in the summary line (desktop / phone, as in 06e / M06e). */
export function sortName(sortBy: LeaderSort, allPlatforms: boolean, short = false): string {
  if (sortBy === "rate") return short ? "eng. rate" : "typical engagement rate";
  if (allPlatforms) return short ? "engagement" : "engagement vs. average";
  return short ? "typical eng." : "typical engagement";
}

/**
 * The line under the leaderboard title: "You’re 3rd of 5 on typical engagement rate" (06e) /
 * "3rd of 5 on eng. rate" (M06e). Null when "You" isn't on the board. No readable posts in range →
 * said plainly instead of a rank.
 */
export function youSummary(
  rows: readonly LeaderRow[],
  sortBy: LeaderSort,
  allPlatforms: boolean,
): { long: string; short: string } | null {
  const me = rows.find((r) => r.brand.isSelf);
  if (!me) return null;
  if (!me.counted) return { long: "No posts from you in this range", short: "No posts in range" };
  const place = `${ordinal(me.rank)} of ${rows.length}`;
  return {
    long: `You’re ${place} on ${sortName(sortBy, allPlatforms)}`,
    short: `${place} on ${sortName(sortBy, allPlatforms, true)}`,
  };
}

/** Phones show the first rows; "You" always shows too, in its real place (06e / M06e). */
export function phoneRows(rows: readonly LeaderRow[], max: number, showAll: boolean): LeaderRow[] {
  if (showAll || rows.length <= max) return [...rows];
  return rows.filter((r, i) => i < max || r.brand.isSelf);
}

/** The client has at least one account it can be pulled with (Client settings, a tracked platform). */
export function hasOwnAccounts(
  rows: readonly {
    platform: string;
    state: string;
    account_handle: string | null;
    account_url: string | null;
  }[],
): boolean {
  return rows.some(
    (r) =>
      r.state === "on" &&
      (PLATFORMS as readonly string[]).includes(r.platform) &&
      !!(r.account_handle?.trim() || r.account_url?.trim()),
  );
}
