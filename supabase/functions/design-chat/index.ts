// `design-chat` Edge Function: Design with Blip (2 Dec 2026, Figma 19m / 19n / M28d). Team only.
//
// POST { clientId, chatId?, message, size, platform, photo?: {bucket, path}, cardId?,
//        open?: { visualId, spec },   (spec = the open post's VisualSpec, as the app has it)
//        inspiration?: "data:image/jpeg;base64,…" }   (live test, 2 Dec: ≤ 768 px, read by the vision
//        model for its design only; never stored, never copied: only the description is kept)
//   200 { chatId, user, blip, scenesLeft }   user / blip = the saved studio_messages rows
//   400 { error: "bad_request" } · 404 { error: "not_found" } · 429 { error: "rate_limited", retryAfter }
//   502 { error: "ai_unavailable" | "ai_invalid" }
//
// One Groq call (~1K tokens: the brief is facts, not raw JSON), checked against the templates
// (design-chat-logic.ts), then, only when asked and allowed, one FLUX scene (Workers AI, ~173 of the free
// 10,000 units a day; never with words in it). Nothing is drawn here: the app turns the drafts into posts
// and saves Blip's changes itself (as the person, so versions say who). The chat and both messages are
// written only after Groq answered, so a rate-limited turn can simply be sent again.
import { isUuid } from "../_shared/ai-logic.ts";
import { VISION_MODEL } from "../_shared/brand-insights-logic.ts";
import { clientRules } from "../_shared/ai-prompts.ts";
import { aiFailure, groqJson, loadClientContext } from "../_shared/ai-server.ts";
import {
  type AssetRef,
  canMakeScene,
  openDraft,
  slideRef,
  wantsCarousel,
  wantsOneMore,
  wantsSingle,
  INSPIRATION_SCHEMA,
  INSPIRATION_TOKENS,
  type Inspiration,
  inspirationBrief,
  inspirationSystem,
  MAX_INSPIRATION_CHARS,
  validateInspiration,
  chatTitle,
  type Draft,
  type PostFacts,
  postFacts,
  resolvePhotos,
  SCENE_UNITS,
  scenePrompt,
  scenesLeft,
  TURN_SCHEMA,
  type Turn,
  turnSystem,
  turnUser,
  utcDayStart,
  validateTurn,
} from "../_shared/design-chat-logic.ts";
import { type DesignDna, dnaBriefShort } from "../_shared/design-dna-logic.ts";
import { sceneSafely } from "../_shared/logo-safe.ts";
import {
  json,
  readJson,
  recordUsage,
  requireTeam,
  type SupabaseClient,
  userIdOf,
  withSupabase,
} from "../_shared/server.ts";
import { fluxScene, sceneConfigured } from "../_shared/workers-ai.ts";

const SIZES = ["4:5", "1:1", "9:16", "doc"];
const PLATFORMS = ["instagram", "tiktok", "linkedin", "facebook", "x", "youtube"];
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function assetRef(v: unknown, clientId: string): AssetRef | null {
  const r = (v ?? {}) as Record<string, unknown>;
  const bucket = r.bucket === "brand-assets" || r.bucket === "client-logos" ? r.bucket : null;
  const path = typeof r.path === "string" && r.path.startsWith(`${clientId}/`) ? r.path : null;
  return bucket && path && path.length <= 300 ? { bucket, path } : null;
}

type OpenSpec = {
  size?: string;
  style?: string;
  bg?: string | null;
  slides?: {
    layout: string;
    headline: string;
    small?: string;
    number?: string;
    items?: string[];
    fact?: string;
    photo?: AssetRef | null;
  }[];
};

