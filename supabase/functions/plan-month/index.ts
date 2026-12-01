// `plan-month` Edge Function: Plan {month} (10), Slice 11. Prompt: AI_PROMPTS.md §2.
//
// POST { clientId, from: "YYYY-MM-DD", to: "YYYY-MM-DD", events: [{ date, name, kind }], count?: 3–15,
//        platforms?: [], avoid?: string[] } →
//   200 { from, to, ideas: [{ date, platform, format, title, reason, sources: SourcePost[] }], facts }
//   400 { error: "bad_client" | "bad_range" | "bad_month" }
// Audit 1 Dec (Batch 5, "Plan for"): any range from today, up to 6 weeks (Next 30 days, Rest of this
// month, Next month, Custom). More than 15 ideas come as several calls from the browser (each ≈ 6.7K
// tokens, under Groq's 8K a minute), `avoid` carrying the titles already suggested. An older page's
// { month } still works (that whole month).
//   429 { error: "rate_limited", retryAfter } · 502 { error: "ai_*" }
// B5 (1 Dec): no saved pull yet → no error. Blip plans from the brand (pillars, voice), the dates, the
// board and general knowledge; reasons start "Based on…", there are no source posts, and `facts.basis` is
// "brand" (the panel says "Based on {client}'s pillars and dates"). The brand goes in with a pull too.
//
// Events come from the browser: they're computed by the calendar's code rules + the Nager cache
// (CALENDAR_EVENTS.md), never by AI. The model only SUGGESTS: nothing is written here. The browser
// saves the ideas the team ticks as `ideas` rows with kind 'ai'; they become Idea cards only when a
// person presses "Add to calendar as Ideas" / "Plan on {date}" (rule 6). Nothing is automatic.
// `facts` (the "30reach looked at" chips) are computed in code, not by the model.
// Who can call it: team only (verify_jwt → withSupabase → is_team()).

