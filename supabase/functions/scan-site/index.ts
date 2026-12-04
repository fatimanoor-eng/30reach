// `scan-site` Edge Function: Add client, Slice 17d (15b → 15c, M14 → M15). Team only.
//
// POST { url, mode: "client" }   → the client's own site: page + links + branding (1 credit), then a Groq
//                                  profile (free). The logo: the best square mark from the page (logo fix,
//                                  2 Dec: Firecrawl branding + the page's icon / og / header tags + the usual
//                                  icon paths; SVG kept, bitmaps → 256 px PNG) into client-logos/scans/….
//   200 { status: "ok", credits, website, name, description, country, language, industry, audience,
//         regulated[], audienceIsKids, healthMonths, rules[{id, rule, why, quote}], queries[], scope,
//         color, logoPath, logoUrl, accounts[{platform, handle, url}] }
//   200 { status: "unreadable", credits: 0 | 1, reason: "no_answer" | "error_page" }
// POST { url, mode: "accounts" } → a competitor's home page: its social accounts and a square mark, picked
//                                  the same way (1 credit).
//   200 { status: "ok", credits, name, accounts[], logoPath, logoUrl } · 200 { status: "unreadable", credits, reason }
// POST { name, mode: "find" }     → smart add by hand (Discovery 2.0): "{name} official site" (2 credits) →
//                                  the brand's own site → its accounts + logo (1). ≈ 3 credits.
//   200 { status: "ok", credits, name, website, accounts[], logoPath, logoUrl } · { status: "not_found", credits }
//   400 { error: "bad_url" } · 409 { error: "low_credits", remaining } (client: < 20 left; accounts: < 2; find: < 4)
//   429 { error: "rate_limited", retryAfter } · 502 { error: "credits_unavailable" }
//   409 { error: "site_taken", client: {id, slug, name, archived_at} } (client mode: another client uses it; free)
// POST { mode: "brand", clientId, step } → Find the brand (B2), one step at a time: see brand.ts.
// POST { mode: "logo", clientId, firecrawl? } → "Fetch logo again" (logo fix): see logo.ts. Free (site, then the
//                                  kept profile picture); firecrawl: true = one Firecrawl page (~1 credit).
//   200 { status: "ok", mark, from, logos, credits } · { status: "not_found", canScrape?, scrapeCredits? }
//   400 { error: "no_website" } · 500 { error: "failed", at }
// POST { mode: "dna", clientId, shot? } → Design DNA (item 6, 2 Dec): see dna.ts. Free (plain fetch + Groq). (the step it stopped in; also logged)
//
// Content rules must quote the page word for word (validateProfile drops the rest). Every credit is
// logged to usage_events (kind scan / competitor_search, client_id null until the client exists).

import {
  accountsFromLinks,
  brandColor,
  brandName,
  domainOf,
  PROFILE_SCHEMA,
  profileSystem,
  profileUser,
  sitePage,
  type SiteProfile,
  validateProfile,
} from "../_shared/site-logic.ts";
import { domainStem, looksLikeBrandSite, normName } from "../_shared/discovery-logic.ts";
// Never import logo-image.ts directly (26 Nov outage): logo-safe loads it lazily and cannot throw.
import { signedLogoUrlSafely } from "../_shared/logo-safe.ts";
import { pageCandidates, squareBg, strongMarks } from "../_shared/logo-pick.ts";
import { measureCandidates, saveMark, saveWordmark } from "../_shared/logo-fetch.ts";
import { fetchLogoAgain } from "./logo.ts";
import { writeDesignDna } from "./dna.ts";
import { cleanResults, isNotCompetitor } from "../_shared/site-logic.ts";
import { groqJson } from "../_shared/ai-server.ts";
import { brandScan } from "./brand.ts";
import { isUuid } from "../_shared/ai-logic.ts";
import {
  userIdOf,
  fetchCreditUsage,
  FirecrawlRateLimited,
  json,
  readJson,
  recordUsage,
  requireTeam,
  saveCreditsCache,
  scrapeSite,
  searchWeb,
  withSupabase,
} from "../_shared/server.ts";

