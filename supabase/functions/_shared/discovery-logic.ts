// Discovery 2.0 (25 Nov 2026): who competes with a new client. Pure rules for `suggest-competitors`
// (tested in discovery-logic.test.ts with the spike results). No network here.
//
// The spike's lesson: brand-name searches ("X alternatives") don't work for young brands. What works is
//   1. a PRODUCT search (what it does, in plain words) → the closest rivals' own sites,
//   2. a CATEGORY search (lists of the category) → the big names in the space,
//   3. a SECOND HOP on the top rival ("{rival} alternatives") → Semrush / Similarweb competitor pages whose
//      snippets name competing domains (free "competing domains" data),
// plus Groq's own proposals, kept only when a search result names them (no invented brands).
import { parseFollowers } from "./pull-logic.ts";
import { domainOf, isClientDomain, isPublisher, type SearchResult } from "./site-logic.ts";
import {
  displayName,
  domainStem,
  isForeign,
  looksLikeHeadline,
  nameFromDomain,
  nameKey,
  normName,
  resultIsKnown,
} from "./discovery-names.ts";

export { domainStem, normName };

export type CleanResult = SearchResult & { domain: string; blocked: boolean };

export type Group = "rival" | "big";

/** One suggestion for Review: "Closest rivals" or "Big in your space". */
export type Found = {
  name: string;
  website: string;
  domain: string;
  /** What they sell, ≤ 6 words. */
  about: string;
  /** One line: why it's suggested. */
  why: string;
  group: Group;
  /** 27 Nov: what people call it ("ABCU"); "" when the name is already short. */
  shortName?: string;
  /** Its business model in a few words ("Coupon platform", "Retailer with coupons"), from Groq. */
  model?: string;
  /**
   * Same business model as the client (Groq; 26 Nov relevance fix): true = a confident like-for-like rival
   * (ranked first, may be pre-ticked); false = in the space but a different model (suggested, unticked);
   * missing = unknown (unticked).
   */
  sameModel?: boolean;
  /** Big in your space: Instagram followers read from one search's profile snippets (approximate). */
  followers?: { platform: "instagram"; handle: string; count: number } | null;
};

export const MAX_RIVALS = 10;
export const MAX_BIG = 4;
/** Fewer rivals than this after the searches and the hop → read one list page (1 credit). */
export const LIST_PAGE_BELOW = 8;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Does a domain stem or handle plausibly name this brand? (27 Nov, the Scribd case.) Its name joined
 * ("fastnuces"), a name word of 4+ letters, the initials (2+: "nust"), or the text inside the name (3+).
 */
export function resemblesName(text: string, name: string): boolean {
  const t = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  const words = normName(name).split(" ").filter(Boolean);
  if (!t || !words.length) return true; // nothing to judge
  const joined = words.join("");
  // "National University of Sciences and Technology" → "nust" (small words don't count).
  const initials = words
    .filter((w) => !/^(of|and|the|for|de|la|in|at|a|an)$/.test(w))
    .map((w) => w[0])
    .join("");
  return (
    (joined.length >= 2 && t.includes(joined)) ||
    words.some((w) => w.length >= 4 && t.includes(w)) ||
    (initials.length >= 2 && t.startsWith(initials)) ||
    (t.length >= 3 && joined.includes(t))
  );
}

/**
 * A competitor's page we read: is it really theirs? Not when neither its domain nor any account it links
 * resembles the brand's name (a document host, a directory). Then its accounts and logo are dropped.
 */
export function looksLikeBrandSite(
  domain: string,
  handles: readonly string[],
  name: string,
): boolean {
  if (!name.trim()) return true;
  return resemblesName(domainStem(domain), name) || handles.some((h) => resemblesName(h, name));
}

// ───────────────────────────────────────────── the second hop
/** Sites whose pages list a domain's competitors (their search snippets name them). */
const COMPETITOR_DATA =
  /(^|\.)(semrush|similarweb|siteslike|sitelike|similarsites|ahrefs|spyfu)\.[a-z.]+$/;

/** Domains written out in text: "worthepenny.com, valuecom.com and retailmenot.com". */
const DOMAIN_IN_TEXT =
  /\b((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|co|io|net|org|app|shop|store|us|ca|co\.uk|com\.au))\b/gi;

