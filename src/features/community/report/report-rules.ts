// Community week report (Figma section 15: 25a / 25b / 25d / 25h / M25): pure rules for the week, the numbers of
// section 1 ("Proof of work") and "+ Log". Tested in report-rules.test.ts.
//
// A week is Monday to Sunday in the team's local time (the "This week" tally resets Monday too). What counts:
//   - a Community post marked as commented that week (status_at), whoever marked it (status_by);
//   - work logged with "+ Log" for a day of that week (done_on), by whoever logged it (created_by).
// Time (15 Dec): a log's "Time spent" (for whoever logged it) plus "+ Add time" entries (for the person they're for),
// by the day they were done. Hours never count as replies.
// Skipped posts never count ("12 skipped aren't counted"). Each counts as one reply: we keep one reply per post,
// so there's no "conversations joined" number (dropped 15 Dec).
import { addDays, format, isValid, parseISO } from "date-fns";
import { COMMUNITY_PLATFORM_NAME, type CommunityPlatform } from "../community-rules";
import { type CommunityPost, weekStart } from "../community-feed";

export type LogKind = "comment" | "dm" | "group_post" | "other";
export type LogPlatform = CommunityPlatform | "facebook" | "other";

export const LOG_KINDS: { value: LogKind; label: string }[] = [
  { value: "comment", label: "Comment" },
  { value: "dm", label: "DM" },
  { value: "group_post", label: "Group post" },
  { value: "other", label: "Other" },
];

export const LOG_PLATFORMS: LogPlatform[] = [
  "instagram",
  "tiktok",
  "reddit",
  "x",
  "facebook",
  "other",
];

export const PLATFORM_LABEL: Record<LogPlatform, string> = {
  ...COMMUNITY_PLATFORM_NAME,
  facebook: "Facebook",
  other: "Other",
};

export const KIND_LABEL: Record<LogKind, string> = Object.fromEntries(
  LOG_KINDS.map((k) => [k.value, k.label]),
) as Record<LogKind, string>;

export type CommunityLog = {
  id: string;
  kind: LogKind;
  platform: LogPlatform;
  what: string;
  url: string | null;
  /** YYYY-MM-DD, the day it was done (team's local day). */
  done_on: string;
  highlight: boolean;
  shot_path: string | null;
  /** What happened (B2), shown in the report's highlights. */
  outcome: string | null;
  /** "Time spent", in minutes (optional). */
  minutes?: number | null;
  created_by: string | null;
  created_at: string;
};

