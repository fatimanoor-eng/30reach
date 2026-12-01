// `brand-insights` Edge Function (B4, Figma 18c): "Next to competitors" and pillar stats for one pull.
// Team only. 0 Firecrawl credits; 2 Groq calls at most, once per pull (the result is kept with the pull).
//
// The browser (it can decode WebP and draw) picks each brand's top posts, reads their colours and draws ONE
// contact sheet: a row per brand (the client's own photos first, then up to 8 competitors). Here:
//   1. vision (qwen/qwen3.8-27b, spike 1 Dec): the sheet → style words per row
//   2. text (GROQ_MODEL): competitors' top captions → the client's pillars, and Blip's note
//   3. code: each pillar's share of those top posts and the format that wins there
// Saved in pull_looks (deleted with the pull). Parts that fail are listed in `missing`; Try again (`only`)
// redoes just those. A row that already exists is returned as it is (two people opening the page).
//
// POST { clientId, pullId, sheet: data URL | null, rows: [{key: "client" | competitor id, colours, palette,
//        postIds}], captionPostIds: [...], only?: ["style" | "note" | "pillars"] }
//   200 { look } · 400 { error: "bad_request" } · 404 { error: "no_pull" } · 429 { error: "rate_limited", retryAfter }

import {
  coloursOk,
  hexOk,
  type LabelledPost,
  labelSystem,
  labelUser,
  LABEL_SCHEMA,
  type LookRow,
  MAX_CAPTIONS,
  MAX_ROWS,
  MAX_SHEET_BYTES,
  type Pillar,
  pillarStats,
  pillarsKey,
  sheetBytes,
  styleSystem,
  styleUser,
  STYLE_SCHEMA,
  validateLabels,
  validateStyles,
  VISION_MODEL,
  type Format,
} from "../_shared/brand-insights-logic.ts";
import { aiFailure, groqJson } from "../_shared/ai-server.ts";
import { isUuid } from "../_shared/ai-logic.ts";
import { json, readJson, requireTeam, userIdOf, withSupabase } from "../_shared/server.ts";

/** inSheet: this row has pictures on the contact sheet (rows without any are left off it). */
type RowIn = {
  key: string;
  colours: string;
  palette: string[];
  postIds: string[];
  inSheet: boolean;
};
type Part = "style" | "note" | "pillars";
type Look = {
  pull_id: string;
  client_id: string;
  brands: { key: string; name: string; palette: string[]; colours: string; style: string }[];
  note: string | null;
  pillars: unknown[];
  pillars_key: string;
  missing: Part[];
};

