// `make-options` Edge Function (Studio S2, Figma 19b / 19d): the words for a post's 4 options. Team only.
// One Groq call, 0 credits. Nothing is saved here: the browser builds the 4 options (layouts, styles, alt text
// in code) and saves the visual.
//
// POST { clientId, title, hook?, caption?, platform, format: post|carousel|story|document|cover }
//   200 { text: { pillar, headlines[2–4], small, label, number, points[] } }
//   400 { error: "bad_request" } · 429 { error: "rate_limited", retryAfter } · 502 { error: "ai_*" }

import { isUuid, todayContext } from "../_shared/ai-logic.ts";
import { clientRules } from "../_shared/ai-prompts.ts";
import { aiFailure, groqJson, loadClientContext } from "../_shared/ai-server.ts";
import {
  OPTIONS_SCHEMA,
  optionsSystem,
  optionsUser,
  validateOptions,
} from "../_shared/options-logic.ts";
import { json, readJson, requireTeam, userIdOf, withSupabase } from "../_shared/server.ts";

const FORMATS = ["post", "carousel", "story", "document", "cover"] as const;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;
    const body = await readJson(req);
    const clientId = isUuid(body.clientId) ? (body.clientId as string) : null;
    const title = str(body.title, 200);
    const format = FORMATS.find((f) => f === body.format);
    if (!clientId || !title || !format) return json({ error: "bad_request" }, 400);

    const [client, { data: brand }] = await Promise.all([
      loadClientContext(ctx.supabase, clientId),
      ctx.supabase.from("brands").select("voice, pillars").eq("client_id", clientId).maybeSingle(),
    ]);
    if (!client) return json({ error: "bad_request" }, 400);
    const voice = (brand?.voice ?? {}) as {
      description?: string;
      traits?: string[];
      use?: string[];
      avoid?: string[];
    };
    const pillars = ((brand?.pillars ?? []) as { name: string }[]).map((p) => p.name).slice(0, 6);
    const wantPoints = format === "carousel" || format === "document";

    const result = await groqJson({
      admin: ctx.supabaseAdmin,
      fn: "make-options",
      clientId,
      actor: userIdOf(ctx),
      system: optionsSystem({
        client: client.name,
        rules: clientRules(client),
        today: todayContext().label,
      }),
      user: optionsUser({
        client: client.name,
        title,
        hook: str(body.hook, 300),
        caption: str(body.caption, 1200),
        platform: str(body.platform, 20) || "instagram",
        format,
        voice: str(voice.description, 600),
        traits: (voice.traits ?? []).slice(0, 5),
        use: (voice.use ?? []).slice(0, 15),
        avoid: (voice.avoid ?? []).slice(0, 15),
        pillars,
      }),
      schema: OPTIONS_SCHEMA,
      maxTokens: 1800,
      validate: (raw) => validateOptions(raw, { pillars, wantPoints, avoid: voice.avoid ?? [] }),
    });
    if (!result.ok) return aiFailure(result);
    return json({ text: result.value });
  }),
};
