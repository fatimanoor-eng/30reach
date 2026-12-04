// Overview numbers (Slice 6), computed in the browser from the saved pull (~170 posts).
// Pure functions — tested in metrics.test.ts. Engagement = likes + comments (TikTok views shown, not ranked).
// LinkedIn (Slice 15b): `likes` holds all reactions, `shares` the reposts (shown, not ranked), no views.
// Facebook (Slice 16b): `likes` = all reactions, `shares` = shares, views on videos / reels only (shown,
// never ranked).

import { brandFollowers, engagementRate, type FollowerCell, type FollowerTable } from "./followers";
import { formatClock, formatCompact, formatShortDate, plural } from "../../lib/format";
import { type Platform, PLATFORM_NAME } from "../../lib/platforms";

export type OverviewPost = {
  id: string;
  competitor_id: string;
  platform: Platform;
  external_id: string;
  url: string;
  posted_at: string | null;
  format:
    | "reel"
    | "carousel"
    | "image"
    | "video"
    | "text"
    | "document"
    | "article"
    | "poll"
    | "short"
    | null;
  caption: string | null;
  hashtags: string[] | null;
  likes: number | null;
  comments: number | null;
  views: number | null;
  /** LinkedIn reposts / Facebook (and TikTok) shares; null on Instagram. */
  shares: number | null;
  counts_hidden: boolean;
  thumbnail_path: string | null;
  /** YouTube (18): the video's length; null / missing elsewhere. */
  duration_seconds?: number | null;
};

export type BrandRef = {
  id: string;
  /** What's shown: the short name when there is one (27 Nov). */
  name: string;
  /** The full name, for tooltips. */
  fullName?: string;
  initials: string;
  logo_path?: string | null;
  /** Self-audit (2 Dec, 06e): the client's own accounts, shown as "You". */
  isSelf?: boolean;
};
export type PlatformFilter = "all" | Platform;
export type Filters = { platform: PlatformFilter; days: 7 | 30 | 90; brandIds: readonly string[] };

const DAY_MS = 24 * 60 * 60 * 1000;
export const STALE_AFTER_DAYS = 7;

export const engagement = (p: OverviewPost) => (p.likes ?? 0) + (p.comments ?? 0);
/** Posts whose like counts are hidden on Instagram can't be averaged honestly. */
export const countable = (p: OverviewPost) => !p.counts_hidden;

/**
 * Audit 1 Dec (#10): brands and formats are compared by their TYPICAL post (the median), not the mean:
 * one viral post made Califia's Instagram mean 6,799 against a median of 516. The mean stays in tooltips.
 */
