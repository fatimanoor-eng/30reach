// Shared Deno code for the AI functions (Slice 11): the Groq call and loading the saved pull.
// Pure logic lives in ai-logic.ts (tested); this file only does I/O.
//
// GROQ_API_KEY (and optionally GROQ_MODEL) come from Supabase secrets. The key is never returned or
// logged. Every Groq response's x-ratelimit-* headers are saved to usage_meters['groq'], and its
// token use is logged (Supabase → Edge Functions → Logs), never the prompt or the answer.

import {
  type AskInsight,
  type Followers,
  DEFAULT_GROQ_MODEL,
  type Format,
  GROQ_URL,
  groqErrorLog,
  type GroqMode,
  groqRequestBody,
  groqLimit,
  groqWaitMs,
  postsInView,
  ideaFromAnswer,
  type PullData,
  parseGroqJson,
  parseGroqMeter,
  type Platform,
  retryModeAfter,
  type SummaryBrand,
  type SummaryPost,
  tokenLog,
} from "./ai-logic.ts";
import { type ClientContext, contextFromRow, type ClientRow } from "./client-context.ts";
import { clientName, json, recordUsage, type SupabaseClient } from "./server.ts";
import { groqTokens } from "./usage.ts";

export const groqModel = () => Deno.env.get("GROQ_MODEL")?.trim() || DEFAULT_GROQ_MODEL;

export type AiFailure =
  | { ok: false; error: "rate_limited"; retryAfter: number; scope: "minute" | "day" }
  | { ok: false; error: "ai_invalid" | "ai_unavailable" | "not_configured" };
export type AiResult<T> = { ok: true; value: T } | AiFailure;

type JsonSchema = { name: string; schema: Record<string, unknown> };

async function saveMeter(admin: SupabaseClient, headers: Headers, model: string) {
  const meter = parseGroqMeter(headers, model);
  if (!meter) return;
  const { error } = await admin
    .from("usage_meters")
    .upsert({ key: "groq", value: meter, updated_at: new Date().toISOString() });
  if (error) console.error(`usage_meters groq write failed (${error.code ?? "unknown"})`);
}

/**
 * One JSON answer from Groq (strict schema), validated by `validate`. If the JSON is cut off,
 * invalid or fails validation, asks ONCE more (`validate` gets the attempt number, so the last try
 * can be a little more lenient). 429 → rate_limited (the browser decides about waiting).
 * Every HTTP error is logged with Groq's error body (groqErrorLog). One exception to "never retry a
 * 400": json_validate_failed (strict mode refused an answer, e.g. a missing key) is retried ONCE in
 * json_object mode, and `validate` fills missing keys with safe defaults. Other errors aren't
 * retried: the same request would fail the same way.
 */
export async function groqJson<T>(o: {
  admin: SupabaseClient;
  fn: string;
  /** Log label when it differs from fn ("ask-blip light"). */
  label?: string;
  system: string;
  user: string;
  schema: JsonSchema;
  maxTokens: number;
  validate: (raw: unknown, attempt: number) => T | null;
  /** Usage tracking (Slice 17a): which client the tokens are for, and who asked. */
  clientId?: string | null;
  actor?: string | null;
  /** B4: another model than GROQ_MODEL (the vision model), and one image for it. */
  model?: string;
  image?: string;
}): Promise<AiResult<T>> {
  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) return { ok: false, error: "not_configured" };
  const model = o.model ?? groqModel();
  let mode: GroqMode = "strict";
  let name: string | null | undefined;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const label = `${o.label ?? o.fn}${mode === "json_object" ? " (json_object)" : ""}`;
    let res: Response;
    try {
      res = await fetch(GROQ_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(
          groqRequestBody({
            model,
            system: o.system,
            user: o.user,
            schema: o.schema,
            maxTokens: o.maxTokens,
            mode,
            image: o.image,
          }),
        ),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (err) {
      console.error(`${o.fn}: Groq request failed (${(err as Error).name})`);
      return { ok: false, error: "ai_unavailable" };
    }

    // The Usage meter follows the main model; another model's limits would replace it.
    if (!o.model) await saveMeter(o.admin, res.headers, model);

    if (res.status === 429) {
      // #16: per minute or per day (the body says which); the wait comes with it.
      const text = await res.text().catch(() => "");
      return { ok: false, error: "rate_limited", ...groqLimit(res.headers, text) };
    }
    if (!res.ok) {
      // Only a strict json_validate_failed gets one json_object retry; anything else would fail again.
      const text = await res.text().catch(() => "");
      console.error(`${groqErrorLog(label, res.status, text)} (attempt ${attempt})`);
      const next = retryModeAfter(res.status, text, attempt, mode);
      if (!next) return { ok: false, error: "ai_unavailable" };
      mode = next;
      continue;
    }

    const body: unknown = await res.json().catch(() => null);
    console.log(`${tokenLog(label, body, res.headers)} (attempt ${attempt})`);
    if (name === undefined) name = await clientName(o.admin, o.clientId ?? null);
    await recordUsage(o.admin, {
      kind: "groq",
      clientId: o.clientId,
      clientName: name,
      tokens: groqTokens(body),
      fn: o.fn,
      actor: o.actor,
    });
    const value = o.validate(parseGroqJson(body), attempt);
    if (value !== null) return { ok: true, value };
    console.error(`${label}: invalid answer (attempt ${attempt})`);
  }
  return { ok: false, error: "ai_invalid" };
}

