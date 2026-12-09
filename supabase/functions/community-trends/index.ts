// community-trends — Google Trends rising searches for one term (Slice 19f, opt-in: 5 credits, only when a
// person presses "Check Google Trends"). Spike: INTEGRATIONS.md › Community spike › Trend sources.
//
// Shared per client (9 Dec): a check younger than 7 days is answered from community_trends for free (no Firecrawl
// call, no balance check), so teammates don't each spend 5 credits. A new check is saved there; the client's checks
// older than 7 days are deleted at the same time (no cron, rule 3).
//
// POST { clientId, keyword }   (keyword is lower-cased: one saved check per client × keyword)
// → 200 { keyword, rising: [{ query, growth, breakout }], lowVolume, creditsUsed, checkedAt, cached }
// → 400 { error: "client_required" | "bad_keyword" } · 404 { error: "no_client" }
// → 409 { error: "demo_client" | "insufficient", remaining } · 502 { error: "credits_unavailable" |
//   "firecrawl_unavailable" | "trends_failed" } · 429 { error: "rate_limited", retryAfter }
// Suggestions only: nothing is added to the watchlist here (a person ticks what to watch).

import {
  parseTrends,
  parseTrendsInput,
  TRENDS_COST,
  trendsFresh,
  trendsRequest,
  trendsStaleBefore,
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

    // A teammate checked this keyword in the last 7 days: theirs, free.
    const { data: saved } = await admin
      .from("community_trends")
      .select("keyword, rising, low_volume, checked_at")
      .eq("client_id", input.clientId)
      .eq("keyword", input.keyword)
      .maybeSingle();
    if (saved && trendsFresh(saved.checked_at)) {
      return json({
        keyword: saved.keyword,
        rising: saved.rising,
        lowVolume: saved.low_volume,
        creditsUsed: 0,
        checkedAt: saved.checked_at,
        cached: true,
      });
    }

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
    const checkedAt = new Date().toISOString();
    // Share it with the team. Saving can fail without losing the answer (the credits are already spent).
    const { error: saveError } = await admin.from("community_trends").upsert(
      {
        client_id: input.clientId,
        keyword: input.keyword,
        rising: result.rising,
        low_volume: result.lowVolume,
        credits_used: result.creditsCost,
        checked_by: userIdOf(ctx),
        checked_at: checkedAt,
      },
      { onConflict: "client_id,keyword" },
    );
    if (saveError) console.error(`community-trends: save failed (${saveError.code})`);
    await admin
      .from("community_trends")
      .delete()
      .eq("client_id", input.clientId)
      .lt("checked_at", trendsStaleBefore());
    return json({
      keyword: input.keyword,
      rising: result.rising,
      lowVolume: result.lowVolume,
      creditsUsed: result.creditsCost,
      checkedAt,
      cached: false,
    });
  }),
};