export function median(list: readonly number[]): number {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export const mean = (list: readonly number[]) =>
  list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;

/** One post holding at least this share of a brand's engagement → "mostly one viral post". */
export const VIRAL_SHARE = 0.4;
/** Mostly one viral post: 3+ posts and the biggest is ≥ 40% of all their engagement. */
export function mostlyOnePost(values: readonly number[]): boolean {
  if (values.length < 3) return false;
  const total = values.reduce((a, b) => a + b, 0);
  return total > 0 && Math.max(...values) / total >= VIRAL_SHARE;
}

/** Platform + brands + date range. The range counts back from the PULL time, not today. */
export type Carried = Partial<Record<Platform, string>> | null | undefined;

/**
 * 18b: a platform carried from an older pull counts its window back from that pull's date (its own
 * snapshot), not the new pull's.
 */
export function filterPosts(
  posts: OverviewPost[],
  f: Filters,
  pullStartedAt: string,
  carried?: Carried,
): OverviewPost[] {
  return posts.filter((p) => {
    if (f.platform !== "all" && p.platform !== f.platform) return false;
    if (f.brandIds.length && !f.brandIds.includes(p.competitor_id)) return false;
    const end = Date.parse(carried?.[p.platform] ?? pullStartedAt);
    const t = p.posted_at ? Date.parse(p.posted_at) : NaN;
    // Polish #20: a post published while the pull ran (after its start) counts too; a day's grace only
    // keeps out a bad future date.
    return t >= end - f.days * DAY_MS && t <= end + DAY_MS;
  });
}

// ───────────────────────────────────────────── leaderboard
export type LeaderRow = {
  brand: BrandRef;
  rank: number;
  posts: number;
  /** Posts whose counts can be read (polish #21: none → "—", not "0"). */
  counted: number;
  avgLikes: number;
  avgComments: number;
  /** The mean (likes + comments per post): tooltips only. */
  avgEngagement: number;
  /** The median post's likes + comments: what ranks (audit 1 Dec, #10). */
  typicalEngagement: number;
  /** One post holds ≥ 40% of the brand's engagement here ("mostly one viral post"). */
  viral: boolean;
  /**
   * All platforms only (#9): the typical post compared with the typical post on its own platform, across
   * every brand in view (2.1 = twice as engaging). Never pools raw numbers across platforms. Null elsewhere.
   */
  relative: number | null;
  /** Share of engagement in the filter, 0–1 (on All: share of the relative scores). */
  share: number;
  /** Fewer than SMALL_SAMPLE posts in the range — averages can swing a lot. */
  smallSample: boolean;
  /** This platform's followers + growth since the previous pull (26 Nov). On All: unknown (never a sum). */
  followers: FollowerCell;
  /** All platforms (#9): followers per platform instead of a sum. */
  followersBy: Partial<Record<Platform, number>>;
  /** Median of each post's engagement ÷ followers on its platform (0–1); null when unknown. */
  engagementRate: number | null;
};

export type LeaderSort = "engagement" | "rate";

export const SMALL_SAMPLE = 10;

/**
 * Sorted by the typical post's engagement (median likes + comments, #10), or by engagement rate (26 Nov:
 * unknown rates last). Brands without posts come last. `followers` (from the pulls) adds counts, growth
 * and the rate.
 * All platforms (#9): raw numbers aren't comparable across platforms (a TikTok post gets far more than an
 * Instagram one), so each post is compared with the typical post on its own platform and "Engagement"
 * ranks by that relative score. `baseline` = the posts that set "typical" (every brand in view, also when
 * the board shows only the picked ones). Followers are listed per platform, never summed.
 */
export function leaderboard(
  posts: OverviewPost[],
  brands: BrandRef[],
  {
    followers = new Map(),
    platform = "all",
    sortBy = "engagement",
    baseline = posts,
  }: {
    followers?: FollowerTable;
    platform?: Platform | "all";
    sortBy?: LeaderSort;
    baseline?: OverviewPost[];
  } = {},
): LeaderRow[] {
  const all = platform === "all";
  const typicalOn = new Map<Platform, number>();
  if (all) {
    const byPlatform = new Map<Platform, number[]>();
    for (const p of baseline.filter(countable))
      byPlatform.set(p.platform, [...(byPlatform.get(p.platform) ?? []), engagement(p)]);
    for (const [pf, list] of byPlatform) typicalOn.set(pf, median(list));
  }
  /** A post's engagement vs the typical post on its platform (All); null when that's 0 / unknown. */
  const ratio = (p: OverviewPost) => {
    const base = typicalOn.get(p.platform);
    return base && base > 0 ? engagement(p) / base : null;
  };
  const rows = brands.map((brand) => {
    const own = posts.filter((p) => p.competitor_id === brand.id);
    const counted = own.filter(countable);
    const sum = (key: "likes" | "comments") => counted.reduce((s, p) => s + (p[key] ?? 0), 0);
    const engs = counted.map(engagement);
    const ratios = all ? counted.map(ratio).filter((r): r is number => r !== null) : [];
    const n = counted.length;
    const row = table(followers, brand.id);
    return {
      brand,
      rank: 0,
      posts: own.length,
      counted: n,
      avgLikes: n ? sum("likes") / n : 0,
      avgComments: n ? sum("comments") / n : 0,
      avgEngagement: mean(engs),
      typicalEngagement: median(engs),
      viral: mostlyOnePost(engs),
      relative: all && ratios.length ? median(ratios) : null,
      // filled below: raw engagement on one platform, relative scores on All
      share: all ? ratios.reduce((a, b) => a + b, 0) : engs.reduce((a, b) => a + b, 0),
      smallSample: own.length > 0 && own.length < SMALL_SAMPLE,
      followers: brandFollowers(followers, brand.id, platform),
      followersBy: all ? row : {},
      engagementRate: engagementRate(own, followers, brand.id),
    };
  });
  const total = rows.reduce((a, r) => a + r.share, 0);
  for (const r of rows) r.share = total ? r.share / total : 0;
  const score = (r: LeaderRow) => (all ? (r.relative ?? -1) : r.typicalEngagement);
  return rows
    .sort(
      (a, b) =>
        (sortBy === "rate" ? (b.engagementRate ?? -1) - (a.engagementRate ?? -1) : 0) ||
        score(b) - score(a) ||
        b.avgEngagement - a.avgEngagement ||
        b.posts - a.posts ||
        a.brand.name.localeCompare(b.brand.name),
    )
    .map((row, i) => ({ ...row, rank: i + 1 }));
}

/** A brand's known follower counts per platform (All view: listed, never summed). */
function table(followers: FollowerTable, brandId: string): Partial<Record<Platform, number>> {
  const out: Partial<Record<Platform, number>> = {};
  for (const [pf, cell] of Object.entries(followers.get(brandId) ?? {}) as [
    Platform,
    FollowerCell | undefined,
  ][])
    if (cell?.count !== null && cell?.count !== undefined) out[pf] = cell.count;
  return out;
}

// ───────────────────────────────────────────── KPIs
export const FORMAT_LABEL: Record<NonNullable<OverviewPost["format"]>, string> = {
  reel: "Reels",
  carousel: "Carousels",
  image: "Single images",
  video: "Videos",
  text: "Text posts",
  document: "Documents",
  article: "Links",
  poll: "Polls",
  short: "Shorts",
};

/**
 * A format's name for a group of posts. LinkedIn counts multi-image posts as "image", so a group of
 * only LinkedIn posts says "Images" (not "Single images"); Facebook's multi-image posts are albums, so a
 * group of only Facebook carousels says "Albums".
 */
export function formatName(format: NonNullable<OverviewPost["format"]>, posts: OverviewPost[]) {
  const only = (platform: Platform) =>
    posts.length > 0 && posts.every((p) => p.platform === platform);
  if (format === "image" && only("linkedin")) return "Images";
  if (format === "carousel" && only("facebook")) return "Albums";
  return FORMAT_LABEL[format];
}

export type Kpi = {
  label: string;
  shortLabel?: string;
  value: string;
  caption: string;
  /** Small text after the value on mobile, where captions are hidden (e.g. "am" for Best time). */
  mobileSuffix?: string;
};

const PLATFORM_TEXT: Record<PlatformFilter, string> = { all: "all platforms", ...PLATFORM_NAME };

const perDay = (n: number, days: number) => {
  const rate = Math.round((n / days) * 10) / 10;
  return `${rate % 1 === 0 ? rate.toFixed(0) : rate.toFixed(1)} a day`;
};

/** A format needs this many posts before its average is compared (23.8× came from 2 images). */
export const MIN_FORMAT_POSTS = 3;

/**
 * Best format by its typical post (median likes + comments, #10), among formats with ≥ 3 posts.
 * Audit 1 Dec (#8): formats are only ever compared on the SAME platform ("Reels 94.1× videos" compared
 * Instagram Reels with TikTok videos). With several platforms in view, names say which ("Albums
 * (Facebook)") and the pick is the format that beats its own platform's other formats by the most.
 * 2+ formats on a platform → "N× the engagement of <weakest> [on Platform]". Only 1 → compared with the
 * platform's other posts (if ≥ 3), else no ratio.
 */
export function bestFormat(posts: OverviewPost[]): Kpi {
  const label = "Best format";
  type Format = NonNullable<OverviewPost["format"]>;
  const counted = posts.filter((p) => countable(p) && p.format);
  const platforms = [...new Set(counted.map((p) => p.platform))];
  const multi = platforms.length > 1;
  const groupOf = (pf: Platform, f: Format) =>
    counted.filter((p) => p.platform === pf && p.format === f);
  const nameOf = (pf: Platform, f: Format) => {
    const base = formatName(f, groupOf(pf, f));
    return multi ? `${base} (${PLATFORM_NAME[pf]})` : base;
  };
  const ratio = (a: number, b: number) => Math.round((a / b) * 10) / 10;
  const where = (pf: Platform) => (multi ? ` on ${PLATFORM_NAME[pf]}` : "");

  type Pick = {
    pf: Platform;
    f: Format;
    n: number;
    typical: number;
    vs: number | null;
    caption: string;
  };
  const picks: Pick[] = [];
  for (const pf of platforms) {
    const formats = [...new Set(counted.filter((p) => p.platform === pf).map((p) => p.format!))];
    const eligible = formats
      .map((f) => {
        const list = groupOf(pf, f).map(engagement);
        return { f, n: list.length, typical: median(list) };
      })
      .filter((x) => x.n >= MIN_FORMAT_POSTS)
      .sort((a, b) => b.typical - a.typical);
    const best = eligible[0];
    if (!best) continue;
    const worst = eligible.at(-1)!;
    if (eligible.length >= 2 && worst.typical > 0) {
      picks.push({
        pf,
        ...best,
        vs: best.typical / worst.typical,
        caption: `${ratio(best.typical, worst.typical)}× the engagement of ${formatName(worst.f, groupOf(pf, worst.f)).toLowerCase()}${where(pf)}`,
      });
      continue;
    }
    const others = counted.filter((p) => p.platform === pf && p.format !== best.f).map(engagement);
    if (others.length >= MIN_FORMAT_POSTS && median(others) > 0) {
      picks.push({
        pf,
        ...best,
        vs: best.typical / median(others),
        caption: `${ratio(best.typical, median(others))}× the engagement of other ${multi ? `${PLATFORM_NAME[pf]} posts` : "formats"}`,
      });
      continue;
    }
    picks.push({ pf, ...best, vs: null, caption: `Based on ${plural(best.n, "post")}` });
  }
  if (picks.length === 0) return { label, value: "—", caption: "Not enough posts yet" };
  // The biggest lead over its own platform's other formats; with no comparison, the most posts.
  picks.sort((a, b) => (b.vs ?? 0) - (a.vs ?? 0) || b.n - a.n);
  const top = picks[0];
  return { label, value: nameOf(top.pf, top.f), caption: top.caption };
}

const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  hourCycle: "h23",
});

