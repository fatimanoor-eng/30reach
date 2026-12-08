// Competitors › Find competitors (4 Dec 2026): Add client's competitor discovery, run again for a client that
// exists. Pure rules, tested in find-competitors.test.ts.
import type { FoundAccount } from "../clients/add/add-client-rules";
import type { Competitor } from "../../lib/useCompetitors";
import { facebookPageUrl, linkedInSlug, youtubeTarget } from "./competitor-rules";

/** A brand the client already tracks (its competitors' rows, the client's own "You" row included). */
export type TrackedBrand = Pick<Competitor, "name"> &
  Partial<
    Pick<
      Competitor,
      | "short_name"
      | "aliases"
      | "instagram_handle"
      | "tiktok_handle"
      | "x_handle"
      | "youtube_handle"
      | "linkedin_url"
      | "facebook_url"
    >
  >;

/** The client itself: never suggested as its own competitor. */
export type SelfBrand = {
  name: string;
  short_name?: string | null;
  aliases?: string[] | null;
  website?: string | null;
  /** The accounts its site links (the scan's). */
  accounts?: readonly FoundAccount[];
};

/** A suggestion (or a row in the list): its name, site and, once read, the accounts its site links. */
export type Candidate = {
  name: string;
  shortName?: string;
  domain: string;
  accounts: readonly FoundAccount[] | null;
};

/** "Acme & Sons" → "acmeandsons", "Café Zoë" → "cafezoe": names compared without case, accents or punctuation. */
export function brandKey(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

/** "https://www.Example.co.uk/shop" → "example.co.uk". */
export function hostOf(website: string | null | undefined): string {
  const v = (website ?? "").trim().toLowerCase();
  if (!v) return "";
  return v
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0];
}

/** A domain's own name: "shop.brand.com" → "brand", "brand.co.uk" → "brand". */
export function domainStem(domain: string): string {
  const labels = hostOf(domain).split(".").filter(Boolean);
  if (labels.length <= 1) return labels[0] ?? "";
  const rest = labels.slice(0, -1);
  // Second-level parts of country domains (co.uk, com.au, org.pk …) aren't the name.
  while (rest.length > 1 && /^(co|com|org|net|gov|edu|ac)$/.test(rest[rest.length - 1])) rest.pop();
  return rest[rest.length - 1];
}

/** One account as a comparable key: "instagram:noom", "facebook:https://www.facebook.com/noom". */
function accountKey(platform: string, value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  if (platform === "linkedin") {
    const slug = linkedInSlug(v);
    return slug ? `linkedin:${slug}` : null;
  }
  if (platform === "facebook") {
    const url = facebookPageUrl(v);
    return url ? `facebook:${url.toLowerCase()}` : null;
  }
  if (platform === "youtube") {
    const t = youtubeTarget(v);
    return t ? `youtube:${t.toLowerCase()}` : null;
  }
  return `${platform}:${v.replace(/^@/, "").toLowerCase()}`;
}

const foundKey = (a: FoundAccount) =>
  accountKey(a.platform, a.platform === "linkedin" || a.platform === "facebook" ? a.url : a.handle);

type Index = { names: Set<string>; stems: Set<string>; accounts: Set<string>; hosts: Set<string> };