function parseRows(v: unknown): RowIn[] | null {
  if (!Array.isArray(v) || !v.length || v.length > MAX_ROWS) return null;
  const out: RowIn[] = [];
  for (const item of v) {
    const r = item as Record<string, unknown>;
    const key = r.key === "client" ? "client" : isUuid(r.key) ? (r.key as string) : null;
    const palette = Array.isArray(r.palette) ? r.palette.filter(hexOk).slice(0, 4) : [];
    const postIds = Array.isArray(r.postIds) ? r.postIds.filter(isUuid).slice(0, 6) : [];
    if (!key || !coloursOk(r.colours ?? "") || out.some((x) => x.key === key)) return null;
    out.push({
      key,
      colours: (r.colours as string) ?? "",
      palette,
      postIds: postIds as string[],
      inSheet: r.inSheet === true,
    });
  }
  return out;
}

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;
    const body = await readJson(req);
    const admin = ctx.supabaseAdmin;
    const actor = userIdOf(ctx);

    const clientId = isUuid(body.clientId) ? (body.clientId as string) : null;
    const pullId = isUuid(body.pullId) ? (body.pullId as string) : null;
    const rows = parseRows(body.rows);
    const captionIds = Array.isArray(body.captionPostIds)
      ? (body.captionPostIds.filter(isUuid).slice(0, MAX_CAPTIONS) as string[])
      : [];
    const only = Array.isArray(body.only)
      ? (body.only.filter((x) => ["style", "note", "pillars"].includes(x as string)) as Part[])
      : null;
    const bytes = body.sheet == null ? 0 : sheetBytes(body.sheet);
    if (!clientId || !pullId || !rows || bytes === null || bytes > MAX_SHEET_BYTES)
      return json({ error: "bad_request" }, 400);

    // The pull must be this client's, real, and finished.
    const { data: pull } = await admin
      .from("pulls")
      .select("id")
      .eq("id", pullId)
      .eq("client_id", clientId)
      .eq("is_test", false)
      .in("status", ["done", "partial"])
      .maybeSingle();
    if (!pull) return json({ error: "no_pull" }, 404);

    const { data: existing } = await admin
      .from("pull_looks")
      .select("*")
      .eq("pull_id", pullId)
      .maybeSingle<Look>();
    if (existing && !only) return json({ look: existing });

    // Names come from the database, never the browser.
    const [{ data: client }, { data: competitors }, { data: brand }, { data: posts }] =
      await Promise.all([
        admin.from("clients").select("name, short_name").eq("id", clientId).single(),
        admin.from("competitors").select("id, name, short_name").eq("client_id", clientId),
        admin.from("brands").select("pillars").eq("client_id", clientId).maybeSingle(),
        captionIds.length
          ? admin
              .from("posts")
              .select("id, competitor_id, caption, format, likes, comments, counts_hidden")
              .eq("pull_id", pullId)
              .in("id", captionIds)
          : Promise.resolve({ data: [] as never[] }),
      ]);
    const clientName =
      (client?.short_name as string | null)?.trim() || (client?.name as string) || "";
    const nameOf = (key: string) => {
      if (key === "client") return clientName;
      const c = (competitors ?? []).find((x) => x.id === key);
      return c ? (c.short_name as string | null)?.trim() || (c.name as string) : null;
    };
    if (rows.some((r) => !nameOf(r.key))) return json({ error: "bad_request" }, 400);
    const pillars = ((brand?.pillars ?? []) as Pillar[]).slice(0, 6);

    const want = (p: Part) => !only || only.includes(p);
    const missing = new Set<Part>(existing?.missing ?? []);
    let failure: Parameters<typeof aiFailure>[0] | null = null;

    // 1. Style words from the sheet (one image, ~1K tokens).
    let styles = rows.map((r) => existing?.brands.find((b) => b.key === r.key)?.style ?? "");
    const sheetRows = rows.map((r, i) => (r.inSheet ? i : -1)).filter((i) => i >= 0);
    if (want("style") && body.sheet && sheetRows.length) {
      const vision = await groqJson({
        admin,
        fn: "brand-insights",
        label: "brand-insights style",
        model: VISION_MODEL,
        image: body.sheet as string,
        system: styleSystem(),
        user: styleUser(sheetRows.length),
        schema: STYLE_SCHEMA,
        maxTokens: 400,
        validate: (raw) => validateStyles(raw, sheetRows.length),
        clientId,
        actor,
      });
      if (vision.ok) {
        // Sheet row n → the nth row that has pictures.
        styles = rows.map((_, i) => {
          const n = sheetRows.indexOf(i);
          return n >= 0 ? vision.value[n] : "";
        });
        missing.delete("style");
      } else {
        missing.add("style");
        failure = vision;
      }
    }
    const looks: LookRow[] = rows.map((r, i) => ({
      name: nameOf(r.key)!,
      colours: r.colours,
      style: styles[i] ?? "",
      client: r.key === "client",
    }));

    // 2. Pillar labels + Blip's note (one text call).
    const captioned = (posts ?? []).filter((p) => (p.caption as string | null)?.trim());
    let note = existing?.note ?? null;
    let stats = existing?.pillars ?? [];
    if (want("note") || want("pillars")) {
      const text = await groqJson({
        admin,
        fn: "brand-insights",
        label: "brand-insights pillars",
        system: labelSystem(),
        user: labelUser(
          clientName,
          pillars,
          looks,
          captioned.map((p) => p.caption as string),
        ),
        schema: LABEL_SCHEMA,
        maxTokens: 3000,
        validate: (raw) =>
          validateLabels(
            raw,
            captioned.length,
            pillars.map((p) => p.id),
          ),
        clientId,
        actor,
      });
      if (text.ok) {
        note = text.value.note ?? note;
        if (pillars.length) {
          const labelled: LabelledPost[] = captioned
            .filter((p) => !p.counts_hidden)
            .map((p) => ({
              pillar: text.value.labels[captioned.indexOf(p)],
              format: (p.format as Format | null) ?? null,
              engagement: ((p.likes as number) ?? 0) + ((p.comments as number) ?? 0),
            }));
          stats = pillarStats(pillars, labelled);
        }
        missing.delete("note");
        missing.delete("pillars");
      } else {
        missing.add("note");
        if (pillars.length) missing.add("pillars");
        failure = text;
      }
    }

    // Nothing worked and nothing saved yet: say why (rate limit → try again in a minute).
    if (failure && !existing && !styles.some(Boolean) && !note) return aiFailure(failure);

    const look: Look = {
      pull_id: pullId,
      client_id: clientId,
      brands: rows.map((r, i) => ({
        key: r.key,
        name: looks[i].name,
        palette: r.palette,
        colours: r.colours,
        style: looks[i].style,
      })),
      note,
      pillars: stats,
      pillars_key: pillarsKey(pillars),
      missing: [...missing],
    };
    const { data: saved, error } = await admin
      .from("pull_looks")
      .upsert(
        { ...look, created_by: actor, updated_at: new Date().toISOString() },
        { onConflict: "pull_id" },
      )
      .select("*")
      .single();
    if (error) throw new Error(`pull_looks write failed (${error.code})`);
    return json({ look: saved });
  }),
};
