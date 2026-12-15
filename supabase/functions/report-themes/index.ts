// `report-themes` Edge Function: Blip's themes for the Community week report (Figma 25d section 3, "What people are
// saying"). Logic and prompt: _shared/report-logic.ts.
//
// POST { clientId, postIds: [the week's commented posts, the browser's local week] } →
//   200 { themes: [{ title, text, count }] }        (nothing is saved: the team edits them in the draft)
//   400 { error: "bad_client" | "bad_posts" | "no_posts" } · 404 { error: "no_posts" }
//   429 { error: "rate_limited", retryAfter, scope } · 502 { error: "ai_*" }
//
// Only commented posts of that client are read, with the caller's RLS (team only). Every answer is checked in code
// (validateThemes: no medical claims or advice, no links, no names, no selling); a failing answer gets one more
// try, then ai_invalid. Nothing reaches the client until someone freezes the report.

import { todayContext } from "../_shared/ai-logic.ts";
import { aiFailure, groqJson } from "../_shared/ai-server.ts";
import {
  parseThemesInput,
  THEME_LIMITS,
  type ThemePost,
  THEMES_SCHEMA,
  themesSystem,
  themesUser,
  validateThemes,
} from "../_shared/report-logic.ts";
import { json, readJson, requireTeam, userIdOf, withSupabase } from "../_shared/server.ts";

const PLATFORM_NAME: Record<string, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  reddit: "Reddit",
  x: "X",
};

type Row = {
  platform: string;
  community: string | null;
  title: string;
  body: string;
  comment_text: string | null;
  status_at: string | null;
};

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const input = parseThemesInput(await readJson(req));
    if ("error" in input) return json(input, 400);

    const [{ data: rows }, { data: client }] = await Promise.all([
      ctx.supabase
        .from("community_posts")
        .select("platform, community, title, body, comment_text, status_at")
        .eq("client_id", input.clientId)
        .eq("status", "commented")
        .in("id", input.postIds)
        .order("status_at", { ascending: false })
        .limit(THEME_LIMITS.posts),
      ctx.supabase.from("clients").select("name").eq("id", input.clientId).maybeSingle(),
    ]);
    const list = (rows ?? []) as Row[];
    if (!list.length) return json({ error: "no_posts" }, 404);

    const posts: ThemePost[] = list.map((p) => ({
      where:
        p.platform === "reddit" && p.community
          ? `r/${p.community}`
          : (PLATFORM_NAME[p.platform] ?? p.platform),
      text: [p.title, p.body].filter(Boolean).join("\n"),
      reply: p.comment_text ?? "",
    }));

    const result = await groqJson({
      admin: ctx.supabaseAdmin,
      fn: "report-themes",
      clientId: input.clientId,
      actor: userIdOf(ctx),
      system: themesSystem({
        client: (client as { name?: string } | null)?.name ?? "the client",
        today: todayContext().label,
      }),
      user: themesUser(posts),
      schema: THEMES_SCHEMA,
      maxTokens: 900,
      validate: (raw) => validateThemes(raw, posts.length),
    });
    if (!result.ok) return aiFailure(result);
    return json({ themes: result.value });
  }),
};