/**
 * The hop's search results → competing domains named in competitor-data snippets (Semrush, Similarweb…),
 * in the order they're named. Never the rival searched for, the client, or a domain already known.
 */
export function hopDomains(
  results: readonly CleanResult[],
  exclude: ReadonlySet<string>,
  isBlocked: (domain: string) => boolean,
  clientDomain: string | null = null,
): string[] {
  const out: string[] = [];
  for (const r of results) {
    if (!COMPETITOR_DATA.test(r.domain)) continue;
    const text = `${r.title} ${r.description}`.toLowerCase();
    for (const m of text.matchAll(DOMAIN_IN_TEXT)) {
      const d = domainOf(m[1]);
      if (!d || exclude.has(d) || out.includes(d) || COMPETITOR_DATA.test(d) || isBlocked(d))
        continue;
      if (isClientDomain(d, clientDomain)) continue;
      out.push(d);
    }
  }
  return out;
}

// ───────────────────────────────────────────── verification: a real search hit
/** Everything the searches returned, as one lower-case text (domains, URLs, titles, snippets). */
export function corpusOf(results: readonly SearchResult[], extra: readonly string[] = []): string {
  return [
    ...results.map((r) => `${domainOf(r.url) ?? ""} ${r.url} ${r.title} ${r.description}`),
    ...extra,
  ]
    .join("\n")
    .toLowerCase();
}

/** Words that never make a name distinctive on their own (plus the client's own category and place). */
const GENERIC_WORDS = new Set(
  "a an and the of for in at on by to co company group ltd limited inc llc plc uk us usa best top new online app apps official care clinic clinics centre center health healthcare medical practice services service solutions shop store stores studio studios brand brands drinks drink food foods coffee tea water family local city dental dentist dentists dentistry smile smiles teeth orthodontics hair salon beauty spa fitness gym learning language languages school schools academy".split(
    " ",
  ),
);

/** The client's category, description, search words and place → words that aren't brand-like. */
export function genericWordsFor(texts: readonly string[]): Set<string> {
  const out = new Set(GENERIC_WORDS);
  for (const t of texts) for (const w of normName(t).split(" ")) if (w) out.add(w);
  return out;
}

/**
 * A brand Groq proposes is kept only when a search result (or a page we read) names it: its domain, or its
 * name as whole words (names under 4 letters need the domain, so "Ro" can't match "pro").
 * Audit 1 Dec: a name made only of generic words ("Dental Care Leeds") needs its domain: the words alone
 * matched "Bupa Dental Care Leeds".
 */
export function namedInResults(
  brand: { name: string; domain: string | null },
  corpus: string,
  generic: ReadonlySet<string> = GENERIC_WORDS,
): boolean {
  if (brand.domain && corpus.includes(brand.domain)) return true;
  const n = normName(brand.name);
  if (n.replace(/ /g, "").length < 4) return false;
  const words = n.split(" ");
  if (words.every((w) => generic.has(w))) return false;
  const flat = ` ${corpus.replace(/[^a-z0-9]+/g, " ")} `;
  return flat.includes(` ${n} `) || flat.includes(` ${n.replace(/ /g, "")} `);
}

// ───────────────────────────────────────────── Groq's answers → suggestions
type Model = { model?: string; same_model?: boolean; short_name?: string; country?: string };
type SortItem = Model & {
  i: number;
  kind: string;
  name: string;
  about: string;
  why: string;
  group: string;
};
type Proposal = Model & {
  name: string;
  website: string;
  about: string;
  why: string;
  group: string;
};
type HopItem = Model & { domain: string; name: string; about: string; group: string };

/** Groq's model label + same-model flag → Found fields; the label leads the why ("Coupon platform · …"). */
function modelFields(x: Model | undefined, why: string) {
  const model = str(x?.model, 40);
  const sameModel = typeof x?.same_model === "boolean" ? x.same_model : undefined;
  const lead = model && !why.toLowerCase().startsWith(model.toLowerCase()) ? model : "";
  const shortName = typeof x?.short_name === "string" ? x.short_name.trim().slice(0, 24) : "";
  return {
    ...(shortName ? { shortName } : {}),
    why: [lead, why].filter(Boolean).join(" · ").slice(0, 120),
    ...(model ? { model } : {}),
    ...(sameModel !== undefined ? { sameModel } : {}),
  };
}