/**
 * Discovery fix (2 Dec): waits until Groq's per-minute token window has room for `need` tokens, from the meter
 * the last Groq answer saved (any function: the Add client profile call counts too). Waits at most `maxMs`;
 * returns how long it waited. Never throws.
 */
export async function waitForGroq(
  admin: SupabaseClient,
  need: number,
  maxMs: number,
): Promise<number> {
  if (maxMs <= 0) return 0;
  try {
    const { data } = await admin
      .from("usage_meters")
      .select("value, updated_at")
      .eq("key", "groq")
      .maybeSingle();
    const meter = (data?.value ?? null) as {
      remaining_tokens?: number | null;
      reset_tokens?: string | null;
    } | null;
    const ms = groqWaitMs({
      remaining: meter?.remaining_tokens ?? null,
      resetTokens: meter?.reset_tokens ?? null,
      savedAt: data?.updated_at ? Date.parse(data.updated_at) : 0,
      now: Date.now(),
      need,
      max: maxMs,
    });
    if (ms > 0) await new Promise((r) => setTimeout(r, ms));
    return ms;
  } catch {
    return 0;
  }
}

/** AiFailure → HTTP. 429 keeps Groq's wait time so the UI can say "try again in a minute". */
export function aiFailure(f: AiFailure): Response {
  if (f.error === "rate_limited")
    return json({ error: "rate_limited", retryAfter: f.retryAfter, scope: f.scope }, 429);
  if (f.error === "not_configured") return json({ error: "not_configured" }, 500);
  return json({ error: f.error }, 502);
}

// ───────────────────────────────────────────── the saved pull
const POST_COLUMNS =
  "id, competitor_id, platform, external_id, url, posted_at, format, caption, hashtags, likes, comments, views, shares, counts_hidden";

export type LoadedPull =
  | { ok: true; data: PullData; posts: Map<string, SummaryPost & { url: string }> }
  | { ok: false; error: "no_client" | "no_pull" | "load_failed" };

/**
 * The latest good real pull (+ the one before it, for "what changed"), read AS THE CALLER (RLS).
 * Hidden rows and test pulls are left out, like the dashboards.
 */