/** "+ Add time": general work not tied to one reply (community_time). */
export type TimeEntry = {
  id: string;
  /** Whose time it is; null = a removed account. */
  person: string | null;
  /** YYYY-MM-DD. */
  done_on: string;
  minutes: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

/** A post as the report reads it (the feed's post + the reply link, star, outcome and screenshot). */
export type ReportPost = CommunityPost & {
  reply_url: string | null;
  highlight: boolean;
  comment_text: string | null;
  outcome: string | null;
  shot_path: string | null;
};

export const WHAT_MAX = 1000;
export const URL_MAX = 500;
/** How far back a log's day can go: the report keeps drafts 4 weeks, so a week older than that can't use it. */
export const LOG_DAYS_BACK = 28;
/** Weeks the report page can show: this week and the 4 before (drafts are kept 4 weeks). */
export const WEEKS_BACK = 4;

// ───────────────────────────────────────────── weeks

/** "2026-12-08": a local date as the database's `date`. */
export const dayKey = (d: Date) => format(d, "yyyy-MM-dd");

/** The Monday (YYYY-MM-DD) of the week `d` is in. */
export const weekKey = (d: Date = new Date()) => dayKey(weekStart(d));

/** A YYYY-MM-DD as a local date (midnight), or null if it isn't one. */
export function parseDay(key: string | null | undefined): Date | null {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const d = parseISO(key);
  return isValid(d) ? d : null;
}

/** A week key from the URL: a real Monday, not in the future and not older than WEEKS_BACK; else null. */
export function validWeek(key: string | null | undefined, now: Date = new Date()): string | null {
  const d = parseDay(key);
  if (!d || d.getDay() !== 1) return null;
  const weeks = weekOptions(now);
  return weeks.includes(key!) ? key! : null;
}

/** The weeks the report page can show, newest first: this week, then WEEKS_BACK before it. */
export function weekOptions(now: Date = new Date()): string[] {
  const start = weekStart(now);
  return Array.from({ length: WEEKS_BACK + 1 }, (_, i) => dayKey(addDays(start, -7 * i)));
}

/** "8–14 Dec", "29 Dec – 4 Jan" (25d title). */
export function weekLabel(key: string): string {
  const a = parseDay(key)!;
  const b = addDays(a, 6);
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${b.getDate()} ${format(b, "MMM")}`;
  return `${a.getDate()} ${format(a, "MMM")} – ${b.getDate()} ${format(b, "MMM")}`;
}

/** "8–14 December 2026" (PDF cover). Across a year end: "29 December 2026 – 4 January 2027". */
export function weekLongLabel(key: string): string {
  const a = parseDay(key)!;
  const b = addDays(a, 6);
  if (a.getFullYear() !== b.getFullYear())
    return `${format(a, "d MMMM yyyy")} – ${format(b, "d MMMM yyyy")}`;
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${format(b, "d MMMM yyyy")}`;
  return `${format(a, "d MMMM")} – ${format(b, "d MMMM yyyy")}`;
}

/**
 * Which week the report page opens on: on a Monday, last week while it has work and isn't frozen (the day reports
 * go out); any other day, this week. Earlier weeks are a click away.
 */
export function defaultWeek(
  now: Date,
  o: { frozen: ReadonlySet<string>; activeLastWeek: boolean },
): string {
  const [thisWeek, lastWeek] = weekOptions(now);
  const monday = now.getDay() === 1;
  return monday && o.activeLastWeek && !o.frozen.has(lastWeek) ? lastWeek : thisWeek;
}

// ───────────────────────────────────────────── what counts

const inWeek = (start: Date, d: Date) => d >= start && d < addDays(start, 7);
/** 0 = Monday … 6 = Sunday. */
const dayIndex = (start: Date, d: Date) =>
  Math.floor((dayKeyTime(d) - dayKeyTime(start)) / 86_400_000);
// Midnight to midnight in local time (a DST change makes one day 23 or 25 hours).
const dayKeyTime = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());

/** The commented posts that count for the week (marked within it). */
export function weekPosts<P extends Pick<CommunityPost, "status" | "status_at">>(
  posts: readonly P[],
  week: string,
): P[] {
  const start = parseDay(week);
  if (!start) return [];
  return posts.filter(
    (p) => p.status === "commented" && !!p.status_at && inWeek(start, new Date(p.status_at)),
  );
}

/** The logs that count for the week (done on one of its days). */
export function weekLogs<L extends Pick<CommunityLog, "done_on">>(
  logs: readonly L[],
  week: string,
): L[] {
  const start = parseDay(week);
  if (!start) return [];
  return logs.filter((l) => {
    const d = parseDay(l.done_on);
    return !!d && inWeek(start, d);
  });
}

export type PlatformCount = { platform: LogPlatform; count: number };
export type PersonCount = { id: string | null; count: number };

export type WeekNumbers = {
  replies: number;
  fromCommunity: number;
  logged: number;
  /** Replies per day, Monday first. */
  days: number[];
  /** Most first; ties in LOG_PLATFORMS order. */
  platforms: PlatformCount[];
  /** Most first. id null = a removed account. */
  people: PersonCount[];
  /** Starred posts and logs of the week. */
  highlights: number;
  /** Highlights with an outcome ("Replied to us", B2). */
  repliedToUs: number;
  /** Skipped that week (not counted, said under the numbers). */
  skipped: number;
  /** Time spent that week (logs' time + "+ Add time"), in minutes. */
  minutes: number;
  /** Minutes per day, Monday first. */
  minutesDays: number[];
  /** Most first. id null = a removed account. */
  minutesPeople: { id: string | null; minutes: number }[];
};

const hasText = (s: string | null | undefined) => !!s && s.trim().length > 0;