/** Same business model first, then unknown, then a different model; otherwise the order found. */
const modelRank = (f: Found) => (f.sameModel === true ? 0 : f.sameModel === undefined ? 1 : 2);
export function byBusinessModel<T extends Found>(list: readonly T[]): T[] {
  return list
    .map((f, i) => [f, i] as const)
    .sort(([a, i], [b, j]) => modelRank(a) - modelRank(b) || i - j)
    .map(([f]) => f);
}

const items = <T>(raw: unknown, key: string): T[] =>
  Array.isArray((raw as Record<string, unknown> | null)?.[key])
    ? ((raw as Record<string, unknown[]>)[key] as T[])
    : [];

const asGroup = (g: unknown): Group | null =>
  g === "rival" ? "rival" : g === "big" ? "big" : null;

/**
 * Assemble the two groups (pure: Groq's sorting, the hop's named domains + Groq's names for them, Groq's
 * own proposals, and any list-page brands come in as data):
 * - Closest rivals: competitor sites from the product search (search order), then the hop's domains,
 *   then verified proposals, then list-page brands. At most 10.
 * - Big in your space: what Groq marked "big" (competitor sites or verified proposals). At most 4, never a
 *   rival too.
 * One per domain, never the client's site, never blocked sites (marketplaces, social, news).
 */