/** Everything a tracked brand can be recognised by: its names, its handles / pages, its website. */
export function indexTracked(tracked: readonly TrackedBrand[], self?: SelfBrand | null): Index {
  const names = new Set<string>();
  const stems = new Set<string>();
  const accounts = new Set<string>();
  const hosts = new Set<string>();
  const addName = (n: string | null | undefined) => {
    const k = brandKey(n);
    if (k.length >= 2) names.add(k);
  };
  const addAccount = (platform: string, v: string | null | undefined) => {
    const k = accountKey(platform, v);
    if (!k) return;
    accounts.add(k);
    // A handle often is the brand's domain name ("noom" ↔ noom.com).
    if (platform !== "linkedin" && platform !== "facebook") {
      const s = brandKey(k.slice(k.indexOf(":") + 1));
      if (s.length >= 3) stems.add(s);
    }
  };
  for (const b of tracked) {
    addName(b.name);
    addName(b.short_name);
    for (const a of b.aliases ?? []) addName(a);
    addAccount("instagram", b.instagram_handle);
    addAccount("tiktok", b.tiktok_handle);
    addAccount("x", b.x_handle);
    addAccount("youtube", b.youtube_handle);
    addAccount("linkedin", b.linkedin_url);
    addAccount("facebook", b.facebook_url);
  }
  if (self) {
    addName(self.name);
    addName(self.short_name);
    for (const a of self.aliases ?? []) addName(a);
    const host = hostOf(self.website);
    if (host) hosts.add(host);
    for (const a of self.accounts ?? [])
      addAccount(
        a.platform,
        a.platform === "linkedin" || a.platform === "facebook" ? a.url : a.handle,
      );
  }
  for (const n of names) if (n.length >= 3) stems.add(n);
  return { names, stems, accounts, hosts };
}

/**
 * Already tracked (or the client itself)? Case-insensitive, by name (or short name / alias), by a handle or
 * page its site links, or by its website: the client's own, or a domain named like a tracked brand or handle.
 */
export function isTracked(c: Candidate, index: Index): boolean {
  if (index.names.has(brandKey(c.name))) return true;
  if (c.shortName && index.names.has(brandKey(c.shortName))) return true;
  const host = hostOf(c.domain);
  if (host && index.hosts.has(host)) return true;
  const stem = brandKey(domainStem(host));
  if (stem.length >= 3 && index.stems.has(stem)) return true;
  return (c.accounts ?? []).some((a) => {
    const k = foundKey(a);
    return !!k && index.accounts.has(k);
  });
}

/** Only the suggestions that aren't added yet (requirement: never offer a brand twice). */
export function newSuggestions<T extends Candidate>(
  suggestions: readonly T[],
  tracked: readonly TrackedBrand[],
  self?: SelfBrand | null,
): T[] {
  const index = indexTracked(tracked, self);
  return suggestions.filter((s) => !isTracked(s, index));
}

/** "Add 3 competitors" / "Add 1 competitor" / "Add competitors" (none ticked). */
export function addLabel(n: number): string {
  return n === 0 ? "Add competitors" : `Add ${n} ${n === 1 ? "competitor" : "competitors"}`;
}

/** The soft limit on the page ("Keep it to 5–8 brands"): a note when the ticked ones go past it. */
export const SOFT_MAX_BRANDS = 8;
export function overLimitNote(tracked: number, ticked: number): string | null {
  const total = tracked + ticked;
  return ticked > 0 && total > SOFT_MAX_BRANDS
    ? `That makes ${total} brands. Each one adds to every pull’s credit cost.`
    : null;
}

/** What a brand puts before its name in a domain: forbloom.com (Bloom), getacme.com, tryacme.com. */
const DOMAIN_PREFIX = /^(for|get|try)(?=.{3,})/;

/**
 * The name a rival's site gives itself, once the finder reads it (fix 8 Dec: "Forbloom" → "Bloom"), when it
 * fits: short, not a headline ("Which Pill…", "How to…"), and the domain spells it (forbloom.com → "Bloom",
 * northwind.com → "Northwind"). Otherwise the name we had.
 */
export function siteGivenName(current: string, given: string | null | undefined, domain: string) {
  const name = (given ?? "").replace(/[®™]/g, "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 40 || name.split(" ").length > 5) return current;
  if (/\?$|^(which|how|what|why|when|where|is|are|can|does|do|should|best|top|\d+\s)/i.test(name))
    return current;
  const key = brandKey(name);
  const stem = brandKey(domainStem(domain));
  const bare = stem.replace(DOMAIN_PREFIX, "");
  const fits = (s: string) =>
    key.length >= 2 && (s === key || s.startsWith(key) || key.startsWith(s));
  return fits(stem) || fits(bare) ? name : current;
}
