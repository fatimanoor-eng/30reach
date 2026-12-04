// "Fetch logo again" (logo fix, 2 Dec 2026; Brand page and Client settings). Three tiers, cheapest first:
//   1. site      the homepage with a plain fetch (0 credits): its icon / og / header-logo tags and the usual
//                icon paths.
//   2. profile   no square icon of 128 px or more on the site (a 32 px favicon, a bot wall): the Instagram /
//                TikTok profile picture the brand scan kept (client-logos/{client}/profile-{platform}.png).
//                Without one, their wordmark on a padded square in the brand's background colour (4 Dec).
//   3. firecrawl only when the team presses "Try with Firecrawl" after 1–2 found nothing (body.firecrawl;
//                ~1 credit, logged to usage_events like any scan).
// Updates the client's mark (clients.logo_path) and adds the site's logos to the brand's logos where there's
// room (≤ 3; ones already there are skipped by their file hash). Old files are kept: posts made in Studio
// may still show them.
//
// Live fix (2 Dec): the first version waited on slow sites with only the fetch's abort signal and spun
// until the request failed. Every outside call now has a firm deadline (logo-fetch.ts `deadline`), the
// homepage read stops at 400 KB, and each step is logged with its time, so a failure says where it was.
import { isUuid } from "../_shared/ai-logic.ts";
import { sha256Hex } from "../_shared/brand-scan-logic.ts";
import {
  brandLogoFile,
  deadline,
  homepageHtml,
  measureCandidates,
  saveMark,
  saveWordmark,
} from "../_shared/logo-fetch.ts";
import {
  allCandidates,
  type Candidate,
  conventionalCandidates,
  type Found,
  htmlCandidates,
  pageCandidates,
  pickBrandLogos,
  squareBg,
  strongMarks,
} from "../_shared/logo-pick.ts";
import {
  FirecrawlRateLimited,
  json,
  recordUsage,
  scrapeSite,
  type SupabaseClient,
} from "../_shared/server.ts";
import { domainOf } from "../_shared/site-logic.ts";
import { creditsGate, MAX_LOGOS } from "./scan-io.ts";

/** What "Try with Firecrawl" costs (one page; the button says "~1 credit"). */
export const LOGO_SCRAPE_CREDITS = 1;
/** Where the brand scan keeps the client's profile pictures (scan-io `saveProfilePicture`). */
export const profilePicturePath = (clientId: string, platform: "instagram" | "tiktok") =>
  `${clientId}/profile-${platform}.png`;

export async function fetchLogoAgain(
  admin: SupabaseClient,
  body: Record<string, unknown>,
  actor: string | null,
): Promise<Response> {
  const t0 = Date.now();
  const steps: string[] = [];
  const step = (name: string) => steps.push(`${name}:${Date.now() - t0}ms`);
  const log = (extra: Record<string, unknown>) =>
    console.log(JSON.stringify({ fn: "scan-site", mode: "logo", steps, ...extra }));

  const clientId = isUuid(body.clientId) ? (body.clientId as string) : null;
  if (!clientId) return json({ error: "bad_request" }, 400);
  const paid = body.firecrawl === true;
  try {
    const { data: client } = await admin
      .from("clients")
      .select("id, website")
      .eq("id", clientId)
      .maybeSingle();
    if (!client) return json({ error: "not_found" }, 404);
    const host = client.website ? domainOf(client.website as string) : null;
    if (!host) return json({ error: "no_website" }, 400);
    const start = `https://${host}`;

    let found: Found[];
    let credits = 0;
    let source: "site" | "firecrawl" = "site";
    let pageRead = false;
    if (paid) {
      const gate = await creditsGate(admin, LOGO_SCRAPE_CREDITS + 1);
      if (gate) return gate;
      let page;
      try {
        page = await scrapeSite(start, { branding: true, markdown: false });
      } catch (e) {
        if (e instanceof FirecrawlRateLimited)
          return json({ error: "rate_limited", retryAfter: e.retryAfter ?? 30 }, 429);
        throw e;
      }
      step("firecrawl");
      if (page) {
        credits = page.credits;
        await recordUsage(admin, { kind: "scan", credits, fn: "scan-site", clientId, actor });
      }
      pageRead = !!page && !(page.statusCode && page.statusCode >= 400);
      source = "firecrawl";
      found = pageRead
        ? await deadline(measureCandidates(pageCandidates(page!, start), 12), 20_000, [])
        : [];
    } else {
      const page = await homepageHtml(start);
      step("homepage");
      pageRead = !!page;
      const base = page?.url ?? start;
      let origin = start;
      try {
        origin = new URL(base).origin;
      } catch {
        // keep the typed host
      }
      const favicon: Candidate = { url: `${origin}/favicon.ico`, kind: "icon", source: "icon" };
      found = await deadline(
        measureCandidates(
          allCandidates(htmlCandidates(page?.html ?? "", base), conventionalCandidates(base), [
            favicon,
          ]),
          12,
        ),
        20_000,
        [],
      );
    }
    step(`measured(${found.length})`);

    // The mark (avatar), 4 Dec: a square icon of at least 128 px (or an SVG) from the page; else the Instagram
    // (then TikTok) picture the brand scan kept; else their wordmark on a padded square in the brand's
    // background colour; else (last resort) the best small icon, as before.
    const base = `${clientId}/logo-${Date.now()}`;
    let markPath = await saveMark(admin, strongMarks(found), base);
    let from: "site" | "firecrawl" | "instagram" | "tiktok" | "wordmark" | null = markPath
      ? source
      : null;
    if (!markPath) {
      const kept = await keptProfilePicture(admin, clientId);
      if (kept) {
        markPath = kept.path;
        from = kept.platform;
      }
    }
    if (!markPath) {
      const colours = await brandColours(admin, clientId);
      markPath = await saveWordmark(admin, found, base, colours.bg, colours.text);
      if (markPath) from = "wordmark";
    }
    if (!markPath) {
      markPath = await saveMark(admin, found, base);
      if (markPath) from = source;
    }
    step("mark");
    if (markPath) {
      const { error } = await admin
        .from("clients")
        .update({ logo_path: markPath })
        .eq("id", clientId);
      if (error) throw new Error(`logo update failed (${error.code})`);
    }

    const { added, room } = await addBrandLogos(admin, clientId, found);
    step("logos");
    log({
      paid,
      page: pageRead,
      candidates: found.map((f) => `${f.source}:${f.type}:${f.width}x${f.height}`),
      mark: from,
      added,
    });
    const ok = !!markPath || added > 0;
    return json({
      status: ok ? "ok" : "not_found",
      mark: !!markPath,
      from,
      logos: added,
      full: room <= 0 && !added,
      credits,
      // Nothing free worked: the app offers "Try with Firecrawl · ~1 credit" (never run without a press).
      ...(ok || paid ? {} : { canScrape: true, scrapeCredits: LOGO_SCRAPE_CREDITS }),
    });
  } catch (e) {
    step("failed");
    log({ paid, error: (e as Error)?.message ?? String(e) });
    return json({ error: "failed", at: steps.at(-2) ?? "start" }, 500);
  }
}