import {
  buildSummary,
  clip,
  LIMITS,
  PLAN_SCHEMA,
  parsePlanInput,
  planShares,
  platformCadence,
  PLATFORMS,
  periodLabel,
  planFacts,
  todayContext,
  validatePlan,
} from "../_shared/ai-logic.ts";
import { type PlanBrand, planSystem, planUser } from "../_shared/ai-prompts.ts";
import {
  aiFailure,
  groqJson,
  loadFailure,
  loadPull,
  sourcePost,
  loadClientContext,
} from "../_shared/ai-server.ts";
import { userIdOf, json, readJson, requireTeam, withSupabase } from "../_shared/server.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    // Today in US Eastern: the team plans in Eastern time.
    const { iso: today, label: todayLabel } = todayContext();
    const input = parsePlanInput(await readJson(req), today);
    if ("error" in input) return json(input, 400);

    const [loaded, board, brandRow, tracked] = await Promise.all([
      loadPull(ctx.supabase, input.clientId, { previous: false }),
      ctx.supabase
        .from("ideas")
        .select("note, platform, format")
        .eq("client_id", input.clientId)
        .is("planned_card_id", null)
        .not("note", "is", null)
        .order("created_at", { ascending: false })
        .limit(LIMITS.boardIdeas),
      ctx.supabase
        .from("brands")
        .select("pillars, voice")
        .eq("client_id", input.clientId)
        .maybeSingle(),
      ctx.supabase
        .from("client_platforms")
        .select("platform, state")
        .eq("client_id", input.clientId),
    ]);
    if (!loaded.ok && loaded.error !== "no_pull") return loadFailure(loaded.error);
    const pull = loaded.ok ? loaded : null;
    const brand = planBrand(brandRow.data);
    const clientCtx = await loadClientContext(ctx.supabase, input.clientId);
    if (!pull && !clientCtx) return loadFailure("no_client");

    const boardIdeas = (
      (board.data ?? []) as { note: string; platform: string | null; format: string | null }[]
    )
      .map((i) => ({ ...i, note: clip(i.note, LIMITS.ideaNoteChars) }))
      .filter((i) => i.note);
    const summary = pull ? buildSummary(pull.data) : null;
    const refs = summary?.refs ?? [];
    const labels = summary?.labels ?? [];
    const posts = pull?.data.posts ?? [];
    // Round 3: the count the team picked, split over the client's platforms by competitors' rhythm.
    // No pull: the client's tracked platforms (else Instagram), evenly.
    const trackedPlatforms = PLATFORMS.filter((p) =>
      (tracked.data ?? []).some((r) => r.platform === p && r.state === "on"),
    );
    const platforms = input.platforms.length
      ? input.platforms
      : pull
        ? PLATFORMS.filter((p) => posts.some((x) => x.platform === p))
        : trackedPlatforms.length
          ? trackedPlatforms
          : (["instagram"] as typeof PLATFORMS);
    const shares = planShares(input.count, platforms, platformCadence(posts, platforms));
    const period = periodLabel(input.from, input.to);

    const result = await groqJson({
      admin: ctx.supabaseAdmin,
      fn: "plan-month",
      clientId: input.clientId,
      actor: userIdOf(ctx),
      system: planSystem({
        client: pull?.data.clientName ?? clientCtx!.name,
        period,
        from: input.from,
        to: input.to,
        today: todayLabel,
        ctx: clientCtx ?? undefined,
        count: input.count,
        shares,
        noPull: !pull,
      }),
      user: planUser({
        summaryJson: summary?.json ?? null,
        events: input.events,
        boardIdeas,
        avoid: input.avoid,
        brand,
      }),
      schema: PLAN_SCHEMA,
      // ~170 tokens per idea plus reasoning: 6 → 2.5K, 10 → 2.5K, 15 → 3.25K (≈ 6.7K with the input,
      // under Groq's 8K a minute).
      maxTokens: Math.max(2500, 700 + 170 * input.count),
      // First try needs 60% of the ideas asked for; the retry accepts 40% (6 → 4 then 3, as before).
      validate: (raw, attempt) =>
        validatePlan(raw, {
          from: input.from,
          to: input.to,
          avoid: input.avoid,
          today,
          refs,
          labels,
          min: Math.max(3, Math.ceil(input.count * (attempt === 1 ? 0.6 : 0.4))),
          max: input.count,
        }),
    });
    if (!result.ok) return aiFailure(result);

    return json({
      from: input.from,
      to: input.to,
      // An older page reads `month`.
      month: input.from.slice(0, 7),
      ideas: result.value.map((i) => ({
        date: i.date,
        platform: i.platform,
        format: i.format,
        title: i.title,
        reason: i.reason,
        sources: pull
          ? i.sourcePostIds
              .map((id) => pull.posts.get(id))
              .filter((p) => !!p)
              .map((p) => sourcePost(p!, pull.data.brands))
          : [],
      })),
      facts: {
        ...planFacts(posts, input.events.length, boardIdeas.length),
        basis: pull ? "pull" : "brand",
        pillars: brand?.pillars.length ?? 0,
      },
    });
  }),
};

/** B5: the brand's pillars and voice, short, for the prompt; null when there's nothing to use. */
function planBrand(row: { pillars?: unknown; voice?: unknown } | null): PlanBrand | null {
  if (!row) return null;
  const pillars = (Array.isArray(row.pillars) ? row.pillars : [])
    .map((p) => p as { name?: unknown; description?: unknown })
    .filter((p) => typeof p.name === "string" && p.name)
    .slice(0, 6)
    .map((p) => ({
      name: clip(String(p.name), 40),
      description: clip(typeof p.description === "string" ? p.description : "", 140),
    }));
  const v = (row.voice ?? {}) as { description?: unknown; traits?: unknown };
  const voice = typeof v.description === "string" ? clip(v.description, 300) : "";
  const traits = Array.isArray(v.traits)
    ? v.traits.filter((t) => typeof t === "string").slice(0, 5)
    : [];
  return pillars.length || voice ? { pillars, voice, traits: traits as string[] } : null;
}
