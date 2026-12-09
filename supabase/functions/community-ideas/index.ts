// community-ideas — Blip's watchlist ideas (Community refinements, 10 Dec): hashtags and subreddits from the
// brand's pillars and voice (Groq, free). Only when a person presses "Get Blip's ideas" (rule 3).
//
// Subreddits are checked before anyone sees them: a made-up one costs 0 credits (not_found), a real one 1 (one
// page). At most MAX_CHECKS checks per press; a check is remembered 30 days (community_ideas.subreddit_checks),
// so asking again doesn't pay twice. A subreddit that wasn't checked (no credits left, an error) is never shown.
// The answer is saved per client (community_ideas) for the whole team, until someone asks again.
//
// POST { clientId }
// → 200 { ideas: [{ kind, term, pillar, weekPosts?, members? }], creditsUsed, madeAt, unchecked }
// → 400 { error: "client_required" } · 404 { error: "no_client" } · 409 { error: "demo_client" }
// → 429 { error: "rate_limited", … } (Groq) · 502 { error: "ai_*" }
// Suggestions only: nothing is added to the watchlist here (a person picks what to watch).

import { aiFailure, groqJson, loadClientContext } from "../_shared/ai-server.ts";
import {
  IDEAS_SCHEMA,
  ideasSystem,
  ideasUser,
  parseIdeasInput,
  parseSubredditCheck,
  pillarsFrom,
  reusableChecks,
  shownIdeas,
  type SubredditCheck,
  subredditCheckRequest,
  toCheck,
  validateIdeas,
  watchedKeys,
} from "../_shared/ideas-logic.ts";
import { brandVoice } from "../_shared/visual-check-logic.ts";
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

    const input = parseIdeasInput(await readJson(req));
    if ("error" in input) return json(input, 400);
    const admin = ctx.supabaseAdmin;
    const clientId = input.clientId;

    const { data: row } = await admin
      .from("clients")
      .select("name, is_demo")
      .eq("id", clientId)
      .maybeSingle();
    if (!row) return json({ error: "no_client" }, 404);
    if (row.is_demo) return json({ error: "demo_client" }, 409);

    const [client, { data: brand }, { data: terms }, { data: saved }] = await Promise.all([
      loadClientContext(ctx.supabase, clientId),
      admin.from("brands").select("pillars, voice").eq("client_id", clientId).maybeSingle(),
      admin.from("watch_terms").select("kind, term").eq("client_id", clientId),
      admin
        .from("community_ideas")
        .select("subreddit_checks")
        .eq("client_id", clientId)
        .maybeSingle(),
    ]);
    const pillars = pillarsFrom((brand as { pillars?: unknown } | null)?.pillars);
    const voice = brandVoice((brand as { voice?: unknown } | null)?.voice).description;
    const watched = watchedKeys((terms ?? []) as { kind: string; term: string }[]);

    const result = await groqJson({
      admin,
      fn: "community-ideas",
      clientId,
      actor: userIdOf(ctx),
      system: ideasSystem({
        client: client?.name ?? (row as { name: string }).name,
        brief: client?.brief ?? "",
        pillars,
        voice,
      }),
      user: ideasUser(watched.map((w) => w.replace(/^hashtag:/, "#").replace(/^subreddit:/, "r/"))),
      schema: IDEAS_SCHEMA,
      maxTokens: 700,
      validate: (raw) => validateIdeas(raw, { watched, pillars }),
    });
    if (!result.ok) return aiFailure(result);

    // Subreddits: reuse checks from the last 30 days, check the rest (at most MAX_CHECKS, 1 credit each).
    const checks = reusableChecks(
      (saved as { subreddit_checks?: unknown } | null)?.subreddit_checks,
    );
    const pending = toCheck(result.value, checks);
    let creditsUsed = 0;
    let unchecked = 0;
    if (pending.length) {
      // Never start blind (as Find posts): the live balance first, 0 credits.
      const credits = await fetchCreditUsage();
      if (credits) await saveCreditsCache(admin, credits);
      let left = credits?.remaining ?? 0;
      for (const name of pending) {
        if (left < 1) {
          unchecked++;
          continue;
        }
        let body: unknown;
        try {
          body = await scrapeCommunity(subredditCheckRequest(name));
        } catch (err) {
          if (!(err instanceof FirecrawlRateLimited))
            console.error(`community-ideas: Firecrawl failed (${(err as Error).name})`);
          unchecked++;
          continue;
        }
        const { check, creditsCost } = parseSubredditCheck(name, body);
        creditsUsed += creditsCost;
        left -= creditsCost;
        if (check) checks.set(name.toLowerCase(), check);
        else unchecked++;
      }
      if (creditsUsed > 0)
        await recordUsage(admin, {
          kind: "community",
          clientId,
          clientName: (row as { name?: string }).name ?? null,
          credits: creditsUsed,
          fn: "community-ideas",
          refId: null,
          actor: userIdOf(ctx),
        });
    }
    // Subreddits beyond MAX_CHECKS that weren't checked before are left out too.
    unchecked += result.value.filter(
      (i) =>
        i.kind === "subreddit" && !checks.has(i.term.toLowerCase()) && !pending.includes(i.term),
    ).length;

    const ideas = shownIdeas(result.value, checks);
    const madeAt = new Date().toISOString();
    const { error: saveError } = await admin.from("community_ideas").upsert(
      {
        client_id: clientId,
        ideas,
        subreddit_checks: [...checks.values()] satisfies SubredditCheck[],
        credits_used: creditsUsed,
        made_by: userIdOf(ctx),
        made_at: madeAt,
      },
      { onConflict: "client_id" },
    );
    // The ideas are still returned: saving only lets the team see them without asking again.
    if (saveError) console.error(`community-ideas: save failed (${saveError.code})`);
    return json({ ideas, creditsUsed, madeAt, unchecked });
  }),
};