// Day parts (US Eastern): the platform pages' heatmap, Blip and, since polish #22, Overview's tile too
// (it used 2-hour slots, so "best time" could differ between pages).
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type DayPart = { key: string; label: string; short: string; long: string; range: string };
/** Morn 6–11 am · Midday 11 am–2 pm · Aft 2–6 pm · Eve 6–11 pm · Night 11 pm–6 am (US Eastern). */
export const DAY_PARTS: DayPart[] = [
  { key: "morn", label: "Morn", short: "morn", long: "morning", range: "6–11 am" },
  { key: "midday", label: "Midday", short: "noon", long: "midday", range: "11 am–2 pm" },
  { key: "aft", label: "Aft", short: "aft", long: "afternoon", range: "2–6 pm" },
  { key: "eve", label: "Eve", short: "eve", long: "evening", range: "6–11 pm" },
  { key: "night", label: "Night", short: "night", long: "night", range: "11 pm–6 am" },
];
export function dayPartIndex(hour: number): number {
  if (hour >= 6 && hour < 11) return 0;
  if (hour >= 11 && hour < 14) return 1;
  if (hour >= 14 && hour < 18) return 2;
  if (hour >= 18 && hour < 23) return 3;
  return 4;
}
/** A post's weekday and day part in US Eastern (a 1 am post is that day's night). */
export function easternSlot(iso: string): { day: Weekday; part: number } | null {
  const parts = EASTERN.formatToParts(new Date(iso));
  const day = parts.find((x) => x.type === "weekday")?.value as Weekday | undefined;
  const hour = Number(parts.find((x) => x.type === "hour")?.value);
  if (!day || !WEEKDAYS.includes(day) || !Number.isFinite(hour)) return null;
  return { day, part: dayPartIndex(hour) };
}