/** Today's scene units (UTC), from our own usage log. */
async function unitsToday(admin: SupabaseClient): Promise<number> {
  const { data } = await admin
    .from("usage_events")
    .select("units")
    .eq("kind", "scene")
    .gte("created_at", utcDayStart());
  return (data ?? []).reduce((n, r) => n + (Number((r as { units?: number }).units) || 0), 0);
}

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;
    const body = await readJson(req);
    const clientId = isUuid(body.clientId) ? (body.clientId as string) : null;
    const message = str(body.message, 1200);
    if (!clientId || !message) return json({ error: "bad_request" }, 400);
    const size = SIZES.includes(String(body.size)) ? String(body.size) : "4:5";
    const platform = PLATFORMS.includes(String(body.platform))
      ? String(body.platform)
      : "instagram";
    const actor = userIdOf(ctx);
    const admin = ctx.supabaseAdmin;
    const db = ctx.supabase; // as the caller (RLS)

    // The chat (an existing one must be this client's).
    let chatId = isUuid(body.chatId) ? (body.chatId as string) : null;
    if (chatId) {
      const { data } = await db
        .from("studio_chats")
        .select("id, client_id")
        .eq("id", chatId)
        .maybeSingle();
      if (!data || data.client_id !== clientId) return json({ error: "not_found" }, 404);
    }

    const open = body.open as { visualId?: unknown; spec?: OpenSpec } | undefined;
    const openId = open && isUuid(open.visualId) ? (open.visualId as string) : null;
    const openSpec = openId && open?.spec && Array.isArray(open.spec.slides) ? open.spec : null;
    const attached = assetRef(body.photo, clientId);

    const [client, { data: brand }, { data: photos }, history, used, card] = await Promise.all([
      loadClientContext(db, clientId),
      db
        .from("brands")
        .select("voice, pillars, palette, design_dna")
        .eq("client_id", clientId)
        .maybeSingle(),
      db
        .from("brand_assets")
        .select("bucket, path")
        .eq("client_id", clientId)
        .eq("kind", "photo")
        .order("position")
        .limit(12),
      chatId
        ? db
            .from("studio_messages")
            .select("role, body")
            .eq("chat_id", chatId)
            .order("created_at", { ascending: false })
            .limit(6)
        : Promise.resolve({ data: [] }),
      unitsToday(admin),
      isUuid(body.cardId)
        ? db
            .from("calendar_cards")
            .select("title, hook, format, platform")
            .eq("id", body.cardId as string)
            .eq("client_id", clientId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    if (!client) return json({ error: "bad_request" }, 400);

    const dna = (brand?.design_dna ?? null) as DesignDna | null;
    const voice = (brand?.voice ?? {}) as {
      description?: string;
      use?: string[];
      avoid?: string[];
    };
    const pillars = ((brand?.pillars ?? []) as { name: string }[]).map((p) => p.name).slice(0, 6);
    const palette = ((brand?.palette ?? []) as { role: string; hex: string }[]).map(
      (p) => `${p.hex} (${p.role})`,
    );
    const brief = [
      dna
        ? `Design DNA:\n${dnaBriefShort(dna)}`
        : "Design DNA: not written yet; keep it clean and simple.",
      `Colours: ${palette.join(", ") || "unknown"}.`,
      voice.description ? `Voice: ${voice.description.slice(0, 300)}` : "",
      voice.use?.length ? `Words they use: ${voice.use.slice(0, 10).join(", ")}.` : "",
      voice.avoid?.length ? `Never say: ${voice.avoid.slice(0, 10).join(", ")}.` : "",
      pillars.length ? `Pillars: ${pillars.join(", ")}.` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const brandRefs = ((photos ?? []) as AssetRef[]).map((p) => ({
      bucket: p.bucket,
      path: p.path,
    }));
    const scenesOn = sceneConfigured() && canMakeScene(used);
    const c = card as { title?: string; hook?: string | null; format?: string | null } | null;
    // Live test (3 Dec): a carousel is decided in code. Asked for in words (or the card is one), or the open
    // post is a carousel and they want more of it ("another option"), unless they ask for a single post.
    const openCount = openSpec?.slides?.length ?? 0;
    const carousel = wantsCarousel(message, c?.format) || (openCount > 1 && !wantsSingle(message));
    const one = carousel && openCount > 1 && wantsOneMore(message);
    const target = openSpec ? slideRef(message, openCount) : null;

    // An inspiration image: its design, read first (vision model; ~700 tokens in, ≤ 350 out).
    const image =
      typeof body.inspiration === "string" &&
      /^data:image\/(jpeg|png|webp);base64,/.test(body.inspiration) &&
      body.inspiration.length <= MAX_INSPIRATION_CHARS
        ? body.inspiration
        : null;
    let inspiration: Inspiration | null = null;
    if (image) {
      const seen = await groqJson<Inspiration>({
        admin,
        fn: "design-chat",
        label: "design-chat inspiration",
        clientId,
        actor,
        system: inspirationSystem(),
        user: "Describe this post's design.",
        schema: INSPIRATION_SCHEMA,
        maxTokens: INSPIRATION_TOKENS,
        model: VISION_MODEL,
        image,
        validate: validateInspiration,
      });
      if (!seen.ok) return aiFailure(seen);
      inspiration = seen.value;
    }

    const ai = await groqJson<Turn>({
      admin,
      fn: "design-chat",
      clientId,
      actor,
      system: turnSystem({
        client: client.name,
        rules: clientRules(client),
        scenes: scenesOn,
        carousel,
      }),
      user: turnUser({
        message,
        brief,
        open: openSpec
          ? postFacts({
              size: openSpec.size ?? size,
              style: (openSpec.style as PostFacts["style"]) ?? "light",
              bg: openSpec.bg ?? null,
              slides: (openSpec.slides ?? []).map((s) => ({
                layout: s.layout as PostFacts["slides"][number]["layout"],
                headline: s.headline,
                small: s.small,
                number: s.number,
                items: s.items,
                fact: s.fact,
                photo: !!s.photo,
              })),
            })
          : null,
        history: ((history.data ?? []) as { role: "user" | "blip"; body: string }[]).reverse(),
        card: c?.title ? `${c.title}${c.hook ? ` · hook: ${c.hook}` : ""}` : null,
        inspiration: inspiration ? inspirationBrief(inspiration) : null,
        attached: !!attached,
        brandPhotos: brandRefs.length,
        size,
        platform,
      }),
      schema: TURN_SCHEMA,
      maxTokens: 2000,
      validate: (raw) =>
        validateTurn(raw, {
          hasOpen: !!openSpec,
          photos: { attached: !!attached, brand: brandRefs.length > 0 },
          scenes: scenesOn,
          palette: (brand?.palette ?? []) as { role: string; hex: string }[],
          inspiration,
          carousel,
          one,
          open: openSpec ? openDraft(openSpec) : null,
          target,
        }),
    });
    if (!ai.ok) return aiFailure(ai);
    const turn = ai.value;

    // A scene, only when Blip used one and the day's allowance allows it.
    let scene: AssetRef | null = null;
    let sceneNote = "";
    if (turn.scene && scenesOn) {
      const image = await fluxScene(
        scenePrompt(turn.scene, {
          recipe: dna?.imageStyle.recipe,
          lighting: dna?.imageStyle.lighting,
          palette: ((brand?.palette ?? []) as { hex: string }[]).map((p) => p.hex),
        }),
      );
      const jpeg = image ? await sceneSafely(image) : null;
      if (jpeg) {
        const path = `${clientId}/scene-${crypto.randomUUID()}.jpg`;
        const { error } = await admin.storage
          .from("brand-assets")
          .upload(path, jpeg.bytes, { contentType: "image/jpeg", upsert: false });
        if (!error) {
          await admin.from("brand_assets").insert({
            client_id: clientId,
            kind: "scene",
            source: "ai",
            bucket: "brand-assets",
            path,
            width: jpeg.width,
            height: jpeg.height,
            bytes: jpeg.bytes.byteLength,
            alt: turn.scene.slice(0, 250),
          });
          scene = { bucket: "brand-assets", path };
        }
      }
      if (image)
        await recordUsage(admin, {
          kind: "scene",
          units: SCENE_UNITS,
          fn: "design-chat",
          clientId,
          clientName: client.name,
          actor,
        });
      if (!scene)
        sceneNote = " The scene didn’t come out this time, so I used a brand photo instead.";
    } else if (turn.scene) {
      sceneNote =
        " No scenes left today (they reset at midnight UTC), so I used a brand photo instead.";
    }

    const keep = (openSpec?.slides ?? []).map((s) => assetRef(s.photo, clientId));
    const resolved = turn.posts.map((p: Draft, i) =>
      resolvePhotos(p, { attached, brand: brandRefs, scene, keep }, i),
    );

    // Saved only now (Groq answered): the chat, the person's message, Blip's answer.
    if (!chatId) {
      const { data, error } = await admin
        .from("studio_chats")
        .insert({
          client_id: clientId,
          title: chatTitle(message),
          platform,
          size,
          created_by: actor,
        })
        .select("id")
        .single();
      if (error || !data) throw new Error(`chat insert failed (${error?.code})`);
      chatId = data.id as string;
    } else {
      await admin.from("studio_chats").update({ platform, size }).eq("id", chatId);
    }
    const { data: user, error: userError } = await admin
      .from("studio_messages")
      .insert({
        chat_id: chatId,
        client_id: clientId,
        role: "user",
        body: message,
        photo: attached,
        inspiration,
        created_by: actor,
      })
      .select("*")
      .single();
    if (userError) throw new Error(`message insert failed (${userError.code})`);
    const edit = turn.mode === "edit" && openSpec && openId;
    const { data: blip, error: blipError } = await admin
      .from("studio_messages")
      .insert({
        chat_id: chatId,
        client_id: clientId,
        role: "blip",
        body: `${turn.reply}${sceneNote}`.slice(0, 2000),
        chips: turn.chips,
        options: turn.mode === "options" ? resolved : null,
        change: edit ? resolved[0] : null,
        visual_id: edit ? openId : null,
        before: edit ? openSpec : null,
        scene,
      })
      .select("*")
      .single();
    if (blipError) throw new Error(`message insert failed (${blipError.code})`);

    return json({
      chatId,
      user,
      blip,
      scenesLeft: scenesLeft(used + (scene ? SCENE_UNITS : 0)),
    });
  }),
};
