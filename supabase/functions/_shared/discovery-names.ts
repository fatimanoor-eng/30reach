// Find competitors fixes (8 Dec 2026, a live test with three names the team typed). Pure rules, no network;
// tested in discovery-names.test.ts with that case.
//
// • Known names → their own site: the obvious domains first (name.com, forname.com, getname.com,
//   tryname.com), accepted only when the site's own name matches (or, when the site won't let a robot read
//   it, when the domain spells the name exactly). Only then the search results, by whole words: "bloom" no
//   longer matches heirloomblooms.com, nor "northwind" another brand's page that mentions Northwind.
// • Names: the brand's own ("Bloom", not "Forbloom"; "Northwind", not "northwind"), never an article's or a question's
//   title ("Which Pill", "How To Get…").
// • Country: a brand from another country (its domain ending, or Groq's "country") isn't suggested.

/** "The Deal Finder" → "deal finder"; "Acme Deals" → "acme deals". */
export function normName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^the /, "")
    .trim();
}

/** "worthepenny.com" → "worthepenny"; "www.coupons.com" → "coupons". */
export const domainStem = (domain: string) => domain.replace(/^www\./, "").split(".")[0] ?? "";

/** "Acme & Sons" → "acmeandsons": one brand however it's written (de-duplicating the lists). */
export const nameKey = (name: string) => normName(name).replace(/ /g, "");

/** What brands put before their name in a domain: forbloom.com, getacme.com, tryacme.com. */
const PREFIXES = ["for", "get", "try"] as const;

/** "forbloom" → "bloom"; "getacme" → "acme". Blind ("fortress" → "tress"): only used with a known name to compare. */
export function unprefixed(stem: string): string {
  for (const p of PREFIXES)
    if (stem.startsWith(p) && stem.length - p.length >= 3) return stem.slice(p.length);
  return stem;
}

/**
 * A name as people write it: typed in lower case → capitalised ("northwind" → "Northwind", "smile direct" → "Smile
 * Direct"); anything with a capital letter is kept as typed ("LifeMD", "OBU").
 */
export function displayName(raw: string): string {
  const t = raw.trim().replace(/\s+/g, " ");
  if (/[A-Z]/.test(t)) return t;
  return t.replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

/**
 * "simplycodes.com" → "Simplycodes": a stand-in until the brand's own site (or Groq) gives the real name.
 * A leading for / get / try is kept here: on its own the domain can't tell forbloom.com ("Bloom") from
 * fortress.com or forbes.com. The site's own name fixes it (siteOwnName, and the finder's site read).
 */
export function nameFromDomain(domain: string): string {
  return displayName(domainStem(domain).toLowerCase());
}

/**
 * An article's or a question's title, not a brand: "Which Pill", "How To Get Started", "Best Weight Loss
 * Programs", "Is Acme Legit?", "10 Best…". Brands rarely start with these words or run past 5 words.
 */
export function looksLikeHeadline(name: string): boolean {
  const t = name.trim();
  if (!t) return true;
  if (/\?\s*$/.test(t)) return true;
  if (t.split(/\s+/).length > 5) return true;
  return /^(which|how|what|why|when|where|who|whose|is|are|can|could|does|do|did|should|will|would|best|top|cheapest|\d+\s+(best|top|ways|tips|things))\b/i.test(
    t,
  );
}

/** A known name → the domains to try first, in order: name.com, forname.com, getname.com, tryname.com. */
export function knownCandidates(name: string): string[] {
  const stem = nameKey(name);
  if (stem.length < 3 || stem.length > 40) return [];
  return [stem, ...PREFIXES.map((p) => p + stem)].map((s) => `${s}.com`);
}

/** What a home page says about itself (plain HTML, no Firecrawl). */
export type SiteMeta = {
  siteName: string | null;
  title: string | null;
  /** The logo's alt text ("Hers logo" → "Hers"). */
  logoAlt: string | null;
  /** <html lang> or og:locale, e.g. "en-US", "en_GB". */
  locale: string | null;
};

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function metaContent(html: string, key: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (name?.toLowerCase() !== key) continue;
    const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
    if (content && decode(content)) return decode(content);
  }
  return null;
}

/** og:site_name, the title, the logo's alt text and the page's locale, from a home page's HTML. */
export function readSiteMeta(html: string): SiteMeta {
  const head = html.slice(0, 300_000);
  const title = head.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  let logoAlt: string | null = null;
  for (const img of head.match(/<img\b[^>]*>/gi) ?? []) {
    const alt = img.match(/\balt\s*=\s*["']([^"']+)["']/i)?.[1];
    if (alt && /logo/i.test(img)) {
      const clean = decode(alt)
        .replace(/\s*\blogo\b\s*/gi, " ")
        .trim();
      if (clean) {
        logoAlt = clean;
        break;
      }
    }
  }
  const lang = head.match(/<html\b[^>]*\blang\s*=\s*["']([^"']+)["']/i)?.[1] ?? null;
  return {
    siteName: metaContent(head, "og:site_name") ?? metaContent(head, "application-name"),
    title: title ? decode(title) || null : null,
    logoAlt,
    locale: metaContent(head, "og:locale") ?? lang,
  };
}

/** A bot check instead of the page ("Just a moment…", a captcha): the site is there but can't be read. */
export function isBotWall(status: number, html: string): boolean {
  if (status === 403 || status === 429 || status === 503) return true;
  return /<title[^>]*>\s*(just a moment|attention required|access denied|captcha|[^<]*captcha verification|security check)/i.test(
    html.slice(0, 20_000),
  );
}