/**
 * Best weekday + day part in US Eastern by the typical (median) post; a slot needs ≥ 2 posts. The same
 * buckets as the platform pages and Blip ("Tue evening · 6–11 pm"), polish #22.
 */
export function bestTime(posts: OverviewPost[]): Kpi {
  const slots = new Map<string, number[]>();
  for (const p of posts.filter(countable)) {
    if (!p.posted_at) continue;
    const s = easternSlot(p.posted_at);
    if (!s) continue;
    const key = `${s.day}|${s.part}`;
    slots.set(key, [...(slots.get(key) ?? []), engagement(p)]);
  }
  const best = [...slots]
    .filter(([, list]) => list.length >= 2)
    .map(([key, list]) => ({ key, typical: median(list) }))
    .sort((a, b) => b.typical - a.typical)[0];
  if (!best)
    return {
      label: "Best time to post",
      shortLabel: "Best time",
      value: "—",
      caption: "Not enough posts yet",
    };
  const [day, part] = best.key.split("|");
  const dp = DAY_PARTS[Number(part)];
  return {
    label: "Best time to post",
    shortLabel: "Best time",
    value: `${day} ${dp.long}`,
    caption: `${dp.range} · US Eastern`,
  };
}

/**
 * The four KPI tiles. All brands / 2–3 brands → combined numbers + "Most active".
 * One brand → "Posting rate" instead of "Most active".
 */
