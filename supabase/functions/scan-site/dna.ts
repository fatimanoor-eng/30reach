// Design DNA (2 Dec 2026, item 6): POST { mode: "dna", clientId, shot? } → brands.design_dna. Free: a plain
// fetch of the homepage and up to 3 of its stylesheets (no Firecrawl), and one Groq call (the vision model
// when the browser sends `shot`, the top of the stored homepage screenshot as a JPEG data URL; else the text
// model). Called by the app when a brand scan finishes and by "Write Design DNA" on the Brand page.
//   200 { status: "ok", dna } · 400 { error: "no_website" | "bad_request" } · 409 { error: "not_set_up" }
//   429 { error: "rate_limited", retryAfter } · 502 { error: "ai_unavailable" | "ai_invalid" }
import { aiFailure, groqJson } from "../_shared/ai-server.ts";
import { isUuid } from "../_shared/ai-logic.ts";
import { VISION_MODEL } from "../_shared/brand-insights-logic.ts";
import {
  cssFacts,
  type CssFacts,
  DNA_SCHEMA,
  type DesignDna,
  dnaSystem,
  dnaUser,
  stylesheetUrls,
  validateDna,
} from "../_shared/design-dna-logic.ts";
import { deadline, homepageHtml } from "../_shared/logo-fetch.ts";
import { json, type SupabaseClient } from "../_shared/server.ts";
import { domainOf } from "../_shared/site-logic.ts";

/** The browser's crop of the screenshot (JPEG, ~800 × 1400): well under Groq's 4 MB data-URL limit. */
const MAX_SHOT_CHARS = 1_400_000;
const CSS_MAX = 300_000;

async function stylesheet(url: string): Promise<string> {
  const ctrl = new AbortController();
  const work = (async () => {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "text/css,*/*;q=0.1" },
    });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("css")) {
      await res.body?.cancel();
      return "";
    }
    return (await res.text()).slice(0, CSS_MAX);
  })();
  const css = await deadline(work, 6_000, "");
  ctrl.abort();
  return css;
}

/** The page's CSS facts, or null when the homepage won't load with a plain fetch (a bot wall). */
async function pageFacts(website: string): Promise<CssFacts | null> {
  const host = domainOf(website);
  if (!host) return null;
  const page = await homepageHtml(`https://${host}`);
  if (!page) return null;
  const sheets = await Promise.all(stylesheetUrls(page.html, page.url).map(stylesheet));
  return cssFacts(page.html, sheets);
}

export async function writeDesignDna(
  admin: SupabaseClient,
  body: Record<string, unknown>,
  actor: string | null,
): Promise<Response> {
  const clientId = isUuid(body.clientId) ? (body.clientId as string) : null;
  if (!clientId) return json({ error: "bad_request" }, 400);
  const shot =
    typeof body.shot === "string" &&
    /^data:image\/(jpeg|webp|png);base64,/.test(body.shot) &&
    body.shot.length <= MAX_SHOT_CHARS
      ? body.shot
      : undefined;

  const [{ data: client }, { data: brand }] = await Promise.all([
    admin.from("clients").select("website").eq("id", clientId).maybeSingle(),
    admin.from("brands").select("status, palette, fonts").eq("client_id", clientId).maybeSingle(),
  ]);
  if (!brand || brand.status === "none") return json({ error: "not_set_up" }, 409);
  const website = (client?.website as string | null) ?? null;
  if (!website && !shot) return json({ error: "no_website" }, 400);

  const t0 = Date.now();
  const facts = website ? await pageFacts(website) : null;
  const fonts = (brand.fonts ?? {}) as {
    heading?: { family?: string };
    body?: { family?: string };
  };
  const ai = await groqJson<DesignDna>({
    admin,
    fn: "scan-site",
    label: "scan-site dna",
    clientId,
    actor,
    system: dnaSystem(!!shot),
    user: dnaUser({
      palette: Array.isArray(brand.palette)
        ? (brand.palette as { hex: string; role?: string }[])
        : [],
      fonts: { heading: fonts.heading?.family, body: fonts.body?.family },
      facts,
    }),
    schema: DNA_SCHEMA,
    // Live check 2 Dec: the vision model allows 1,000 output tokens a minute (OTPM) on the free tier, and a
    // request asking for more is refused outright. A full answer measured ~700.
    maxTokens: shot ? 950 : 1400,
    ...(shot ? { model: VISION_MODEL, image: shot } : {}),
    validate: (raw) => validateDna(raw, { screenshot: !!shot, css: !!facts && facts.rules > 0 }),
  });
  console.log(
    JSON.stringify({
      fn: "scan-site",
      mode: "dna",
      ms: Date.now() - t0,
      shot: !!shot,
      cssRules: facts?.rules ?? 0,
      ok: ai.ok,
    }),
  );
  if (!ai.ok) return aiFailure(ai);

  const { error } = await admin
    .from("brands")
    .update({ design_dna: ai.value })
    .eq("client_id", clientId);
  if (error) throw new Error(`design_dna update failed (${error.code})`);
  return json({ status: "ok", dna: ai.value });
}