/** Section 1, "Proof of work" (25d), for one week. */
export function weekNumbers(
  posts: readonly ReportPost[],
  logs: readonly CommunityLog[],
  week: string,
  time: readonly TimeEntry[] = [],
): WeekNumbers {
  const start = parseDay(week);
  const ps = weekPosts(posts, week);
  const ls = weekLogs(logs, week);
  const days = [0, 0, 0, 0, 0, 0, 0];
  const byPlatform = new Map<LogPlatform, number>();
  const byPerson = new Map<string | null, number>();
  const add = (platform: LogPlatform, person: string | null, day: Date) => {
    if (start) {
      const i = dayIndex(start, day);
      if (i >= 0 && i < 7) days[i] += 1;
    }
    byPlatform.set(platform, (byPlatform.get(platform) ?? 0) + 1);
    byPerson.set(person, (byPerson.get(person) ?? 0) + 1);
  };
  for (const p of ps) add(p.platform, p.status_by, new Date(p.status_at!));
  for (const l of ls) add(l.platform, l.created_by, parseDay(l.done_on)!);

  const starred = [...ps.filter((p) => p.highlight), ...ls.filter((l) => l.highlight)];
  const skipped = start
    ? posts.filter(
        (p) => p.status === "skipped" && !!p.status_at && inWeek(start, new Date(p.status_at)),
      ).length
    : 0;
  return {
    replies: ps.length + ls.length,
    fromCommunity: ps.length,
    logged: ls.length,
    days,
    platforms: [...byPlatform]
      .map(([platform, count]) => ({ platform, count }))
      .sort(
        (a, b) =>
          b.count - a.count ||
          LOG_PLATFORMS.indexOf(a.platform) - LOG_PLATFORMS.indexOf(b.platform),
      ),
    people: [...byPerson].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count),
    highlights: starred.length,
    repliedToUs: starred.filter((h) => hasText(h.outcome)).length,
    skipped,
    ...weekTime(logs, time, week),
  };
}

/** The week's time: logs' "Time spent" (whoever logged it) and "+ Add time" entries (whoever they're for). */
export function weekTime(
  logs: readonly Pick<CommunityLog, "done_on" | "minutes" | "created_by">[],
  time: readonly Pick<TimeEntry, "done_on" | "minutes" | "person">[],
  week: string,
): Pick<WeekNumbers, "minutes" | "minutesDays" | "minutesPeople"> {
  const start = parseDay(week);
  const days = [0, 0, 0, 0, 0, 0, 0];
  const byPerson = new Map<string | null, number>();
  let total = 0;
  const add = (person: string | null, day: string, minutes: number | null | undefined) => {
    if (!start || !minutes || minutes <= 0) return;
    const d = parseDay(day);
    if (!d || !inWeek(start, d)) return;
    days[dayIndex(start, d)] += minutes;
    byPerson.set(person, (byPerson.get(person) ?? 0) + minutes);
    total += minutes;
  };
  for (const l of logs) add(l.created_by, l.done_on, l.minutes);
  for (const t of time) add(t.person, t.done_on, t.minutes);
  return {
    minutes: total,
    minutesDays: days,
    minutesPeople: [...byPerson]
      .map(([id, minutes]) => ({ id, minutes }))
      .sort((a, b) => b.minutes - a.minutes),
  };
}

/** The time entries of the week (done on one of its days), newest day first. */
export function weekTimeEntries<T extends Pick<TimeEntry, "done_on" | "created_at">>(
  time: readonly T[],
  week: string,
): T[] {
  return weekLogs(time, week).sort(
    (a, b) => b.done_on.localeCompare(a.done_on) || b.created_at.localeCompare(a.created_at),
  );
}

// ───────────────────────────────────────────── durations

/** At most 24 hours in one entry (the database's limit too). */
export const MINUTES_MAX = 1440;
export const TIME_NOTE_MAX = 300;

/** "45 min", "2 h", "6 h 30 min". */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** "0:30" for the hours and minutes fields: hours as typed, minutes 0–59. */
export function splitDuration(minutes: number | null | undefined): { hours: string; mins: string } {
  if (!minutes) return { hours: "", mins: "" };
  return { hours: String(Math.floor(minutes / 60)), mins: String(minutes % 60) };
}