export function assembleDiscovery(input: {
  results: readonly CleanResult[];
  sort: unknown;
  hop: { rival: string; domains: readonly string[]; names: unknown } | null;
  proposals: unknown;
  listBrands?: readonly {
    name: string;
    domain: string;
    about: string;
    from?: string;
    fromSite?: string;
    country?: string;
  }[];
  /** Fix 8 Dec: the client's country (ISO); brands from another country aren't suggested. */
  clientCountry?: string;
  /** Fix 2 Dec: competitors the team named in Add client, first and pre-ticked. */
  known?: readonly { name: string; domain: string }[];
  /** Fix 2 Dec: list articles' own sites (the page that lists brands isn't one of them). */
  exclude?: ReadonlySet<string>;
  clientDomain: string | null;
  corpus: string;
  isBlocked: (domain: string) => boolean;
  /** Words that don't make a proposal's name distinctive (see `genericWordsFor`). */
  generic?: ReadonlySet<string>;
}): { rivals: Found[]; big: Found[] } {
  const seen = new Set<string>(input.clientDomain ? [input.clientDomain] : []);
  // Fix 8 Dec: one brand once, whatever its domain (one came back twice: its own site and a wrong match).
  const seenNames = new Set<string>();
  const rivals: Found[] = [];
  const big: Found[] = [];
  const add = (
    f: Omit<Found, "website"> & { website?: string; country?: unknown },
    named = false,
  ) => {
    if (!f.domain || seen.has(f.domain)) return;
    if (!named && (input.isBlocked(f.domain) || input.exclude?.has(f.domain))) return;
    if (isClientDomain(f.domain, input.clientDomain)) return; // its own subdomains (audit 1 Dec)
    // Fix 8 Dec: no UK chains for a US client (a name the team typed is theirs to judge).
    if (!named && input.clientCountry && isForeign(input.clientCountry, f)) return;
    const list = f.group === "big" ? big : rivals;
    if (list.length >= (f.group === "big" ? MAX_BIG : MAX_RIVALS)) return;
    // Fix 2 Dec: the brand's name, not its page title (a name the team typed is kept, capitalised).
    // Fix 8 Dec: never an article's or a question's title ("Which Pill"): the domain's name instead.
    let name = named ? f.name : brandNameFrom(f.name || "", f.domain);
    if (!named && looksLikeHeadline(name)) name = nameFromDomain(f.domain);
    if (!name || looksLikeHeadline(name)) return;
    const key = nameKey(name);
    if (key && seenNames.has(key)) return;
    seen.add(f.domain);
    if (key) seenNames.add(key);
    const rest: Omit<typeof f, "country"> & { country?: unknown } = { ...f };
    delete rest.country; // Groq's country only decides; Review doesn't show it
    list.push({ ...rest, website: `https://${f.domain}`, name });
  };

  // 0. The ones the team named (Add client, fix 2 Dec): always first, ticked.
  for (const k of input.known ?? [])
    add(
      {
        name: k.name,
        domain: k.domain,
        about: "",
        why: "You named them",
        group: "rival",
        sameModel: true,
      },
      true,
    );

  // 1. Competitor sites among the search results.
  const byIndex = new Map(items<SortItem>(input.sort, "results").map((x) => [Number(x.i), x]));
  input.results.forEach((r, i) => {
    const x = byIndex.get(i);
    if (!x || x.kind !== "competitor" || r.blocked) return;
    // Fix 2 Dec: an article that ranks brands isn't one, whatever Groq called it.
    if (looksLikeArticle(r)) return;
    const about = str(x.about, 80);
    add({
      name:
        str(x.name, 60) ||
        r.title
          .split(/[|–—-]/)[0]
          .trim()
          .slice(0, 60),
      domain: r.domain,
      about,
      country: x.country,
      ...modelFields(
        x,
        specificWhy(str(x.why, 100), { about, found: `Their site comes up for the same searches` }),
      ),
      group: asGroup(x.group) ?? "rival",
    });
  });

  // 2. The hop: domains Semrush / Similarweb name as the top rival's competitors (a hit by definition).
  if (input.hop) {
    const named = new Map(
      items<HopItem>(input.hop.names, "brands").map((x) => [domainOf(str(x.domain, 200)) ?? "", x]),
    );
    for (const d of input.hop.domains) {
      const x = named.get(d);
      if (x && x.group === "skip") continue;
      add({
        name: str(x?.name, 60) || nameFromDomain(d),
        domain: d,
        about: str(x?.about, 80),
        country: x?.country,
        ...modelFields(x, `Listed as a competitor of ${input.hop.rival}`),
        group: asGroup(x?.group) ?? "rival",
      });
    }
  }

  // 3. Groq's own proposals, only when a search result names them.
  for (const p of items<Proposal>(input.proposals, "brands")) {
    const domain = domainOf(str(p.website, 200));
    const name = str(p.name, 60);
    const group = asGroup(p.group);
    if (!domain || !name || !group) continue;
    if (!namedInResults({ name, domain }, input.corpus, input.generic)) continue;
    const about = str(p.about, 80);
    add({
      name,
      domain,
      about,
      country: p.country,
      ...modelFields(
        p,
        specificWhy(str(p.why, 100), { about, found: "Named in the search results" }),
      ),
      group,
    });
  }

  // 4. Brands a list page recommends (read only when rivals are short).
  for (const b of input.listBrands ?? []) {
    // Fix 2 Dec: say which list ("On “8 Best Coupon Sites” · usnews.com"), not just "a list".
    const { from, fromSite, ...brand } = b;
    add({
      ...brand,
      why: specificWhy("", {
        about: b.about,
        found: from
          ? `On “${from}”${fromSite ? ` (${fromSite})` : ""}`
          : "Recommended on a list of the best in this category",
      }),
      group: "rival",
    });
  }
  // Relevance (26 Nov): like-for-like rivals first ("Coupon platform" before "Retailer with coupons").
  return { rivals: byBusinessModel(rivals), big };
}

// ───────────────────────────────────────────── fixes 2 Dec, round 2 (live test)

/** A title that ranks or compares brands ("8 Best Coupon Sites", "Top 10…", "X vs Y", "… alternatives"). */
const RANKING_TITLE =
  /\b(\d+\s+(best|top|great|popular|cheapest|favorite|favourite)|top\s+\d+|best\s+[\w&'-]+(\s+[\w&'-]+){0,3}\s+(sites?|websites?|apps?|services?|brands?|companies|tools|platforms|stores|shops|options|picks|programs)|alternatives?\s+to|vs\.?|versus|reviewed|review of|ranked|compared)\b/i;
