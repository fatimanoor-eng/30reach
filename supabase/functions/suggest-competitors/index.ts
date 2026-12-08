// `suggest-competitors` Edge Function: Add client (Slice 17d; Discovery 2.0, 25 Nov 2026). Team only.
//
// POST { name, website, industry, description, country, queries: string[], scope: "local" | "national", scanId,
//        known?: string (fix 2 Dec: "Know any competitors already?": names or websites) }
//   200 { suggestions: Found[] (closest rivals, ≤ 10), big: Found[] ("Big in your space", ≤ 4, with
//         approximate Instagram followers), credits, searched: string[] }
//   400 { error: "bad_input" } · 409 { error: "low_credits", remaining } (< 14 left)
//   429 { error: "rate_limited", retryAfter } · 502 { error: "credits_unavailable" | "search_failed" }
//
// Searches (2 credits per 10 results; spike 25 Nov, INTEGRATIONS › Discovery 2.0):
//   1. queries[0]: the PRODUCT search (what it does, in plain words) → the closest rivals' own sites.
//   2. queries[1]: the CATEGORY search (lists; local: category + city) → big names, more rivals.
//   Groq sorts the results (rival / big, with a why) and proposes brands it knows; a proposal is kept
//   only when a search result names it.
//   3. National brands: the SECOND HOP, "{top rival} alternatives" → Semrush / Similarweb snippets name
//      competing domains; Groq names them (free). Audit 1 Dec: with no rival yet, "{client} alternatives".
//      Its snippets also count as proof for Groq's proposals.
//   4. Fewer than 8 rivals: list pages are read one by one (1 credit each, at most 3) until there are
//      enough; Groq lists their brands, and a proposal a page names is kept.
//   5. Big in your space: ONE search of their Instagram profiles reads approximate followers.
// National ≈ 8–11 credits here, local ≈ 6–9. A person ticks the ones to track (never added automatically).
// Fixes 2 Dec (discovery_runs #2): Groq's sort must label ≥ half the results (else one retry, then search
// order; an empty answer is never a success); Groq calls wait for room in the 8K tokens / minute window (from
// the saved meter, ≤ 45 s in all) instead of failing; a list article's own site is never a rival; competitors
// the team named come first (pre-ticked) and start the second hop ("{named} competitors", local too). Named
// ones whose site wasn't found come back in `unresolved` (Review says so).
// Every run is recorded in discovery_runs (searches, results, Groq's proposals kept or dropped, list pages
// tried, what came out), so an empty result can be explained.

import {
  assembleDiscovery,
  type CleanResult,
  corpusOf,
  DISCOVER_SCHEMA,
  discoverSystem,
  discoverUser,
  followerQuery,
  followersFromSnippets,
  type Found,
  genericWordsFor,
  hopDomains,
  HOP_SCHEMA,
  hopSystem,
  hopUser,
  LIST_PAGE_BELOW,
  listPageCandidates,
  MAX_RIVALS,
  hasBrands,
  type Known,
  matchKnown,
  parseKnown,
  proposalChecks,
  resultsForLog,
  validSort,
} from "../_shared/discovery-logic.ts";
import {
  baseDomain,
  blockerFor,
  isClientDomain,
  cleanResults,
  domainOf,
  isRetailClient,
  LISTICLE_SCHEMA,
  listicleBrands,
  listicleSystem,
  listicleUser,
  pageText,
  type SearchResult,
} from "../_shared/site-logic.ts";
import { knownCandidates, knownSiteMatch } from "../_shared/discovery-names.ts";
import { homepageProbe } from "../_shared/logo-fetch.ts";
import { groqJson, waitForGroq } from "../_shared/ai-server.ts";
import { estimateTokens, isUuid } from "../_shared/ai-logic.ts";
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

/** What this function can spend in the worst case (4 searches + 3 pages), plus a margin. */
const FLOOR = 14;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Waiting for Groq's per-minute window, in all, per run (Edge Functions stop at 150 s). */
const MAX_WAIT_MS = 45_000;