export function kpis(posts: OverviewPost[], brands: BrandRef[], f: Filters): Kpi[] {
  const inScope = f.brandIds.length ? brands.filter((b) => f.brandIds.includes(b.id)) : brands;
  const brandText =
    f.brandIds.length === 1 ? (inScope[0]?.name ?? "1 brand") : plural(inScope.length, "brand");
  const tracked: Kpi = {
    label: "Posts tracked",
    shortLabel: "Posts",
    value: posts.length.toLocaleString("en-US"),
    caption: `${f.brandIds.length === 1 ? "" : "Across "}${brandText}, ${PLATFORM_TEXT[f.platform]}`,
  };

  let activity: Kpi;
  if (f.brandIds.length === 1) {
    activity = {
      label: "Posting rate",
      value: perDay(posts.length, f.days),
      caption: `${plural(posts.length, "post")} in ${f.days} days`,
    };
  } else {
    const counts = inScope
      .map((b) => ({ b, n: posts.filter((p) => p.competitor_id === b.id).length }))
      .sort((a, b) => b.n - a.n);
    const top = counts[0];
    activity =
      top && top.n > 0
        ? {
            label: "Most active",
            value: top.b.name,
            caption: `${plural(top.n, "post")}, about ${perDay(top.n, f.days)}`,
          }
        : { label: "Most active", value: "—", caption: "No posts in this range" };
  }
  return [tracked, bestFormat(posts), activity, bestTime(posts)];
}

/** Top posts by likes + comments (hidden-count posts excluded), newest first on ties. */
export function topPosts(posts: OverviewPost[], n = 3): OverviewPost[] {
  return posts
    .filter(countable)
    .sort(
      (a, b) =>
        engagement(b) - engagement(a) || (b.posted_at ?? "").localeCompare(a.posted_at ?? ""),
    )
    .slice(0, n);
}