/** The site's own name from its meta: og:site_name, else the logo's alt, else the title's brand part. */
export function siteOwnName(meta: SiteMeta, domain: string): string | null {
  const stem = domainStem(domain).toLowerCase();
  const fits = (n: string | null) =>
    !!n &&
    n.length <= 40 &&
    !looksLikeHeadline(n) &&
    (resembles(nameKey(n), stem) || resembles(nameKey(n), unprefixed(stem)));
  if (fits(meta.siteName)) return meta.siteName!.replace(/[®™]/g, "").trim();
  if (fits(meta.logoAlt)) return meta.logoAlt!.replace(/[®™]/g, "").trim();
  const part = (meta.title ?? "")
    .split(/\s*[|–—·:]\s*|\s+-\s+/)
    .map((p) => p.replace(/[®™]/g, "").trim())
    .find((p) => fits(p));
  return part ?? null;
}

/** Two squashed names are the same brand: equal, or one starts with the other (3+ letters). */
function resembles(a: string, b: string): boolean {
  if (a.length < 3 || b.length < 3) return a === b && a.length > 0;
  return a === b || a.startsWith(b) || b.startsWith(a);
}

/**
 * Is this obvious domain really the known brand's site?
 * - `page` null: it didn't answer (no such site, or an error) → no.
 * - a bot check: it exists but can't be read → yes only when the domain spells the name exactly
 *   (northwind.com for "northwind", forbloom.com for "bloom").
 * - readable: its own name (og:site_name, logo, title) must match the name ("Acmegel" for
 *   acmegel.com). A parked or unrelated site doesn't.
 */
export function knownSiteMatch(
  name: string,
  domain: string,
  page: { status: number; html: string } | null,
): { ok: boolean; siteName: string | null; locale: string | null } {
  const no = { ok: false, siteName: null, locale: null };
  if (!page) return no;
  const want = nameKey(name);
  const stem = domainStem(domain).toLowerCase();
  const spells = stem === want || PREFIXES.some((p) => stem === p + want);
  if (!spells) return no;
  if (isBotWall(page.status, page.html)) return { ok: true, siteName: null, locale: null };
  if (page.status >= 400) return no;
  const meta = readSiteMeta(page.html);
  const own = siteOwnName(meta, domain);
  if (!own) {
    // No usable name on the page: only the title or the site name mentioning it as a whole word counts.
    const text = ` ${normName(`${meta.siteName ?? ""} ${meta.title ?? ""}`)} `;
    const words = ` ${normName(name)} `;
    return text.includes(words) ? { ok: true, siteName: null, locale: meta.locale } : no;
  }
  return resembles(nameKey(own), want) || resembles(nameKey(own), unprefixed(stem))
    ? { ok: true, siteName: own, locale: meta.locale }
    : no;
}

/**
 * A known name in the run's results (after the obvious domains): a domain that spells it (name.com,
 * forname.com) or a result whose brand name is it. Whole names only: "bloom" isn't in "heirloomblooms",
 * and a page that mentions "Northwind" in its title isn't Northwind's site.
 */
export function resultIsKnown(
  name: string,
  found: { domain: string; name?: string; title?: string },
): boolean {
  const want = nameKey(name);
  if (want.length < 3) return false;
  const stem = domainStem(found.domain).toLowerCase();
  if (stem === want || PREFIXES.some((p) => stem === p + want)) return true;
  // A brand name given for the result (Groq's label, a list page's brand) must be the name itself.
  if (found.name && nameKey(found.name) === want) return true;
  // The title's first part ("Hims | Telehealth…") must be the name, and the domain must look like it.
  const first = (found.title ?? "").split(/\s*[|–—·:]\s*|\s+-\s+/)[0] ?? "";
  return nameKey(first) === want && resembles(unprefixed(stem), want);
}

// ───────────────────────────────────────────── country
/** Country endings → ISO codes (generic ones like .co, .io, .ai, .tv, .me aren't a country here). */
const CC: Record<string, string> = {
  uk: "GB",
  "co.uk": "GB",
  "org.uk": "GB",
  ie: "IE",
  au: "AU",
  "com.au": "AU",
  nz: "NZ",
  "co.nz": "NZ",
  ca: "CA",
  de: "DE",
  fr: "FR",
  es: "ES",
  it: "IT",
  nl: "NL",
  be: "BE",
  ch: "CH",
  at: "AT",
  se: "SE",
  no: "NO",
  dk: "DK",
  fi: "FI",
  pl: "PL",
  pt: "PT",
  in: "IN",
  "co.in": "IN",
  pk: "PK",
  "com.pk": "PK",
  za: "ZA",
  "co.za": "ZA",
  sg: "SG",
  "com.sg": "SG",
  ae: "AE",
  jp: "JP",
  "co.jp": "JP",
  kr: "KR",
  cn: "CN",
  br: "BR",
  "com.br": "BR",
  mx: "MX",
  "com.mx": "MX",
  us: "US",
};

/** "chemistchain.co.uk" → "GB"; "northwind.com" → null (no country in the name). */
export function countryOfDomain(domain: string): string | null {
  const parts = domain.toLowerCase().split(".");
  return CC[parts.slice(-2).join(".")] ?? CC[parts.at(-1) ?? ""] ?? null;
}

/** "UK" → "GB"; "us" → "US"; "global" / "" / anything else → null. */
export function isoCountry(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim().toUpperCase();
  if (c === "UK") return "GB";
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

/**
 * A brand from another country than the client's (a UK pharmacy chain for a US client): its domain's country
 * ending, or the country Groq says it mainly sells in. Unknown or "global" → not foreign.
 */
export function isForeign(
  clientCountry: string,
  brand: { domain: string; country?: unknown },
): boolean {
  const client = isoCountry(clientCountry) ?? "US";
  const byDomain = countryOfDomain(brand.domain);
  if (byDomain && byDomain !== client) return true;
  const said = isoCountry(brand.country);
  return !!said && said !== client;
}