/** One step of the run, for discovery_runs.steps. */
type Step = { step: string; query?: string; url?: string; ok: boolean; note?: string };

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const body = await readJson(req);
    const name = str(body.name, 80);
    const industry = str(body.industry, 80);
    const description = str(body.description, 400);
    const country = /^[A-Z]{2}$/.test(str(body.country, 2)) ? str(body.country, 2) : "US";
    const clientDomain = domainOf(str(body.website, 200));
    const national = body.scope === "national";
    let queries = (Array.isArray(body.queries) ? body.queries : [])
      .map((q) => str(q, 120))
      .filter(Boolean)
      .slice(0, 2);
    if (!name) return json({ error: "bad_input" }, 400);
    if (queries.length === 0) queries = [[industry || name, "brands"].join(" ")];
    let known: Known[] = parseKnown(body.known, clientDomain);

    const admin = ctx.supabaseAdmin;
    const actor = userIdOf(ctx);
    const scanId = isUuid(body.scanId) ? body.scanId : null; // Slice 17f: claimed by the new client
    const credits = await fetchCreditUsage();
    if (!credits) return json({ error: "credits_unavailable" }, 502);
    await saveCreditsCache(admin, credits);
    if (credits.remaining < FLOOR)
      return json({ error: "low_credits", remaining: credits.remaining }, 409);

    // Audit 1 Dec: grocers and delivery apps aren't a drink brand's rivals (unless the client is one);
    // a name made only of the client's category words needs its domain in the results.
    const isBlocked = blockerFor(isRetailClient(industry));
    const generic = genericWordsFor([industry, description, ...queries]);

    let spent = 0;
    const searched: string[] = [];
    const steps: Step[] = [];
    const log = (n: number, requests = 1) =>
      recordUsage(admin, {
        kind: "competitor_search",
        credits: n,
        requests,
        fn: "suggest-competitors",
        refId: scanId,
        actor,
      });
    /** One search (2 credits when it answers). Null when it fails; rate limits go up to the caller. */
    /**
     * One Groq call, paced: waits for room in the per-minute window first (from the saved meter), and if Groq
     * still says "slow down", waits and asks once more. All waiting together stays under MAX_WAIT_MS.
     */
    let waited = 0;
    async function ask<T>(o: Parameters<typeof groqJson<T>>[0]) {
      const need = estimateTokens(o.system, o.user, o.maxTokens);
      waited += await waitForGroq(admin, need, MAX_WAIT_MS - waited);
      let r = await groqJson<T>(o);
      if (!r.ok && r.error === "rate_limited") {
        const ms = Math.min(r.retryAfter * 1000 + 250, MAX_WAIT_MS - waited);
        if (ms > 0 && r.retryAfter * 1000 <= MAX_WAIT_MS - waited) {
          await new Promise((res) => setTimeout(res, ms));
          waited += ms;
          r = await groqJson<T>(o);
        }
      }
      return r;
    }

    async function search(q: string, step: string): Promise<SearchResult[] | null> {
      const r = await searchWeb(q, { limit: 10, country });
      searched.push(q);
      steps.push({ step, query: q, ok: !!r, ...(r ? { note: `${r.length} results` } : {}) });
      if (r) {
        spent += 2;
        await log(2);
      }
      return r;
    }

    // What the run record keeps (filled in as it goes).
    let results: CleanResult[] = [];
    let sort: unknown = null;
    let corpus = "";
    let rivals: Found[] = [];
    let bigOut: Found[] = [];
    const saveRun = async (status: "ok" | "empty" | "failed" | "rate_limited", error?: string) => {
      try {
        const { error: e } = await admin.from("discovery_runs").insert({
          scan_id: scanId,
          actor,
          client_name: name,
          website: clientDomain,
          scope: national ? "national" : "local",
          country,
          status,
          error: error ?? null,
          searched,
          steps,
          results: resultsForLog(results, sort),
          proposals: proposalChecks(sort, corpus, generic),
          rivals: rivals.map((r) => ({ name: r.name, domain: r.domain })),
          big: bigOut.map((r) => ({ name: r.name, domain: r.domain })),
          credits: spent,
        });
        if (e) console.error(`discovery_runs write failed (${e.code ?? "unknown"})`);
      } catch (err) {
        console.error(`discovery_runs write failed (${(err as Error).name})`);
      }
    };

    /**
     * Fix 8 Dec (a live test): a name the team typed → its own site, from the obvious domains first
     * (name.com, forname.com, getname.com, tryname.com; free plain fetches), checked against the site's own
     * name. Only the names still without a site are looked for in the search results later.
     */
    async function obviousSite(k: Known): Promise<Known> {
      if (k.domain) return k;
      for (const cand of knownCandidates(k.name)) {
        const page = await homepageProbe(`https://${cand}`).catch(() => null);
        const m = knownSiteMatch(k.name, cand, page);
        if (!m.ok) continue;
        // Where it ended up (fornorthwind.com → northwind.com) is the brand's site.
        const landed = page ? domainOf(page.url) : null;
        const domain = baseDomain(landed ?? cand);
        if (isClientDomain(domain, clientDomain)) return k;
        steps.push({ step: "known", url: cand, ok: true, note: `${k.raw} → ${domain}` });
        return { ...k, domain, name: m.siteName ?? k.name };
      }
      return k;
    }

    try {
      // 0. Names the team typed: their obvious domains (free), all at once.
      known = await Promise.all(known.map(obviousSite));

      // 1–2. Product + category searches.
      const found = await Promise.all(queries.map((q, i) => search(q, i ? "category" : "product")));
      const ok = found.filter((r): r is SearchResult[] => r !== null);
      if (ok.length === 0) {
        await saveRun("failed", "search_failed");
        return json({ error: "search_failed" }, 502);
      }
      const raw = ok.flat();
      results = cleanResults(raw, clientDomain, isBlocked).slice(0, 20);
      const client = { name, domain: clientDomain, description, industry, country };

      const sorted = await ask({
        admin,
        fn: "suggest-competitors",
        actor,
        system: discoverSystem(),
        user: discoverUser(client, results),
        schema: DISCOVER_SCHEMA,
        maxTokens: 3000,
        // Fix 2 Dec: at least half the results labelled, or it isn't an answer (one retry, then search order).
        validate: (raw) => validSort(raw, results.length),
      });
      sort = sorted.ok ? sorted.value : null;
      steps.push({
        step: "sort",
        ok: sorted.ok,
        note: sorted.ok
          ? `labelled ${results.length} results`
          : `no usable answer (${sorted.error}); search order`,
      });
      const listHosts = new Set<string>();
      const extra: string[] = [];
      type Hop = Parameters<typeof assembleDiscovery>[0]["hop"];
      type ListBrand = {
        name: string;
        domain: string;
        about: string;
        country?: string;
        from?: string;
        fromSite?: string;
      };
      const pass = (hop: Hop, listBrands: ListBrand[] = []) => {
        corpus = corpusOf(raw, extra);
        return assembleDiscovery({
          results,
          // Groq down: unblocked results in search order are still a useful start.
          sort: sort ?? {
            results: results.map((_, i) => ({ i, kind: "competitor", group: "rival" })),
          },
          hop,
          proposals: sort,
          listBrands,
          known: known.filter((k): k is Known & { domain: string } => !!k.domain),
          exclude: listHosts,
          clientCountry: country,
          clientDomain,
          corpus,
          isBlocked,
          generic,
        });
      };
      let picked = pass(null);

      // 3. Second hop (national): the top rival's competitors, named by Semrush / Similarweb. With no rival
      //    yet (the Duolingo run), the client's own alternatives. Fix 2 Dec: a competitor the team named
      //    starts it ("{named} competitors"), for local clients too.
      let hop: Hop = null;
      let hopResults: CleanResult[] = [];
      known = matchKnown(known, results);
      const named = known[0];
      const top = picked.rivals[0];
      if (national || named) {
        const about = named?.name ?? top?.name ?? name;
        const hopRaw = await search(
          named ? `${about} competitors` : `${about} alternatives`,
          "hop",
        );
        if (hopRaw) {
          extra.push(corpusOf(hopRaw));
          hopResults = cleanResults(hopRaw, clientDomain, isBlocked);
          const alreadyFound = new Set([
            ...(clientDomain ? [clientDomain] : []),
            ...results.map((r) => r.domain),
            ...picked.rivals.map((r) => r.domain),
            ...picked.big.map((r) => r.domain),
          ]);
          const domains = hopDomains(hopResults, alreadyFound, isBlocked, clientDomain);
          if (domains.length) {
            const names = await ask({
              admin,
              fn: "suggest-competitors",
              label: "suggest-competitors hop",
              actor,
              system: hopSystem(),
              user: hopUser({ name, description, country }, domains.slice(0, 12)),
              schema: HOP_SCHEMA,
              maxTokens: 1200,
              validate: hasBrands,
            });
            hop = { rival: about, domains, names: names.ok ? names.value : null };
          }
          // Re-run either way: the hop's snippets can name Groq's proposals (and a named competitor's site).
          known = matchKnown(known, hopResults);
          picked = pass(hop);
        }
      }

      // 4. Still short: read list pages one by one (1 credit each, at most 3) until there are enough.
      const listBrands: ListBrand[] = [];
      for (const page of listPageCandidates({ results, sort, hopResults, clientDomain })) {
        if (picked.rivals.length >= LIST_PAGE_BELOW) break;
        const read = await scrapeSite(page.url, { branding: false, markdown: true }).catch(
          () => null,
        );
        if (!read) {
          steps.push({ step: "list_page", url: page.url, ok: false, note: "couldn’t be read" });
          continue;
        }
        spent += read.credits;
        await log(read.credits);
        // Fix 2 Dec: the page listing brands isn't one of them (a blog listed its own brand).
        listHosts.add(page.domain);
        const text = pageText(read.markdown, 7000);
        extra.push(text.toLowerCase());
        const brands = await ask({
          admin,
          fn: "suggest-competitors",
          label: "suggest-competitors listicle",
          actor,
          system: listicleSystem(),
          user: listicleUser(name, text),
          schema: LISTICLE_SCHEMA,
          maxTokens: 1500,
          validate: hasBrands,
        });
        const before = picked.rivals.length;
        if (brands.ok) {
          for (const b of listicleBrands(brands.value, listHosts, clientDomain, isBlocked)) {
            if (!listBrands.some((x) => x.domain === b.domain))
              listBrands.push({
                name: b.name,
                domain: b.domain,
                about: b.about,
                country: b.country,
                // Fix 2 Dec: the why names the list ("On “10 Best Deal Sites” · news-site.com").
                from: page.title
                  .split(/\s[|–—-]\s/)[0]
                  .trim()
                  .slice(0, 50),
                fromSite: baseDomain(page.domain),
              });
          }
        }
        // Re-run either way: the page's text can name Groq's proposals (and a named competitor's site).
        known = matchKnown(known, listBrands);
        picked = pass(hop, listBrands);
        steps.push({
          step: "list_page",
          url: page.url,
          ok: true,
          note: `${brands.ok ? "" : "Groq failed; "}+${picked.rivals.length - before} rivals`,
        });
      }

      // 5. Big in your space: approximate followers from one Instagram snippet search.
      let big = picked.big;
      const q = followerQuery(big);
      if (q) {
        const snippets = await search(q, "followers");
        if (snippets) {
          const counts = followersFromSnippets(snippets, big);
          big = big.map((b) => ({ ...b, followers: counts.get(b.domain) ?? null }));
        }
      }

      rivals = picked.rivals.slice(0, MAX_RIVALS);
      bigOut = big;
      if (waited)
        steps.push({
          step: "pace",
          ok: true,
          note: `waited ${Math.round(waited / 1000)} s for Groq`,
        });
      const unresolved = known.filter((k) => !k.domain).map((k) => k.raw);
      if (unresolved.length)
        steps.push({ step: "known", ok: false, note: `no site for ${unresolved.join(", ")}` });
      await saveRun(rivals.length || big.length ? "ok" : "empty");
      return json({ suggestions: rivals, big, credits: spent, searched, unresolved });
    } catch (e) {
      if (e instanceof FirecrawlRateLimited) {
        await saveRun("rate_limited");
        return json({ error: "rate_limited", retryAfter: e.retryAfter ?? 30, credits: spent }, 429);
      }
      await saveRun("failed", (e as Error).name);
      throw e;
    }
  }),
};
