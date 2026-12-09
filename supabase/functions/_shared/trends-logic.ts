// Google Trends rising searches for Community suggestions (Slice 19f; spike: INTEGRATIONS.md › Community spike
// › Trend sources: "yes, opt-in", 5 credits, US, last 7 days). Pure, tested in trends-logic.test.ts.
// Firecrawl's catalogue warns rising lists "can be led by unrelated queries", so stock / earnings rows are left
// out and the team picks what to watch (nothing is added by itself).

export const TRENDS_COST = 5;
export const TRENDS_MAX = 8;
/** A check is shared with the team for this long (community_trends; the spike's verdict: weekly is enough). */
export const TRENDS_KEEP_DAYS = 7;
const DAY_MS = 86_400_000;

export type TrendsInput = { clientId: string; keyword: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * { clientId, keyword }: one search term, 2–60 characters, no commas (the provider refuses them), lower case
 * (Google Trends ignores case; the team's saved checks are one per client × keyword).
 */
export function parseTrendsInput(body: Record<string, unknown>): TrendsInput | { error: string } {
  if (typeof body.clientId !== "string" || !UUID.test(body.clientId))
    return { error: "client_required" };
  const keyword =
    typeof body.keyword === "string"
      ? body.keyword
          .trim()
          .replace(/^[#"“”']+|["“”']+$/g, "")
          .replace(/^r\//i, "")
          .replace(/,/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase()
      : "";
  if (keyword.length < 2 || keyword.length > 60) return { error: "bad_keyword" };
  return { clientId: body.clientId, keyword };
}

/** A saved check is still shared (younger than 7 days). */
export function trendsFresh(checkedAt: string, nowMs = Date.now()): boolean {
  const t = Date.parse(checkedAt);
  return Number.isFinite(t) && nowMs - t < TRENDS_KEEP_DAYS * DAY_MS;
}

/** Saved checks older than this are deleted when a new one is saved (ISO time). */
export const trendsStaleBefore = (nowMs = Date.now()) =>
  new Date(nowMs - TRENDS_KEEP_DAYS * DAY_MS).toISOString();

export function trendsRequest(keyword: string) {
  return {
    provider: "firecrawl-trends",
    capability: "trends/related_queries",
    options: { keyword, geo: "US", time: "now 7-d" },
  };
}

export type RisingQuery = { query: string; growth: string; breakout: boolean };
export type TrendsResult =
  | { kind: "ok"; rising: RisingQuery[]; lowVolume: boolean; creditsCost: number }
  | { kind: "error"; code: string; creditsCost: number };

/** Rows that aren't conversations to join: markets, stocks, earnings. */
const NOT_A_CONVERSATION =
  /\b(stocks?|shares?|earnings|outlook|price target|nyse|nasdaq|etf|dividend)\b/i;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

/** Firecrawl /v2/scrape (alexandria) → up to 8 rising searches, fastest first. */
export function parseTrends(body: unknown): TrendsResult {
  const data = obj(obj(body).data);
  const item = Array.isArray(data.alexandria) ? obj(data.alexandria[0]) : null;
  const creditsCost =
    typeof item?.creditsCost === "number" && item.creditsCost >= 0 ? item.creditsCost : 0;
  if (!item) return { kind: "error", code: "bad_response", creditsCost };
  if (item.error) {
    const code = obj(item.error).code;
    return { kind: "error", code: typeof code === "string" ? code : "provider_error", creditsCost };
  }
  const page = obj(item.data);
  const list = Array.isArray(page.rising) ? page.rising.map(obj) : [];
  const seen = new Set<string>();
  const rising: RisingQuery[] = [];
  for (const r of list) {
    const query = typeof r.query === "string" ? r.query.trim().replace(/\s+/g, " ") : "";
    if (!query || query.length > 80 || NOT_A_CONVERSATION.test(query)) continue;
    const key = query.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    rising.push({
      query,
      growth: typeof r.formatted_value === "string" ? r.formatted_value : "",
      breakout: r.breakout === true,
    });
    if (rising.length === TRENDS_MAX) break;
  }
  return {
    kind: "ok",
    rising,
    lowVolume: page.data_status === "insufficient_volume",
    creditsCost,
  };
}
