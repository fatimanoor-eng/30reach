// `draft-comment` Edge Function: Blip's comment draft for a Community post (Slice 19e, Figma 21a).
// Prompt: AI_PROMPTS.md › "Community comment" (comment-logic.ts).
//
// POST { postId, mode?: "draft" | "rewrite" | "shorter" | "warmer" | "question", current? } →
//   200 { draft: { text, mode, at, by } }       (also saved on the post: community_posts.draft)
//   400 { error: "bad_post" | "bad_mode" | "nothing_to_change" } · 404 { error: "no_post" }
//   429 { error: "rate_limited", retryAfter, scope } · 502 { error: "ai_*" }
//
// Context: the post's text, the client's brief and rules, the brand's voice (Brand page), the platform's
// tone. Never salesy and no medical advice: the prompt asks, and the CODE checks every answer
// (validateComment); a failing answer gets one more try, then ai_invalid.
// Nothing is posted anywhere (rule 4): the person copies the text and comments themselves.
// Who can call it: team only (verify_jwt → withSupabase → is_team()). The post is read with the caller's RLS;
// the draft is written with the service role (the browser can't update community_posts).

import { todayContext } from "../_shared/ai-logic.ts";
import { aiFailure, groqJson, loadClientContext } from "../_shared/ai-server.ts";
import {
  COMMENT_SCHEMA,
  type CommentDraft,
  commentSystem,
  commentUser,
  parseDraftInput,
  validateComment,
} from "../_shared/comment-logic.ts";
import type { CommunityPlatform } from "../_shared/community-logic.ts";
import { brandVoice } from "../_shared/visual-check-logic.ts";
import { json, readJson, requireTeam, userIdOf, withSupabase } from "../_shared/server.ts";

const PLATFORM_NAME: Record<CommunityPlatform, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  reddit: "Reddit",
  x: "X",
};

type PostRow = {
  id: string;
  client_id: string;
  platform: CommunityPlatform;
  community: string | null;
  title: string;
  body: string;
};

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const input = parseDraftInput(await readJson(req));
    if ("error" in input) return json(input, 400);

    const { data: post } = await ctx.supabase
      .from("community_posts")
      .select("id, client_id, platform, community, title, body")
      .eq("id", input.postId)
      .maybeSingle();
    if (!post) return json({ error: "no_post" }, 404);
    const p = post as PostRow;

    const [client, { data: brand }, { data: names }] = await Promise.all([
      loadClientContext(ctx.supabase, p.client_id),
      ctx.supabase.from("brands").select("voice").eq("client_id", p.client_id).maybeSingle(),
      ctx.supabase
        .from("clients")
        .select("name, short_name, aliases")
        .eq("id", p.client_id)
        .maybeSingle(),
    ]);
    const n = (names ?? {}) as {
      name?: string;
      short_name?: string | null;
      aliases?: string[] | null;
    };
    const ownNames = [n.name, n.short_name, ...(n.aliases ?? [])].filter(
      (x): x is string => typeof x === "string" && x.trim().length > 0,
    );
    const health = client?.checks.health === true;
    const clientName = client?.name ?? "the client";

    const result = await groqJson({
      admin: ctx.supabaseAdmin,
      fn: "draft-comment",
      clientId: p.client_id,
      actor: userIdOf(ctx),
      system: commentSystem({
        client: clientName,
        platform: p.platform,
        mode: input.mode,
        today: todayContext().label,
        ctx: client ?? undefined,
        voice: brandVoice((brand as { voice?: unknown } | null)?.voice),
      }),
      user: commentUser({
        platform: p.platform,
        where:
          p.platform === "reddit" && p.community ? `r/${p.community}` : PLATFORM_NAME[p.platform],
        title: p.title,
        body: p.body,
        current: input.current,
      }),
      schema: COMMENT_SCHEMA,
      maxTokens: 600,
      validate: (raw) =>
        validateComment(raw, {
          platform: p.platform,
          mode: input.mode,
          current: input.current,
          names: ownNames,
          health,
        }),
    });
    if (!result.ok) return aiFailure(result);

    const draft: CommentDraft = {
      text: result.value,
      mode: input.mode,
      at: new Date().toISOString(),
      by: userIdOf(ctx),
    };
    const { error } = await ctx.supabaseAdmin
      .from("community_posts")
      .update({ draft })
      .eq("id", p.id);
    // The draft is still returned: saving it only spares a Groq call next time.
    if (error) console.error(`draft-comment: save failed (${error.code ?? "unknown"})`);
    return json({ draft });
  }),
};
