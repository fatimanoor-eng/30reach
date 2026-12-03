// `check-claims` Edge Function: health-claim check on Save (09 / M08), Slice 11. AI_PROMPTS.md §3.
//
// POST { cardId, title?, hook?, caption?, visualIdea? } →
//   200 { status: "clear" | "flagged", issues: [{ quote, why }], hash, checkedAt }
// POST { visualId } (Studio S3, 3 Dec) → 200 VisualChecks (visual-check-logic.ts): "Sounds like {brand}" and
//   "No health claims" in one call, on the post's slides, alt text and its card's caption; saved in
//   visuals.checks with the text's hash (the app asks again only when the words change). 404 { error: "no_visual" }
//   400 { error: "bad_card" | "nothing_to_check" } · 404 { error: "no_card" }
//   429 { error: "rate_limited", retryAfter } · 502 { error: "ai_*" }
//
// Advisory only: the card is ALREADY saved by the browser before this runs; a failure here never
// blocks anything ("Couldn't check this time"). The result is stored on the card
// (compliance_status + compliance_notes = { v, hash, issues }) so the drawer can tell whether the
// text changed since the last check. Quotes are kept only if they're really in the draft, and a
// small code list of red flags always runs too (ai-logic.ts healthRedFlags).
// Who can call it: team only (verify_jwt → withSupabase → is_team()). Writes go through the
// caller's RLS (calendar_cards is team-editable).

import {
  CLAIMS_SCHEMA,
  parseClaimsInput,
  textHash,
  todayContext,
  validateClaims,
} from "../_shared/ai-logic.ts";
import { claimsSystem, claimsUser, visualCheckSystem } from "../_shared/ai-prompts.ts";
import { aiFailure, groqJson, loadClientContext } from "../_shared/ai-server.ts";
import { anyCheck } from "../_shared/client-context.ts";
import {
  json,
  readJson,
  requireTeam,
  type SupabaseClient,
  userIdOf,
  withSupabase,
} from "../_shared/server.ts";
import { isUuid } from "../_shared/ai-logic.ts";
import {
  brandVoice,
  needsModel,
  validateVisualCheck,
  VISUAL_CHECK_SCHEMA,
  type VisualChecks,
  visualDraft,
  type VisualSpecLike,
  voiceIsSet,
} from "../_shared/visual-check-logic.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const body = await readJson(req);
    if (body.visualId !== undefined) {
      if (!isUuid(body.visualId)) return json({ error: "bad_visual" }, 400);
      return checkVisual(ctx, body.visualId as string);
    }
    const input = parseClaimsInput(body);
    if ("error" in input) return json(input, 400);

    const { data: card } = await ctx.supabase
      .from("calendar_cards")
      .select("id, client_id")
      .eq("id", input.cardId)
      .maybeSingle();
    if (!card) return json({ error: "no_card" }, 404);

    const clientId = (card as { client_id: string }).client_id;
    const client = await loadClientContext(ctx.supabase, clientId);
    // Slice 17e: nothing to check for this client (no regulated topics, no content rules) → clear,
    // without calling Groq. The browser doesn't ask in that case; this guards older tabs.
    if (!client || (!anyCheck(client.checks) && client.rules === 0)) {
      return json({
        status: "clear",
        issues: [],
        hash: textHash(input.draft),
        checkedAt: new Date().toISOString(),
        skipped: true,
      });
    }

    const result = await groqJson({
      admin: ctx.supabaseAdmin,
      fn: "check-claims",
      clientId,
      actor: userIdOf(ctx),
      system: claimsSystem({ today: todayContext().label, client: client.name, ctx: client }),
      user: claimsUser(input.draft),
      schema: CLAIMS_SCHEMA,
      maxTokens: 1200,
      validate: (raw) => validateClaims(raw, input.draft, { health: client.checks.health }),
    });
    if (!result.ok) return aiFailure(result);

    const hash = textHash(input.draft);
    const { status, issues } = result.value;
    const { error } = await ctx.supabase
      .from("calendar_cards")
      .update({
        compliance_status: status,
        compliance_notes: JSON.stringify({ v: 1, hash, issues }),
      })
      .eq("id", input.cardId);
    if (error) console.error(`check-claims: save failed (${error.code ?? "unknown"})`);

    return json({ status, issues, hash, checkedAt: new Date().toISOString() });
  }),
};

type Ctx = {
  supabase: SupabaseClient;
  supabaseAdmin: SupabaseClient;
  userClaims?: { id?: unknown } | null;
  jwtClaims?: { sub?: unknown } | null;
};

/** Studio S3: both checks on a visual, saved on it. */
async function checkVisual(ctx: Ctx, visualId: string): Promise<Response> {
  const { data: visual } = await ctx.supabase
    .from("visuals")
    .select("id, client_id, spec, card_id, origin_card_id")
    .eq("id", visualId)
    .maybeSingle();
  if (!visual) return json({ error: "no_visual" }, 404);
  const v = visual as {
    client_id: string;
    spec: VisualSpecLike;
    card_id: string | null;
    origin_card_id: string | null;
  };
  const cardId = v.card_id ?? v.origin_card_id;
  const [client, { data: brand }, { data: card }] = await Promise.all([
    loadClientContext(ctx.supabase, v.client_id),
    ctx.supabase.from("brands").select("voice").eq("client_id", v.client_id).maybeSingle(),
    cardId
      ? ctx.supabase.from("calendar_cards").select("caption").eq("id", cardId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!client) return json({ error: "no_client" }, 404);
  const draft = visualDraft(v.spec, (card as { caption?: string | null } | null)?.caption);
  if (!draft) return json({ error: "nothing_to_check" }, 400);
  const voice = brandVoice((brand as { voice?: unknown } | null)?.voice);
  const voiceSet = voiceIsSet(voice);
  const health = client.checks.health;
  const avoid = voice.avoid;

  let result = validateVisualCheck({}, draft, { health: false, avoid, voiceSet: false })!;
  if (needsModel({ voiceSet, health: anyCheck(client.checks), rules: client.rules })) {
    const ai = await groqJson({
      admin: ctx.supabaseAdmin,
      fn: "check-claims",
      label: "check-claims visual",
      clientId: v.client_id,
      actor: userIdOf(ctx),
      system: visualCheckSystem({
        today: todayContext().label,
        client: client.name,
        ctx: client,
        voice,
      }),
      user: claimsUser(draft),
      schema: VISUAL_CHECK_SCHEMA,
      maxTokens: 1200,
      validate: (raw) => validateVisualCheck(raw, draft, { health, avoid, voiceSet }),
    });
    if (!ai.ok) return aiFailure(ai);
    result = ai.value;
  }
  const checks: VisualChecks = {
    v: 1,
    hash: textHash(draft),
    voiceSet,
    voice: result.voice,
    health,
    claims: result.claims,
    checkedAt: new Date().toISOString(),
  };
  const { error } = await ctx.supabase.from("visuals").update({ checks }).eq("id", visualId);
  if (error) console.error(`check-claims: visual save failed (${error.code ?? "unknown"})`);
  return json(checks);
}