/** https:// + host (no path) for a typed site; null when it isn't a web address. */
function siteUrl(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return null;
  const host = domainOf(input.trim());
  return host && host.includes(".") ? `https://${host}` : null;
}

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const body = await readJson(req);
    if (body.mode === "brand") return brandScan(ctx.supabaseAdmin, body, userIdOf(ctx));
    if (body.mode === "logo") return fetchLogoAgain(ctx.supabaseAdmin, body, userIdOf(ctx));
    if (body.mode === "dna") return writeDesignDna(ctx.supabaseAdmin, body, userIdOf(ctx));
    const mode = body.mode === "accounts" ? "accounts" : body.mode === "find" ? "find" : "client";
    const findName = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
    // Accounts mode (27 Nov): the competitor's name, to check the page is really theirs.
    const brand = typeof body.brand === "string" ? body.brand.trim().slice(0, 80) : findName;
    let url = siteUrl(body.url);
    if (mode === "find" ? !findName : !url) return json({ error: "bad_url" }, 400);
    const admin = ctx.supabaseAdmin;
    const actor = userIdOf(ctx);
    // One id per Add client run (Slice 17f): creating the client claims these usage rows.
    const scanId = isUuid(body.scanId) ? body.scanId : null;

    // Duplicate clients (4 Dec 2026): a website another client already uses (archived ones too; not the Demo
    // client) is refused before any credits are spent. The database's unique rule refuses it at Create anyway.
    if (mode === "client") {
      const { data: owner, error: ownerError } = await admin.rpc("client_for_site", { p_url: url });
      if (ownerError) return json({ error: "failed", at: "site_check" }, 500);
      const taken = (owner ?? [])[0];
      if (taken) return json({ error: "site_taken", client: taken }, 409);
    }

    // Never start blind: the whole Add client run needs ~15–18 credits (Discovery 2.0, so 20 to start);
    // one competitor page needs 1; finding a brand by name about 3.
    const credits = await fetchCreditUsage();
    if (!credits) return json({ error: "credits_unavailable" }, 502);
    await saveCreditsCache(admin, credits);
    const floor = mode === "client" ? 20 : mode === "find" ? 4 : 2;
    if (credits.remaining < floor) {
      return json({ error: "low_credits", remaining: credits.remaining }, 409);
    }

    let spent = 0;
    let page;
    try {
      if (mode === "find") {
        // The brand's own site: the first result that isn't a marketplace / social / news page and whose
        // domain or title carries the name ("Worth a Penny" → worthepenny.com); else the first site at all.
        const q = `${findName} official site`;
        const found = await searchWeb(q, { limit: 5 });
        if (found) {
          spent += 2;
          await recordUsage(admin, {
            kind: "competitor_search",
            credits: 2,
            fn: "scan-site",
            refId: scanId,
            actor,
          });
        }
        const sites = cleanResults(found ?? [], null).filter(
          (r) => !r.blocked && !isNotCompetitor(r.domain),
        );
        const want = normName(findName).replace(/ /g, "");
        const hit =
          sites.find((r) => {
            const stem = domainStem(r.domain);
            return (
              stem.includes(want.slice(0, 6)) || normName(r.title).replace(/ /g, "").includes(want)
            );
          }) ?? sites[0];
        if (!hit) return json({ status: "not_found", credits: spent });
        url = `https://${hit.domain}`;
      }
      page = await scrapeSite(url!, { branding: true, markdown: mode === "client" });
    } catch (e) {
      if (e instanceof FirecrawlRateLimited) {
        return json({ error: "rate_limited", retryAfter: e.retryAfter ?? 30 }, 429);
      }
      throw e;
    }
    if (!page) return json({ status: "unreadable", credits: spent, reason: "no_answer" });

    spent += page.credits;
    await recordUsage(admin, {
      kind: mode === "client" ? "scan" : "competitor_search",
      credits: page.credits,
      fn: "scan-site",
      refId: scanId,
      actor,
    });
    if (page.statusCode && page.statusCode >= 400) {
      return json({ status: "unreadable", credits: spent, reason: "error_page" });
    }
    const accounts = accountsFromLinks(page.links);
    if (mode !== "client") {
      // Not the brand's own page (a document host, a directory: the FAST-NUCES / Scribd case): its accounts
      // and logo belong to someone else, so none are kept ("No accounts found · add" in Review).
      const site = domainOf(url!) ?? "";
      const handles = accounts.map(
        (a) => a.handle ?? (a.url ?? "").split("/").filter(Boolean).pop() ?? "",
      );
      if (!looksLikeBrandSite(site, handles, brand)) {
        return json({
          status: "ok",
          credits: spent,
          accounts: [],
          logoPath: null,
          logoUrl: null,
          name: brand,
          notBrandSite: true,
        });
      }
      // Competitor: a small square logo from the same page (branding has no surcharge; 0 extra credits).
      const logoPath = await saveMark(
        admin,
        await measureCandidates(pageCandidates(page, url!)),
        `scans/c-${crypto.randomUUID()}`,
      );
      const meta = page.metadata;
      const title = typeof meta.title === "string" ? meta.title : "";
      return json({
        status: "ok",
        credits: spent,
        accounts,
        logoPath,
        logoUrl: await signedLogoUrlSafely(admin, logoPath),
        // The brand's name as its site gives it (a website typed in smart add has no name yet).
        name:
          mode === "find"
            ? findName
            : brandName({
                brandName:
                  typeof page.branding?.brandName === "string" ? page.branding.brandName : null,
                siteName: typeof meta.ogSiteName === "string" ? meta.ogSiteName : null,
                title,
                domain: domainOf(url!),
              }),
        ...(mode === "find"
          ? {
              website: url,
              about: title
                .split(/\s[|–—-]\s/)
                .slice(1)
                .join(" ")
                .slice(0, 60),
            }
          : {}),
      });
    }

    const meta = page.metadata;
    const branding = page.branding ?? {};
    const s = (v: unknown) => (typeof v === "string" ? v : null);
    const fallbackName = brandName({
      brandName: s(branding.brandName),
      siteName: s(meta.ogSiteName) ?? s(meta["og:site_name"]),
      title: s(meta.title) ?? s(meta.ogTitle),
      domain: domainOf(url!),
    });
    const text = sitePage({
      title: s(meta.title),
      description: s(meta.description),
      markdown: page.markdown,
    });

    const ai = await groqJson<SiteProfile>({
      admin,
      fn: "scan-site",
      actor,
      system: profileSystem(),
      user: profileUser(url!, text),
      schema: PROFILE_SCHEMA,
      maxTokens: 2500,
      validate: (raw) => validateProfile(raw, text, fallbackName),
    });
    // Groq down → the scan still helps: name, description and accounts from the page, rest by hand.
    const profile: SiteProfile = ai.ok
      ? ai.value
      : {
          name: fallbackName,
          description: s(meta.description)?.slice(0, 400) ?? "",
          country: "US",
          language: (s(meta.language) ?? "en").slice(0, 2).toLowerCase(),
          industry: "",
          audience: "",
          regulated: [],
          audienceIsKids: false,
          healthMonths: false,
          rules: [],
          queries: [],
          scope: "local",
          shortName: "",
          aliases: [],
        };
    if (!profile.description) profile.description = s(meta.description)?.slice(0, 400) ?? "";

    // Logo fix (2 Dec): the best square mark from every source on the page (0 extra credits). 4 Dec: only a
    // square icon of 128 px or more (or an SVG); else their wordmark on a padded square of the site's
    // background colour; else the best small icon. (Fetch logo again also tries their Instagram picture.)
    const marks = await measureCandidates(pageCandidates(page, url!));
    const markBase = `scans/${crypto.randomUUID()}`;
    const siteBg = (branding.colors as Record<string, unknown> | undefined)?.background;
    const logoPath =
      (await saveMark(admin, strongMarks(marks), markBase)) ??
      (await saveWordmark(
        admin,
        marks,
        markBase,
        squareBg(typeof siteBg === "string" ? siteBg : null),
      )) ??
      (await saveMark(admin, marks, markBase));
    const logoUrl = logoPath
      ? ((await admin.storage.from("client-logos").createSignedUrl(logoPath, 3600)).data
          ?.signedUrl ?? null)
      : null;

    return json({
      status: "ok",
      credits: page.credits,
      website: url,
      ...profile,
      color: brandColor((branding.colors ?? null) as Record<string, unknown> | null),
      logoPath,
      logoUrl,
      accounts,
      profileFromAi: ai.ok,
    });
  }),
};