/** A path that reads like an article: /blog/…, /news/…, /2025/03/… (a shop's /collections/… isn't one). */
const ARTICLE_PATH =
  /\/(blog|news|articles?|guides?|reviews?|best|money|personal-finance|lifestyle|magazine|editorial)\/|\/\d{4}\/\d{1,2}\//i;

/**
 * A search result that's an article about brands, not a brand's own page: a publisher's page, or a ranking
 * title on an article path ("8 Best Coupon Sites" on money.usnews.com/money/…). Never a rival; it can still
 * be read as a list page.
 */
export function looksLikeArticle(r: { domain: string; title: string; url: string }): boolean {
  if (isPublisher(r.domain)) return true;
  let path = "/";
  try {
    path = new URL(r.url).pathname;
  } catch {
    // keep "/"
  }
  const home = path === "/" || path === "";
  // Both: a brand's own "Best gift baskets in LA" collection page stays a brand page.
  return !home && RANKING_TITLE.test(r.title) && ARTICLE_PATH.test(path);
}

/** Endings a page title adds to a brand's name. */
const TITLE_NOISE =
  /\b(official (site|website|store|shop)|home ?page|home|welcome to|inc\.?|llc|ltd\.?|co\.)$|^(welcome to|home)\b/gi;

/**
 * The brand's name, not its page title (fix 2 Dec): "RetailMeNot: Save with Coupons, Promo Codes…" →
 * "RetailMeNot"; "Home | Honey" → "Honey"; "Rakuten - Cash Back…" → "Rakuten". The part of the title that
 * matches the domain wins; else the first short part; else the domain's own name.
 */
export function brandNameFrom(raw: string, domain: string): string {
  const parts = raw
    .split(/\s*[:|–—·•»]\s*|\s+-\s+/)
    .map((p) => p.replace(TITLE_NOISE, "").replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 0);
  const stem = domainStem(domain)
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
  const squash = (p: string) => normName(p).replace(/ /g, "");
  const match = parts.find((p) => {
    const sq = squash(p);
    return sq.length >= 3 && (stem.includes(sq) || sq.includes(stem)) && !looksLikeHeadline(p);
  });
  if (match) return match.slice(0, 60);
  const first = parts[0];
  // Fix 8 Dec: "Which Pill Is Best…" is a question, not a brand.
  if (first && first.split(/\s+/).length <= 4 && !looksLikeHeadline(first))
    return first.slice(0, 60);
  return nameFromDomain(domain);
}

/** Why lines that say nothing ("Same kind of product", "A competitor"): replaced with what we know. */
const GENERIC_WHY =
  /^(same (kind|type) of (product|business|service)s?|(a |direct |main |close )?(competitor|rival)s?|competes? with (the )?client|similar (company|business|brand|product|service)s?|in the same (space|industry|market|niche)|operates in the same|found in search|also (a|an) )\b/i;

/**
 * A specific "why" (fix 2 Dec): Groq's line when it says something; else built from facts we have (what
 * they sell, and where they were found).
 */
export function specificWhy(why: string, facts: { about: string; found: string }): string {
  const line = why.trim();
  if (line.split(/\s+/).length >= 3 && !GENERIC_WHY.test(line)) return line;
  const about = facts.about.trim();
  return [about ? about.charAt(0).toUpperCase() + about.slice(1) : "", facts.found]
    .filter(Boolean)
    .join(" · ");
}

// ───────────────────────────────────────────── list pages (audit 1 Dec, the Duolingo run)
/** Read at most this many list pages, one after another, while rivals are short (1 credit each). */
export const MAX_LIST_PAGES = 3;

/** Pages that can't be read or don't list brands: forums, social, video, app stores. */
const UNREADABLE_LIST =
  /(^|\.)(reddit|quora|youtube|facebook|instagram|tiktok|pinterest|linkedin|twitter|x|apple|google|wikipedia)\.[a-z.]+$/;

/** A title that sounds like a list of brands. */
const LISTY =
  /\b(best|top \d+|\d+ best|alternatives?|competitors?|vs\.?|versus|compared|comparison|like)\b/i;

