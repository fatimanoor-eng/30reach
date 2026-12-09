// community-trends — Google Trends rising searches for one term (Slice 19f, opt-in: 5 credits, only when a
// person presses "Check Google Trends"). Spike: INTEGRATIONS.md › Community spike › Trend sources.
//
// POST { clientId, keyword }
// → 200 { keyword, rising: [{ query, growth, breakout }], lowVolume, creditsUsed, checkedAt }
// → 400 { error: "client_required" | "bad_keyword" } · 404 { error: "no_client" }
// → 409 { error: "demo_client" | "insufficient", remaining } · 502 { error: "credits_unavailable" |
//   "firecrawl_unavailable" | "trends_failed" } · 429 { error: "rate_limited", retryAfter }
// Suggestions only: nothing is added to the watchlist here (a person ticks what to watch).

import {
  parseTrends,
  parseTrendsInput,
  TRENDS_COST,
  trendsRequest,
} from "../_shared/trends-logic.ts";
import {
  FirecrawlRateLimited,
  fetchCreditUsage,
  json,
  readJson,
  recordUsage,
  requireTeam,
  saveCreditsCache,
  scrapeCommunity,
  userIdOf,
  withSupabase,
} from "../_shared/server.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const input = parseTrendsInput(await readJson(req));
    if ("error" in input) return json(input, 400);
    const admin = ctx.supabaseAdmin;

    const { data: client } = await admin
      .from("clients")
      .select("name, is_demo")
      .eq("id", input.clientId)
      .maybeSingle();
    if (!client) return json({ error: "no_client" }, 404);
    if (client.is_demo) return json({ error: "demo_client" }, 409);

    // Never start blind (as pulls and Find posts): the live balance first, 0 credits.
    const credits = await fetchCreditUsage();
    if (!credits) return json({ error: "credits_unavailable" }, 502);
    await saveCreditsCache(admin, credits);
    if (credits.remaining < TRENDS_COST)
      return json({ error: "insufficient", remaining: credits.remaining }, 409);

    let body: unknown;
    try {
      body = await scrapeCommunity(trendsRequest(input.keyword));
    } catch (err) {
      if (err instanceof FirecrawlRateLimited)
        return json({ error: "rate_limited", retryAfter: err.retryAfter }, 429);
      console.error(`community-trends: Firecrawl failed (${(err as Error).name})`);
      return json({ error: "firecrawl_unavailable" }, 502);
    }

    const result = parseTrends(body);
    await recordUsage(admin, {
      kind: "community",
      clientId: input.clientId,
      clientName: (client as { name?: string }).name ?? null,
      credits: result.creditsCost,
      fn: "community-trends",
      refId: null,
      actor: userIdOf(ctx),
    });
    if (result.kind === "error") {
      console.error(`community-trends: ${result.code}`);
      return json({ error: "trends_failed", creditsUsed: result.creditsCost }, 502);
    }
    return json({
      keyword: input.keyword,
      rising: result.rising,
      lowVolume: result.lowVolume,
      creditsUsed: result.creditsCost,
      checkedAt: new Date().toISOString(),
    });
  }),
};