/**
 * The brand's background and text colours (its palette's "bg" and "text"), for the wordmark square: the
 * background, or the text colour when the wordmark would barely show on it. White / none without a palette.
 */
async function brandColours(
  admin: SupabaseClient,
  clientId: string,
): Promise<{ bg: string; text: string | null }> {
  try {
    const { data } = await admin
      .from("brands")
      .select("palette")
      .eq("client_id", clientId)
      .maybeSingle();
    const palette = (data?.palette ?? []) as { role?: string; hex?: string }[];
    const text = palette.find((p) => p.role === "text")?.hex;
    return { bg: squareBg(palette.find((p) => p.role === "bg")?.hex), text: text ?? null };
  } catch {
    return { bg: squareBg(null), text: null };
  }
}

/** The profile picture the brand scan kept (Instagram first), or null. Never throws. */
async function keptProfilePicture(
  admin: SupabaseClient,
  clientId: string,
): Promise<{ path: string; platform: "instagram" | "tiktok" } | null> {
  try {
    const { data } = await admin.storage
      .from("client-logos")
      .list(clientId, { search: "profile-" });
    const names = new Set((data ?? []).map((f) => f.name));
    for (const platform of ["instagram", "tiktok"] as const) {
      const path = profilePicturePath(clientId, platform);
      if (names.has(path.slice(clientId.length + 1))) return { path, platform };
    }
  } catch {
    // no kept picture
  }
  return null;
}

/** The site's logos into brand_assets where there's room; skips files already there (same hash). */
async function addBrandLogos(admin: SupabaseClient, clientId: string, found: readonly Found[]) {
  const { data: known } = await admin
    .from("brand_assets")
    .select("hash")
    .eq("client_id", clientId)
    .eq("kind", "logo");
  const hashes = new Set((known ?? []).map((k) => k.hash as string));
  let room = MAX_LOGOS - (known?.length ?? 0);
  let added = 0;
  for (const f of pickBrandLogos(found, MAX_LOGOS)) {
    if (room <= 0) break;
    const file = brandLogoFile(f);
    if (!file) continue;
    const hash = await sha256Hex(file.bytes);
    if (hashes.has(hash)) continue;
    const path = `${clientId}/brand-${crypto.randomUUID()}.${file.ext}`;
    const { error } = await admin.storage
      .from("client-logos")
      .upload(path, file.bytes, { contentType: file.type, upsert: false });
    if (error) continue;
    const { error: rowError } = await admin.from("brand_assets").insert({
      client_id: clientId,
      kind: "logo",
      source: "website",
      bucket: "client-logos",
      path,
      bytes: file.bytes.byteLength,
      hash,
      position: (known?.length ?? 0) + added,
    });
    if (rowError) {
      await admin.storage.from("client-logos").remove([path]);
      continue;
    }
    hashes.add(hash);
    added++;
    room--;
  }
  return { added, room };
}
