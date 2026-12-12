// Duplicate clients (4 Dec 2026). Pure: tested in site-match.test.ts.
//
// • siteOwner: the client that already uses a website (the same host: no https, www or path). Active and
//   archived clients count (an archived one is restored instead); the Demo client doesn't; deleted ones are
//   gone. The database has the same rule (clients_site_host_key), so two people can't both create it.
// • similarClient: another client with the same or a very similar name but a different website, for the soft
//   "A client called X already exists. Is this the same?" (Continue anyway).
import { siteHost } from "./client-rules";

type SiteClient = {
  id: string;
  name: string;
  website?: string | null;
  is_demo: boolean;
  archived_at: string | null;
};

type NamedClient = SiteClient & { short_name?: string | null; aliases?: string[] };

/** The client using this website, or null (an active one first, if there were ever two). */
export function siteOwner<T extends SiteClient>(
  clients: readonly T[],
  website: string | null | undefined,
  exceptId?: string,
): T | null {
  const host = siteHost(website);
  if (!host) return null;
  const owners = clients.filter(
    (c) => !c.is_demo && c.id !== exceptId && siteHost(c.website) === host,
  );
  return owners.find((c) => !c.archived_at) ?? owners[0] ?? null;
}

/** The database's name for the rule; its error (Postgres 23505) mentions it. */
export const SITE_RULE = "clients_site_host_key";

/** Did the database refuse this because another client uses the website? */
export function isSiteTaken(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const { code, message, details } = e as { code?: string; message?: string; details?: string };
  return code === "23505" && `${message ?? ""} ${details ?? ""}`.includes(SITE_RULE);
}

const SUFFIXES = new Set([
  "inc",
  "incorporated",
  "ltd",
  "limited",
  "llc",
  "llp",
  "co",
  "company",
  "corp",
  "corporation",
  "plc",
  "gmbh",
]);

/** "The Acme & Sons, Inc." → "acme and sons": case, accents, punctuation, "&", "the" and Inc/Ltd/Co dropped. */
export function nameKey(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length > 1 && words[0] === "the") words.shift();
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1])) words.pop();
  return words.join(" ");
}

/** Edit distance, stopping early once it's over `max`. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, row[j]);
    }
    if (best > max) return false;
    prev = row;
  }
  return prev[b.length] <= max;
}

/** Same once tidied ("Acme Studio" = "acme-studio, inc."), or a slip of a letter or two in a longer name. */
export function namesMatch(a: string, b: string): boolean {
  const x = nameKey(a).replace(/ /g, "");
  const y = nameKey(b).replace(/ /g, "");
  if (!x || !y) return false;
  if (x === y) return true;
  const len = Math.min(x.length, y.length);
  return len >= 10 ? within(x, y, 2) : len >= 5 ? within(x, y, 1) : false;
}

/**
 * Another client whose name (or short name, or another name it goes by) matches this one, but with a
 * different website (the same website is already refused). Archived clients count; the Demo client doesn't.
 */
export function similarClient<T extends NamedClient>(
  name: string,
  website: string | null | undefined,
  clients: readonly T[],
  exceptId?: string,
): T | null {
  if (!nameKey(name)) return null;
  const host = siteHost(website);
  return (
    clients.find(
      (c) =>
        !c.is_demo &&
        c.id !== exceptId &&
        !(host && siteHost(c.website) === host) &&
        [c.name, c.short_name ?? "", ...(c.aliases ?? [])].some((n) => n && namesMatch(name, n)),
    ) ?? null
  );
}