/**
 * "18.4K likes · 1.1K comments" (Instagram) / "212K views · 9.8K likes" (TikTok) /
 * "1.2K reactions · 48 comments · 12 reposts" (LinkedIn) /
 * "2.8K views · 12 reactions · 3 comments · 3 shares" (Facebook; views on videos / reels only) /
 * "4.1K views · 120 likes · 8 replies · 12 reposts" (X; reposts = reposts + quotes) /
 * "12K views · 340 likes · 21 comments · 8:42" (YouTube, with the video's length).
 */
/** 40 → "0:40", 2824 → "47:04", 3723 → "1:02:03" (YouTube's own style). */
export function clockDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export function postStats(p: OverviewPost): string {
  // LinkedIn's and Facebook's 3–4 parts wrap on cards: keep each number with its word ("12\u00a0reposts").
  const gap =
    p.platform === "linkedin" ||
    p.platform === "facebook" ||
    p.platform === "x" ||
    p.platform === "youtube"
      ? "\u00a0"
      : " ";
  const part = (n: number | null, word: string) =>
    n === null
      ? null
      : `${formatCompact(n)}${gap}${n === 1 ? word : word === "reply" ? "replies" : `${word}s`}`;
  const parts =
    p.platform === "tiktok"
      ? [part(p.views, "view"), part(p.likes, "like")]
      : p.platform === "linkedin"
        ? [part(p.likes, "reaction"), part(p.comments, "comment"), part(p.shares, "repost")]
        : p.platform === "facebook"
          ? [
              part(p.views, "view"),
              part(p.likes, "reaction"),
              part(p.comments, "comment"),
              part(p.shares, "share"),
            ]
          : p.platform === "x"
            ? [
                part(p.views, "view"),
                part(p.likes, "like"),
                part(p.comments, "reply"),
                part(p.shares, "repost"),
              ]
            : p.platform === "youtube"
              ? [
                  part(p.views, "view"),
                  p.counts_hidden ? "likes hidden" : part(p.likes, "like"),
                  part(p.comments, "comment"),
                  p.duration_seconds ? clockDuration(p.duration_seconds) : null,
                ]
              : [
                  p.counts_hidden ? "likes hidden" : part(p.likes, "like"),
                  part(p.comments, "comment"),
                ];
  return parts.filter(Boolean).join(" · ");
}

// ───────────────────────────────────────────── stale data
export function daysSince(iso: string, now = Date.now()): number {
  return Math.floor((now - Date.parse(iso)) / DAY_MS);
}
export const isStale = (iso: string, now = Date.now()) => daysSince(iso, now) > STALE_AFTER_DAYS;

/**
 * The "Last pulled" line (Slice 18b: some platforms may be carried from an older pull).
 * - A platform page whose platform was carried: "From the 16 Nov pull" (amber + "· 9 days ago" when stale).
 * - Otherwise "Last pulled 25 Nov, 10:20", and on Overview the carried ones: "· TikTok, LinkedIn from 16 Nov".
 * Amber when the oldest data shown is more than 7 days old.
 */
export function lastPulledLine(o: {
  startedAt: string;
  carried?: Partial<Record<Platform, string>> | null;
  /** a platform page; omitted = Overview (all platforms) */
  platform?: Platform;
  names: Record<Platform, string>;
  now?: number;
}): { text: string; stale: boolean } {
  const now = o.now ?? Date.now();
  const carried = o.carried ?? {};
  const ago = (iso: string) => `${plural(daysSince(iso, now), "day")} ago`;
  if (o.platform && carried[o.platform]) {
    const from = carried[o.platform]!;
    const stale = isStale(from, now);
    return {
      text: `From the ${formatShortDate(from)} pull${stale ? ` · ${ago(from)}` : ""}`,
      stale,
    };
  }
  const own = isStale(o.startedAt, now)
    ? `Last pulled ${formatShortDate(o.startedAt)} · ${ago(o.startedAt)}`
    : `Last pulled ${formatShortDate(o.startedAt)}, ${formatClock(o.startedAt)}`;
  const older = o.platform ? [] : (Object.entries(carried) as [Platform, string][]);
  // "TikTok, LinkedIn from 16 Nov · YouTube from 2 Nov": grouped by date, oldest last.
  const byDate = new Map<string, Platform[]>();
  for (const [p, d] of [...older].sort((a, b) => b[1].localeCompare(a[1])))
    byDate.set(d, [...(byDate.get(d) ?? []), p]);
  const parts = [...byDate].map(
    ([d, ps]) => `${ps.map((p) => o.names[p]).join(", ")} from ${formatShortDate(d)}`,
  );
  const oldest = [o.startedAt, ...older.map(([, d]) => d)].sort()[0];
  return { text: [own, ...parts].join(" · "), stale: isStale(oldest, now) };
}

