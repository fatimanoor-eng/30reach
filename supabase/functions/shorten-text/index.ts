// `shorten-text` Edge Function: versions for other platforms (S6, 4 Dec 2026, Figma 19l). Team only.
//
// POST { clientId, lines: [{ text, max }] }   (max = characters; ≤ 12 lines, ≤ 400 characters each)
//   200 { lines: (string | null)[] }   one per line, same order; null = keep the original (the person can edit it)
//   400 { error: "bad_request" | "bad_client" } · 404 { error: "no_client" }
//   429 { error: "rate_limited", retryAfter } · 502 { error: "ai_*" }
//
// Called only when a re-flowed version has a line that no longer fits at its smallest text size; most
// versions never call it (our renderer re-fits the text for free). One Groq call (~300 tokens) for every
// such line in one "Make N versions". Nothing is saved here: the app puts the lines into the new versions.

import { clientRules } from "../_shared/ai-prompts.ts";
import { aiFailure, groqJson, loadClientContext } from "../_shared/ai-server.ts";
import { json, readJson, requireTeam, userIdOf, withSupabase } from "../_shared/server.ts";
import {
  parseShortenInput,
  SHORTEN_SCHEMA,
  shortenSystem,
  shortenUser,
  validateShortened,
} from "../_shared/shorten-logic.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const input = parseShortenInput(await readJson(req));
    if ("error" in input) return json(input, 400);
    const client = await loadClientContext(ctx.supabase, input.clientId);
    if (!client) return json({ error: "no_client" }, 404);

    const result = await groqJson({
      admin: ctx.supabaseAdmin,
      fn: "shorten-text",
      clientId: input.clientId,
      actor: userIdOf(ctx),
      system: shortenSystem(client.name, clientRules(client)),
      user: shortenUser(input.lines),
      schema: SHORTEN_SCHEMA,
      maxTokens: 400 + input.lines.length * 60,
      validate: (raw) => validateShortened(raw, input.lines),
    });
    if (!result.ok) return aiFailure(result);
    return json({ lines: result.value });
  }),
};
