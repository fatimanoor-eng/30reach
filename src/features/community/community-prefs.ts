// What Community remembers in this browser (9 Dec): the feed's platform filter and the platforms ticked when
// adding a term (per person), the last Google Trends check and the rising hashtags already offered (per
// client). localStorage only: never blocks the page if storage is full or off.
import { COMMUNITY_PLATFORMS, type CommunityPlatform } from "./community-rules";
import type { TrendsCheck } from "./community-suggest";

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage full or off: it's only a preference */
  }
};
const isPlatform = (v: unknown): v is CommunityPlatform =>
  typeof v === "string" && (COMMUNITY_PLATFORMS as readonly string[]).includes(v);

export type PlatformFilter = "all" | CommunityPlatform;

/** The feed's platform filter, per person (Fatima, 9 Dec: "remembered per person"). */
export const platformFilterKey = (userId: string | null) =>
  `30reach:community-platform:${userId ?? "anon"}`;
export function readPlatformFilter(userId: string | null): PlatformFilter {
  const v = read(platformFilterKey(userId));
  return isPlatform(v) ? v : "all";
}
export const savePlatformFilter = (userId: string | null, v: PlatformFilter) =>
  write(platformFilterKey(userId), v);

/** Platforms ticked when adding a term; first time: Instagram (as before). */
export const addPlatformsKey = (userId: string | null) =>
  `30reach:community-add-on:${userId ?? "anon"}`;
export function readAddPlatforms(userId: string | null): CommunityPlatform[] {
  try {
    const v = JSON.parse(read(addPlatformsKey(userId)) ?? "null");
    const list = Array.isArray(v) ? COMMUNITY_PLATFORMS.filter((p) => v.includes(p)) : [];
    return list.length ? list : ["instagram"];
  } catch {
    return ["instagram"];
  }
}
export const saveAddPlatforms = (userId: string | null, v: CommunityPlatform[]) =>
  write(addPlatformsKey(userId), JSON.stringify(v));

/** The last Google Trends check for a client (kept 7 days: re-checking costs 5 credits). */
export const trendsKey = (clientId: string) => `30reach:community-trends:${clientId}`;
export function readTrends(clientId: string): TrendsCheck | null {
  try {
    const v = JSON.parse(read(trendsKey(clientId)) ?? "null") as TrendsCheck | null;
    return v && typeof v.keyword === "string" && Array.isArray(v.rising) ? v : null;
  } catch {
    return null;
  }
}
export const saveTrends = (clientId: string, v: TrendsCheck) =>
  write(trendsKey(clientId), JSON.stringify(v));

/** Rising hashtags already offered in a toast for a client (each is offered once). */
export const offeredKey = (clientId: string) => `30reach:community-rising-offered:${clientId}`;
export function readOffered(clientId: string): Set<string> {
  try {
    const v = JSON.parse(read(offeredKey(clientId)) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
export function saveOffered(clientId: string, key: string) {
  const all = [...readOffered(clientId), key].slice(-100);
  write(offeredKey(clientId), JSON.stringify(all));
}