/**
 * List pages to read, in order: what Groq marked "listicle" in the first searches, then the hop's results
 * that read like lists ("Top 10 Duolingo alternatives" on G2 or AlternativeTo is fine to read, even though
 * those sites are never suggested as a rival), then other list-like titles. Never the client's own site.
 */
export function listPageCandidates(input: {
  results: readonly CleanResult[];
  sort: unknown;
  hopResults?: readonly CleanResult[];
  clientDomain: string | null;
  limit?: number;
}): CleanResult[] {
  const marked = new Set(
    items<{ i: number; kind: string }>(input.sort, "results")
      .filter((x) => x.kind === "listicle")
      .map((x) => Number(x.i)),
  );
  const ok = (r: CleanResult) =>
    !UNREADABLE_LIST.test(r.domain) && !isClientDomain(r.domain, input.clientDomain);
  const ordered = [
    ...input.results.filter((_, i) => marked.has(i)),
    ...(input.hopResults ?? []).filter((r) => LISTY.test(r.title)),
    ...input.results.filter((r, i) => !marked.has(i) && LISTY.test(r.title)),
  ];
  const out: CleanResult[] = [];
  for (const r of ordered) {
    if (!ok(r) || out.some((o) => o.url === r.url)) continue;
    out.push(r);
    if (out.length >= (input.limit ?? MAX_LIST_PAGES)) break;
  }
  return out;
}

// ───────────────────────────────────────────── the run record (discovery_runs)
/** Groq's own proposals and whether a search result or a page we read named them (why one was dropped). */
export function proposalChecks(
  proposals: unknown,
  corpus: string,
  generic?: ReadonlySet<string>,
): { name: string; domain: string | null; kept: boolean }[] {
  return items<Proposal>(proposals, "brands")
    .slice(0, 20)
    .map((p) => {
      const name = str(p.name, 60);
      const domain = domainOf(str(p.website, 200));
      return { name, domain, kept: !!name && namedInResults({ name, domain }, corpus, generic) };
    });
}

/** Search results as stored on the run: domain, title, Groq's kind, and whether it's blocked. Small. */
export function resultsForLog(
  results: readonly CleanResult[],
  sort: unknown,
): { domain: string; title: string; kind: string | null; blocked: boolean }[] {
  const kinds = new Map(
    items<SortItem>(sort, "results").map((x) => [Number(x.i), str(x.kind, 20)]),
  );
  return results.slice(0, 40).map((r, i) => ({
    domain: r.domain,
    title: r.title.slice(0, 120),
    kind: kinds.get(i) ?? null,
    blocked: r.blocked,
  }));
}