// ───────────────────────────────────────────── 05e What's new
export type WhatsNew = {
  newPostIds: Set<string>;
  newCount: number;
  /** brandId → places moved (+ up, − down) by Engagement (the default sort). */
  rankDelta: Map<string, number>;
  /** #11: the same for each leaderboard sort, so the arrows follow the sort that's shown. */
  rankDeltaBy: Record<LeaderSort, Map<string, number>>;
  /**
   * Brands with no posts in the previous pull (just added, or the client's own accounts on their first
   * pull): "First pull" on the board, never a move (Duolingo test, 3 Dec).
   */
  firstPull: Set<string>;
  /**
   * One line per subject. No accounts of your own: ["21 new posts · Brand A moved up to #1 · new tag
   * #dryjanuary"]. With them (3 Dec, split so a competitor's tag never reads as yours): ["You: first pull",
   * "Competitors: 13 new posts · Brand A moved up to #1 · started using #polyglotlife"].
   */
  summary: string[];
  /** 18b: platforms not pulled this time (carried over): left out of the comparison. */
  notPulled: Platform[];
};

/**
 * Latest vs previous pull, with the same filters (each pull's window counts back from its own time).
 * New post = (platform, external_id) not in the previous pull at all.
 */
export function whatsNew(
  latest: OverviewPost[],
  previous: OverviewPost[],
  f: Filters,
  latestStartedAt: string,
  previousStartedAt: string,
  brands: BrandRef[],
  carried: { latest?: Carried; previous?: Carried } = {},
  /** Followers for the rate sort (the latest table for both pulls: a rate change = engagement moved). */
  followers: FollowerTable = new Map(),
  /** How far back the previous pull read (90-day range, 3 Dec). */
  previousWindowDays = 30,
): WhatsNew {
  // 18b: platforms carried into the latest pull weren't pulled: compare them with themselves (the same
  // copy), so they add no new posts, no new tags and move no ranks. Only pulled platforms change.
  const notPulled = Object.keys(carried.latest ?? {}) as Platform[];
  const comparable = [
    ...previous.filter((p) => !notPulled.includes(p.platform)),
    ...latest.filter((p) => notPulled.includes(p.platform)),
  ];
  const thenCarried = { ...(carried.previous ?? {}), ...(carried.latest ?? {}) };
  const before = new Set(comparable.map((p) => `${p.platform}:${p.external_id}`));
  const now = filterPosts(latest, f, latestStartedAt, carried.latest);
  const then = filterPosts(comparable, f, previousStartedAt, thenCarried);
  // A shorter previous pull (30 days, now 90 on screen) never saw the older posts: only posts newer than
  // its start count as new, and ranks aren't compared (they'd be from a shorter range).
  const shorter = previousWindowDays < f.days;
  const prevCutoff = Date.parse(previousStartedAt) - previousWindowDays * DAY_MS;
  const fresh = now.filter(
    (p) =>
      !before.has(`${p.platform}:${p.external_id}`) &&
      !(shorter && (!p.posted_at || Date.parse(p.posted_at) < prevCutoff)),
  );

  const inScope = f.brandIds.length ? brands.filter((b) => f.brandIds.includes(b.id)) : brands;
  // The same board the page shows: every brand in view sets "typical" on All.
  const everyone = { ...f, brandIds: [] };
  const nowAll = filterPosts(latest, everyone, latestStartedAt, carried.latest);
  const thenAll = filterPosts(comparable, everyone, previousStartedAt, thenCarried);
  const ranks = (list: OverviewPost[], base: OverviewPost[], sortBy: LeaderSort) =>
    new Map(
      leaderboard(list, inScope, { followers, platform: f.platform, sortBy, baseline: base }).map(
        (r) => [r.brand.id, r.rank],
      ),
    );
  // Not in the previous pull at all: it was ranked last there for having nothing, which isn't a move.
  const wasThere = new Set(previous.map((p) => p.competitor_id));
  const firstPull = new Set(brands.filter((b) => !wasThere.has(b.id)).map((b) => b.id));
  const deltas = (sortBy: LeaderSort) => {
    const a = ranks(now, nowAll, sortBy);
    const b = ranks(then, thenAll, sortBy);
    const out = new Map<string, number>();
    for (const [id, r] of a) {
      if (shorter || firstPull.has(id)) continue;
      const delta = (b.get(id) ?? r) - r;
      if (delta !== 0) out.set(id, delta);
    }
    return { out, now: a };
  };
  const byEngagement = deltas("engagement");
  const rankDelta = byEngagement.out;
  const rankNow = byEngagement.now;
  const rankDeltaBy = { engagement: rankDelta, rate: deltas("rate").out };

  // Self-audit (2 Dec): "You" first (your new posts and your move), then the competitors only.
  const me = brands.find((b) => b.isSelf);
  const mine = (p: OverviewPost) => !!me && p.competitor_id === me.id;
  let you: string | null = null;
  if (me && firstPull.has(me.id)) {
    // Everything is "new" on a first pull: say so instead of counting it.
    if (now.some(mine)) you = "You: first pull";
  } else if (me) {
    const n = fresh.filter(mine).length;
    const d = rankDelta.get(me.id);
    const moved = d ? `${d > 0 ? "up" : "down"} to #${rankNow.get(me.id)}` : "";
    const parts = [n ? plural(n, "new post") : "", moved].filter(Boolean);
    if (parts.length) you = `You: ${parts.join(", ")}`;
  }
  const theirs: string[] = [plural(fresh.filter((p) => !mine(p)).length, "new post")];
  const rivals = [...rankDelta].filter(([id]) => id !== me?.id);
  const newLeader = rivals.find(([id, d]) => d > 0 && rankNow.get(id) === 1);
  const biggestRise = rivals.filter(([, d]) => d > 0).sort((a, b) => b[1] - a[1])[0];
  const mover = newLeader ?? biggestRise;
  if (mover) {
    const name = brands.find((b) => b.id === mover[0])?.name ?? "A brand";
    theirs.push(`${name} moved up to #${rankNow.get(mover[0])}`);
  }

  const oldTags = new Set(comparable.flatMap((p) => p.hashtags ?? []));
  const counts = new Map<string, number>();
  for (const p of now.filter((q) => !mine(q)))
    for (const t of p.hashtags ?? []) if (!oldTags.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tag = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  if (tag) theirs.push(me ? `started using #${tag[0]}` : `new tag #${tag[0]}`);
  const summary = me
    ? [...(you ? [you] : []), `Competitors: ${theirs.join(" · ")}`]
    : [theirs.join(" · ")];

  return {
    newPostIds: new Set(fresh.map((p) => p.id)),
    newCount: fresh.length,
    rankDelta,
    rankDeltaBy,
    firstPull,
    summary,
    notPulled,
  };
}

/** "TikTok and LinkedIn weren’t pulled this time, so they aren’t compared." */
export function notPulledNote(platforms: Platform[]): string {
  const names = platforms.map((p) => PLATFORM_NAME[p]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return `${list} ${names.length > 1 ? "weren’t" : "wasn’t"} pulled this time, so ${
    names.length > 1 ? "they aren’t" : "it isn’t"
  } compared.`;
}