export async function loadPull(
  db: SupabaseClient,
  clientId: string,
  /**
   * `self` (self-audit, 2 Dec): keep the client's own accounts ("You") for Ask Blip's "how are we doing
   * vs Hims?". Off everywhere else: hooks, captions and Plan learn from what works for COMPETITORS.
   */
  opts: { previous: boolean; self?: boolean; days?: number },
): Promise<LoadedPull> {
  const [{ data: client }, { data: pulls, error: pullsError }] = await Promise.all([
    db.from("clients").select("name").eq("id", clientId).maybeSingle(),
    db
      .from("pulls")
      .select("id, started_at, carried, window_days")
      .eq("client_id", clientId)
      .eq("is_test", false)
      .in("status", ["done", "partial"])
      .order("started_at", { ascending: false })
      .limit(opts.previous ? 2 : 1),
  ]);
  if (!client) return { ok: false, error: "no_client" };
  if (pullsError) return { ok: false, error: "load_failed" };
  if (!pulls?.length) return { ok: false, error: "no_pull" };

  const [latest, prev] = pulls as {
    id: string;
    started_at: string;
    carried?: Partial<Record<Platform, string>> | null;
    window_days?: number | null;
  }[];
  // 90-day range (3 Dec): 90 only when asked for AND the pull read that far; everything else stays at 30.
  const days = Math.min(opts.days ?? 30, latest.window_days ?? 30) >= 90 ? 90 : 30;
  const prevDays = Math.min(days, prev?.window_days ?? 30);
  const [brands, posts, prevPosts, tasks] = await Promise.all([
    db
      .from("competitors")
      .select("id, name, short_name, aliases, is_self")
      .eq("client_id", clientId),
    db.from("posts").select(POST_COLUMNS).eq("pull_id", latest.id).eq("hidden", false),
    prev
      ? db.from("posts").select(POST_COLUMNS).eq("pull_id", prev.id).eq("hidden", false)
      : Promise.resolve({ data: [], error: null }),
    // Both pulls' follower readings (Smart Blip round 1): growth since the previous pull.
    db
      .from("pull_tasks")
      .select("pull_id, competitor_id, platform, followers, error_code, status")
      .in("pull_id", prev ? [latest.id, prev.id] : [latest.id]),
  ]);
  if (brands.error || posts.error || prevPosts.error || tasks.error) {
    return { ok: false, error: "load_failed" };
  }
  const allBrands = (brands.data ?? []) as SummaryBrand[];
  const selfId = opts.self ? null : (allBrands.find((b) => b.is_self)?.id ?? null);
  const keep = <T extends { competitor_id: string }>(list: readonly T[]) =>
    selfId ? list.filter((r) => r.competitor_id !== selfId) : [...list];
  // Polish #20: the same window as the pages (and YouTube's 30-day limit), so the counts agree.
  const rows = keep(postsInView((posts.data ?? []) as SummaryPost[], latest, Date.now(), days));
  const readings = keep((tasks.data ?? []) as (Followers & { pull_id: string })[]);
  return {
    ok: true,
    data: {
      clientName: (client as { name: string }).name,
      brands: selfId ? allBrands.filter((b) => b.id !== selfId) : allBrands,
      ...(opts.self ? { selfAudit: true } : {}),
      pull: { id: latest.id, started_at: latest.started_at, carried: latest.carried },
      windowDays: days,
      posts: rows,
      followers: readings.filter((t) => t.pull_id === latest.id),
      previousFollowers: readings.filter((t) => prev && t.pull_id === prev.id),
      previous: prev
        ? {
            id: prev.id,
            started_at: prev.started_at,
            windowDays: prevDays,
            posts: keep(
              postsInView((prevPosts.data ?? []) as SummaryPost[], prev, Date.now(), prevDays),
            ),
          }
        : null,
    },
    posts: new Map(rows.map((p) => [p.id, p])),
  };
}

/**
 * The insight the browser gets (tested: every field the panel uses must be here; Round 1 shipped without
 * followUps, so the chips never changed).
 */
export function insightResponse(
  a: AskInsight,
  loaded: {
    data: { brands: { id: string; name: string }[]; pull: { id: string; started_at: string } };
    posts: Map<string, SummaryPost>;
  },
  client: string,
) {
  return {
    type: "insight" as const,
    lead: a.lead,
    points: a.points,
    forClient: a.forClient,
    idea: ideaFromAnswer(a.forClient, client),
    inData: a.inData,
    sources: a.postIds
      .map((id) => loaded.posts.get(id))
      .filter((p): p is SummaryPost => !!p)
      .map((p) => sourcePost(p, loaded.data.brands)),
    pull: { id: loaded.data.pull.id, startedAt: loaded.data.pull.started_at },
    followUps: a.followUps,
    ideas: a.ideas,
  };
}

/** What the browser needs to show a source link ("Hims · TikTok · 9 Nov · 212K views ↗"). */
export function sourcePost(p: SummaryPost, brands: { id: string; name: string }[]) {
  return {
    id: p.id,
    brand: brands.find((b) => b.id === p.competitor_id)?.name ?? "Unknown",
    platform: p.platform,
    format: p.format as Format | null,
    postedAt: p.posted_at,
    url: p.url,
    likes: p.likes,
    views: p.views,
  };
}

export const loadFailure = (error: "no_client" | "no_pull" | "load_failed") =>
  json({ error }, error === "no_pull" ? 409 : error === "no_client" ? 404 : 500);

/**
 * What the AI functions know about the client (Slice 17e): its brief (description, industry, audience,
 * market, content rules) and the checks its regulated topics turn on. Read as the caller (RLS: team).
 * Null when there's no such client.
 */
export async function loadClientContext(
  db: SupabaseClient,
  clientId: string,
): Promise<ClientContext | null> {
  const { data } = await db
    .from("clients")
    .select(
      "name, short_name, aliases, description, industry, audience, country, language, regulated, audience_is_kids, content_rules",
    )
    .eq("id", clientId)
    .maybeSingle();
  return data ? contextFromRow(data as ClientRow) : null;
}