// ───────────────────────────────────────────── followers for "Big in your space"
/** One search for every big brand's Instagram profile: `site:instagram.com "A" OR "B" OR "C"`. */
export function followerQuery(brands: readonly { name: string }[]): string | null {
  const names = brands.map((b) => b.name.replace(/"/g, "").trim()).filter(Boolean);
  return names.length ? `site:instagram.com ${names.map((n) => `"${n}"`).join(" OR ")}` : null;
}

/** "Rakuten (@rakuten) • Instagram photos and videos" → { name: "Rakuten", handle: "rakuten" }. */
function profileTitle(title: string): { name: string; handle: string } | null {
  const m = title.match(/^(.*?)\s*\(@([A-Za-z0-9._]{1,30})\)/);
  return m ? { name: m[1].trim(), handle: m[2].toLowerCase() } : null;
}

/**
 * Instagram profile snippets → followers per brand domain. A result counts only when it's a profile page
 * (instagram.com/{handle}/, not a post or reel) whose name or handle matches the brand (so "Honey" the
 * extension doesn't take "Honey Dijon"'s followers). Approximate: search engines cache these numbers.
 */
export function followersFromSnippets(
  results: readonly SearchResult[],
  brands: readonly { name: string; domain: string }[],
): Map<string, { platform: "instagram"; handle: string; count: number }> {
  const out = new Map<string, { platform: "instagram"; handle: string; count: number }>();
  for (const r of results) {
    let path: string[];
    try {
      const u = new URL(r.url);
      if (!/(^|\.)instagram\.com$/.test(u.hostname)) continue;
      path = u.pathname.split("/").filter(Boolean);
    } catch {
      continue;
    }
    if (path.length !== 1) continue; // posts, reels and stories aren't profiles
    const who = profileTitle(r.title);
    const count = parseFollowers(r.description);
    if (!who || count === null) continue;
    const handle = path[0].toLowerCase();
    for (const b of brands) {
      if (out.has(b.domain)) continue;
      const n = normName(b.name).replace(/ /g, "");
      const stem = domainStem(b.domain);
      const matches = normName(who.name).replace(/ /g, "") === n || handle === n || handle === stem;
      if (matches) {
        out.set(b.domain, { platform: "instagram", handle, count });
        break;
      }
    }
  }
  return out;
}

// ───────────────────────────────────────────── Groq: schemas + prompts
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const S = { type: "string" };
const GROUP = { type: "string", enum: ["rival", "big"] };
const B = { type: "boolean" };

export const DISCOVER_SCHEMA = {
  name: "discovery",
  schema: obj({
    results: {
      type: "array",
      items: obj({
        i: { type: "integer" },
        kind: {
          type: "string",
          enum: [
            "competitor",
            "listicle",
            "marketplace",
            "forum",
            "news",
            "institution",
            "drug_info",
            "other",
          ],
        },
        name: S,
        about: S,
        why: S,
        group: GROUP,
        model: S,
        same_model: B,
        short_name: S,
        country: S,
      }),
    },
    brands: {
      type: "array",
      items: obj({
        name: S,
        website: S,
        about: S,
        why: S,
        group: GROUP,
        model: S,
        same_model: B,
        short_name: S,
        country: S,
      }),
    },
    client_model: S,
  }),
};

export const HOP_SCHEMA = {
  name: "hop_brands",
  schema: obj({
    brands: {
      type: "array",
      items: obj({
        domain: S,
        name: S,
        about: S,
        group: { type: "string", enum: ["rival", "big", "skip"] },
        model: S,
        same_model: B,
        short_name: S,
        country: S,
      }),
    },
  }),
};

const FACTS =
  "Facts: Breakthirty is the agency; 30reach is its tool; you are Blip. We are adding a new client and finding who it competes with on social media.";

/** Relevance (26 Nov): The Krazy Coupon Lady's top "rivals" were Food4Less and Kroger. */
const MODEL = [
  "First decide the client's business model in 2–4 words (client_model): how it makes money, e.g. 'Coupon platform', 'Telehealth clinic', 'Gift box shop'.",
  "For every brand also give short_name: what people call it if the name is long (e.g. 'ABCU'), else ''.",
  "For every brand give model (same style, e.g. 'Retailer with coupons') and same_model: true ONLY if it makes money the same way as the client. A store that merely offers coupons is not a coupon platform.",
  "country: ISO code of its main country, or 'global'.",
].join("\n");

/** Fix 8 Dec (a live test): what is never a competitor, whatever the searches say. */
const NEVER =
  "Never: government or institutional sites, health or news publishers, a medicine's own site, businesses only in another country.";

const GROUPS = [
  "- rival: sells the same kind of product to the same shoppers (the closest competitors).",
  "- big: a well-known brand in the same space with a strong social presence (many followers, active accounts), even if less similar.",
].join("\n");

export function discoverSystem(): string {
  return [
    FACTS,
    MODEL,
    "You get web search results. For each result give i, kind and, for competitors, name (the brand, e.g. 'RetailMeNot', not the page title), about (what they sell, ≤ 6 words), why (what overlaps, specific: 'Cash-back coupons for the same shoppers'), group, model, same_model, country.",
    "- competitor: one business's own site in the client's space. listicle: an article ranking several ('8 Best X'). marketplace: many sellers, directories. forum: Reddit, Quora. news: press, blogs, publishers. institution: government, NHS, universities. drug_info: a medicine's site. other.",
    GROUPS,
    `Then list up to 12 more rivals you know (brands: name, website domain, about, why, group, model, same_model, country), same model first, then big names. Only real brands. Never the client. ${NEVER}`,
    "Answer in JSON only.",
  ].join("\n");
}

export const discoverUser = (
  client: {
    name: string;
    domain: string | null;
    description: string;
    industry: string;
    country: string;
  },
  results: readonly { domain: string; title: string; description: string }[],
) =>
  `Client: ${client.name} (${client.domain ?? "no site"}) · ${client.industry} · ${client.country}\n` +
  `What it does: ${client.description}\n\n` +
  results
    .map((r, i) => `${i}. ${r.domain} | ${r.title} | ${r.description}`.slice(0, 300))
    .join("\n");

export function hopSystem(): string {
  return [
    FACTS,
    "These sites were named as competitors of a client's rival. For each: domain, name (the brand's own, e.g. forbloom.com → Bloom), about (≤ 6 words), model (business model, 2–4 words), same_model (true only if it makes money like the client), country (ISO code of its main country, or 'global') and group:",
    GROUPS,
    `- skip: not in the client's space (agencies, tools). ${NEVER}`,
    "Answer in JSON only.",
  ].join("\n");
}

export const hopUser = (
  client: { name: string; description: string; country?: string },
  domains: readonly string[],
) =>
  `Client: ${client.name}${client.country ? ` (${client.country})` : ""} · ${client.description}\n\n${domains.join("\n")}`;

// ───────────────────────────────────────────── fixes 2 Dec (a real discovery run)

/**
 * Groq's sort answer is only used when it labels at least half the results (a valid index and a kind). An
 * empty or half-empty answer is not a success: groqJson asks once more, then the caller falls back to the
 * search order.
 */
export function validSort(raw: unknown, results: number): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const labelled = new Set(
    items<SortItem>(raw, "results")
      .filter((x) => Number.isInteger(Number(x.i)) && Number(x.i) >= 0 && Number(x.i) < results)
      .filter((x) => typeof x.kind === "string" && x.kind.trim())
      .map((x) => Number(x.i)),
  );
  return labelled.size >= Math.ceil(results / 2) ? (raw as Record<string, unknown>) : null;
}

/** Hop / list answers: a `brands` list (possibly empty), not just any object. */
export const hasBrands = (raw: unknown) =>
  raw && typeof raw === "object" && Array.isArray((raw as { brands?: unknown }).brands)
    ? (raw as Record<string, unknown>)
    : null;

export type Known = { raw: string; name: string; domain: string | null };

/**
 * "Know any competitors already?" (Add client): names or websites, separated by commas or new lines.
 * At most 8. A website gives its domain; a name is matched to a site later (search results, list pages).
 */
export function parseKnown(v: unknown, clientDomain: string | null): Known[] {
  const text = Array.isArray(v)
    ? v.filter((x) => typeof x === "string").join("\n")
    : typeof v === "string"
      ? v
      : "";
  const out: Known[] = [];
  for (const part of text.split(/[\n,;]+/)) {
    const raw = part.trim().replace(/\s+/g, " ").slice(0, 80);
    if (!raw) continue;
    const looksLikeSite = /^\S+\.[a-z]{2,}(\/\S*)?$/i.test(raw) || /^https?:\/\//i.test(raw);
    const domain = looksLikeSite ? domainOf(raw) : null;
    if (domain && isClientDomain(domain, clientDomain)) continue;
    // Fix 8 Dec: "northwind" → "Northwind"; "forbloom.com" → "Forbloom" (until its own site gives the real name).
    const name = domain ? nameFromDomain(domain) : displayName(raw);
    if (out.some((k) => (domain && k.domain === domain) || normName(k.name) === normName(name)))
      continue;
    out.push({ raw, name, domain });
    if (out.length === 8) break;
  }
  return out;
}

/**
 * Named competitors still without a website (the obvious domains didn't answer) → a site from what the run
 * found (search and hop results, list pages): a domain that spells the name, or a result whose own brand
 * name is it. Fix 8 Dec: whole names only (see `resultIsKnown`). Unmatched ones stay without one.
 */
export function matchKnown(
  known: readonly Known[],
  found: readonly { domain: string; title?: string; name?: string }[],
): Known[] {
  return known.map((k) => {
    if (k.domain) return k;
    const hit = found.find((f) => resultIsKnown(k.name, f));
    return hit ? { ...k, domain: hit.domain } : k;
  });
}
