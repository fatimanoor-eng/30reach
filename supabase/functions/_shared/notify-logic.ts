// Notifications (N1, 30 Nov 2026): pure rules for the server side. Tested in notify-logic.test.ts.
// Rows are written by notify-server.ts (service role) and, from N2, by database triggers.

export type NotificationType =
  "mention" | "comment" | "reply" | "card_sent" | "pull_finished" | "credits_low";

/** Credits-low thresholds (share of the monthly plan left), most urgent first. */
export const CREDIT_THRESHOLDS = [10, 20] as const;

/**
 * The threshold this balance has crossed (10 or 20 = % of the plan left), or null. No honest plan total
 * (plan below remaining: extra credits bought) → null.
 */
export function creditsLowThreshold(remaining: number, plan: number): 10 | 20 | null {
  if (!(plan > 0) || remaining > plan || remaining < 0) return null;
  const pct = (remaining / plan) * 100;
  return pct <= 10 ? 10 : pct <= 20 ? 20 : null;
}

const DAY_MONTH = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** "120 left until 5 Dec" / "120 left this month". */
export function creditsLowDetail(remaining: number, resetsAt: string | null): string {
  const n = remaining.toLocaleString("en-US");
  const d = resetsAt ? new Date(resetsAt) : null;
  return d && !Number.isNaN(d.getTime())
    ? `${n} left until ${DAY_MONTH.format(d)}`
    : `${n} left this month`;
}

const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;

/** The pull-finished notice ("214 posts from 6 brands, 71 credits"), or why it didn't save anything. */
export function pullFinishedDetail(o: {
  status: string;
  posts: number;
  brands: number;
  credits: number;
}): string {
  if (o.status === "failed")
    return `nothing could be pulled this time (${plural(o.credits, "credit")})`;
  const what = `${plural(o.posts, "post")} from ${plural(o.brands, "brand")}, ${plural(o.credits, "credit")}`;
  return o.status === "partial" ? `${what}; some platforms had problems` : what;
}

/** One key per recipient and event, so a retried function never notifies twice. */
export const dedupeKey = {
  pullFinished: (pullId: string) => `pull_finished:${pullId}`,
  creditsLow: (periodStart: string | null, threshold: number) =>
    `credits_low:${(periodStart ?? "").slice(0, 10) || "month"}:${threshold}`,
};