/**
 * The hours and minutes fields as minutes. Both empty = no time (null). Whole numbers only; minutes 0–59; in all
 * 1 minute to 24 hours.
 */
export function parseDuration(
  hours: string,
  mins: string,
): { minutes: number | null } | { error: string } {
  const h = hours.trim();
  const m = mins.trim();
  if (!h && !m) return { minutes: null };
  if ((h && !/^\d{1,2}$/.test(h)) || (m && !/^\d{1,2}$/.test(m)))
    return { error: "Use whole hours and minutes, like 0 h 30 min." };
  const hh = h ? Number(h) : 0;
  const mm = m ? Number(m) : 0;
  if (mm > 59) return { error: "Minutes go up to 59." };
  const total = hh * 60 + mm;
  if (total === 0) return { error: "Add at least 1 minute, or leave both empty." };
  if (total > MINUTES_MAX) return { error: "One entry can be 24 hours at most." };
  return { minutes: total };
}

/** Logged this week, by type, for the Community page ("2 logged outside the app · 1 DM, 1 group post"). */
export function loggedLine(logs: readonly CommunityLog[], week: string): string {
  const ls = weekLogs(logs, week);
  if (!ls.length) return "";
  const counts = LOG_KINDS.map((k) => [k, ls.filter((l) => l.kind === k.value).length] as const)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${k.value === "dm" ? (n === 1 ? "DM" : "DMs") : plural(k.label, n)}`);
  return `${ls.length} logged outside the app · ${counts.join(", ")}`;
}

const plural = (label: string, n: number) => {
  const lower = label.toLowerCase();
  return n === 1 ? lower : `${lower}s`;
};

// ───────────────────────────────────────────── the list of logs (29 Dec: Community › Logged, 25k)

/** Logs are kept 90 days after their day (community_report_cleanup). */
export const LOG_KEEP_DAYS = 90;

/**
 * The weeks Community › Logged can show, newest first: this week (even with nothing in it), then every earlier week
 * that still has logs (until they're cleaned up at 90 days). With each week's count.
 */
export function loggedWeeks(
  logs: readonly Pick<CommunityLog, "done_on">[],
  now: Date = new Date(),
): { week: string; count: number }[] {
  const thisWeek = weekKey(now);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const oldest = dayKey(addDays(today, -LOG_KEEP_DAYS));
  const counts = new Map<string, number>();
  for (const l of logs) {
    const d = parseDay(l.done_on);
    if (!d || l.done_on < oldest) continue;
    const w = weekKey(d);
    if (w > thisWeek) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...new Set([thisWeek, ...counts.keys()])]
    .sort()
    .reverse()
    .map((week) => ({ week, count: counts.get(week) ?? 0 }));
}

/** The week picker: "This week · 28 Dec – 3 Jan", "Last week · 21–27 Dec", "14–20 Dec" (+ " · finalized"). */
export function loggedWeekLabel(week: string, now: Date = new Date(), finalized = false): string {
  const [thisWeek, lastWeek] = weekOptions(now);
  const range = weekLabel(week);
  const base =
    week === thisWeek ? `This week · ${range}` : week === lastWeek ? `Last week · ${range}` : range;
  return finalized ? `${base} · finalized` : base;
}

/** The week's logs, newest day first, then the newest logged. */
export function weekLogList<L extends Pick<CommunityLog, "done_on" | "created_at">>(
  logs: readonly L[],
  week: string,
): L[] {
  return weekTimeEntries(logs, week);
}

/**
 * What someone can do with a log (the same rules as the database, 20261228030000_community_logs_own.sql): Edit and
 * Delete only their own; the star is anyone's on the team; nothing once that week's report is finalized.
 */
export function logRights(
  log: Pick<CommunityLog, "created_by">,
  me: string | null | undefined,
  finalized: boolean,
): { mine: boolean; canEdit: boolean; canDelete: boolean; canStar: boolean } {
  const mine = !!me && log.created_by === me;
  return { mine, canEdit: mine && !finalized, canDelete: mine && !finalized, canStar: !finalized };
}

/** "x.com/obuhealth/status/18740…": a link, short, without https:// or www. */
export function linkLabel(url: string, max = 36): string {
  const s = url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** "Comment · Tue 29 Dec · 30 min · You": what kind, the day, the time spent (if any) and who. */
export function logMeta(
  log: Pick<CommunityLog, "kind" | "done_on" | "minutes">,
  who: string,
): string {
  const d = parseDay(log.done_on);
  return [
    KIND_LABEL[log.kind],
    d ? format(d, "EEE d MMM") : log.done_on,
    log.minutes ? formatDuration(log.minutes) : "",
    who,
  ]
    .filter(Boolean)
    .join(" · ");
}

// ───────────────────────────────────────────── "+ Log" form

/** A link the database accepts (https only), or an error message. Empty = no link. */
export function checkUrl(raw: string): { url: string | null } | { error: string } {
  const url = raw.trim();
  if (!url) return { url: null };
  if (url.length > URL_MAX) return { error: "That link is too long." };
  if (/\s/.test(url)) return { error: "A link can’t have spaces." };
  if (/^http:\/\//i.test(url)) return { url: `https://${url.slice(7)}` };
  if (!/^https:\/\//i.test(url)) {
    // "reddit.com/r/…" pasted without the start: add it.
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(url)) return { url: `https://${url}` };
    return { error: "Paste the full link (https://…)." };
  }
  return { url: url.replace(/^https:\/\//i, "https://") };
}

/** The days "When" offers: today first, back LOG_DAYS_BACK days. */
export function logDayOptions(now: Date = new Date()): { value: string; label: string }[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Array.from({ length: LOG_DAYS_BACK + 1 }, (_, i) => {
    const d = addDays(today, -i);
    const date = format(d, "EEE d MMM");
    return {
      value: dayKey(d),
      label:
        i === 0
          ? `Today, ${format(d, "d MMM")}`
          : i === 1
            ? `Yesterday, ${format(d, "d MMM")}`
            : date,
    };
  });
}

export type LogDraft = {
  /** "Time spent": the hours and minutes fields as typed (both empty = none). */
  hours?: string;
  mins?: string;
  what: string;
  kind: LogKind;
  platform: LogPlatform;
  url: string;
  doneOn: string;
  highlight: boolean;
};

/** What's wrong with the form (first problem), or null. */
export function logProblem(d: LogDraft, now: Date = new Date()): string | null {
  if (!d.what.trim()) return "Say what you did.";
  if (d.what.trim().length > WHAT_MAX) return `Keep it under ${WHAT_MAX} characters.`;
  const url = checkUrl(d.url);
  if ("error" in url) return url.error;
  if (!logDayOptions(now).some((o) => o.value === d.doneOn))
    return "Pick a day in the last 4 weeks.";
  const time = parseDuration(d.hours ?? "", d.mins ?? "");
  if ("error" in time) return time.error;
  return null;
}

export type TimeDraft = {
  person: string;
  doneOn: string;
  hours: string;
  mins: string;
  note: string;
};

/** What's wrong with "+ Add time" (first problem), or null. Time is needed here. */
export function timeProblem(d: TimeDraft, now: Date = new Date()): string | null {
  if (!d.person) return "Pick who did it.";
  if (!logDayOptions(now).some((o) => o.value === d.doneOn))
    return "Pick a day in the last 4 weeks.";
  const time = parseDuration(d.hours, d.mins);
  if ("error" in time) return time.error;
  if (time.minutes === null) return "Add how long it took.";
  if (d.note.trim().length > TIME_NOTE_MAX)
    return `Keep the note under ${TIME_NOTE_MAX} characters.`;
  return null;
}

/**
 * Storage path of a screenshot: community-shots/{client}/{logs|posts}/{id}-{stamp}.{ext}. A new stamp each time, so a
 * replaced screenshot never needs an overwrite (the bucket allows no updates) and no cache shows the old one.
 */
export const shotPath = (
  clientId: string,
  folder: "logs" | "posts",
  id: string,
  ext: "webp" | "jpg",
  stamp: number = Date.now(),
) => `${clientId}/${folder}/${id}-${stamp.toString(36)}.${ext}`;
