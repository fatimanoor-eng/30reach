// Review v2, Round F (15 Dec 2026): the words around the real profile grid (Figma 23c 7972:2). The grid's order is
// in supabase/functions/_shared/profile-grid.ts (shared with review-public).
import { etDay, isoToEt } from "./review-rules";

/** "On 28 Dec" (the day this post goes live, ET); "Today" while it has no date. */
export const onLabel = (goesLiveAt: string | null) =>
  goesLiveAt ? `On ${etDay(goesLiveAt)}` : "Today";

/** "After all 4": every post on this link that has this platform. */
export const afterLabel = (count: number) => `After all ${count}`;

/** The switch only helps when the link has more than this post on the platform. */
export const showSwitch = (count: number) => count > 1;

/**
 * "From your accounts, pulled 3 days ago" under the switch, when the grid shows pulled posts. Days are counted in ET
 * (the team's calendar). `who`: "your" (the client) or the client's name (the team).
 */
export function pulledLine(pulledAt: string | null, who: string, now = Date.now()): string | null {
  if (!pulledAt) return null;
  const day = (ms: number) =>
    Date.parse(`${isoToEt(new Date(ms).toISOString()).slice(0, 10)}T00:00:00Z`);
  const days = Math.max(0, Math.round((day(now) - day(Date.parse(pulledAt))) / 86_400_000));
  const when = days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return `From ${who === "your" ? "your" : `${who}’s`} accounts, pulled ${when}`;
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-US");

/** Followers as the apps write them: "1,248", "12.4K", "1.2M". */
export const followerCount = (n: number) => (n < 10_000 ? full.format(n) : compact.format(n));
