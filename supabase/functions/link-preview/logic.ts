// Pure parts of `link-preview` (Review round 2, 11 Dec 2026), tested in logic.test.ts: which addresses may be
// fetched, and the card (og:title / og:image, else <title>) from a page's HTML.

export const TIMEOUT_MS = 5_000;
/** Read at most this much of a page (the <head> is near the top). */
export const PAGE_MAX = 512 * 1024;
export const MAX_REDIRECTS = 3;

/** { url } as a checked http(s) address, or an error. */
export function parseRequest(input: Record<string, unknown>): { url: URL } | { error: "bad_url" } {
  const raw = typeof input.url === "string" ? input.url.trim() : "";
  if (!raw || raw.length > 2048) return { error: "bad_url" };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { error: "bad_url" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { error: "bad_url" };
  if (url.username || url.password) return { error: "bad_url" };
  if (url.port && url.port !== "80" && url.port !== "443") return { error: "bad_url" };
  if (blockedHost(url.hostname)) return { error: "bad_url" };
  return { url };
}

/** Names that never point at the public web (this machine, the local network, cloud metadata). */
export function blockedHost(hostname: string): boolean {
  const h = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (/\.(local|internal|lan|home|corp|intranet)$/.test(h)) return true;
  if (h === "metadata.google.internal") return true;
  if (isIpv4(h)) return privateIpv4(h);
  if (h.includes(":")) return privateIpv6(h);
  // A bare name ("intranet") isn't a public site.
  return !h.includes(".");
}

const isIpv4 = (h: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);

/** 0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.168/16, 198.18/15, 224/3. */
export function privateIpv4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** ::, ::1, fc00::/7, fe80::/10, and IPv4-mapped addresses of private IPv4s. */
export function privateIpv6(ip: string): boolean {
  const h = ip.toLowerCase();
  if (h === "::" || h === "::1") return true;
  const mapped = h.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return privateIpv4(mapped[1]);
  if (h.startsWith("::ffff:")) return true;
  return /^f[cd]/.test(h) || /^fe[89ab]/.test(h);
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  "#39": "'",
  nbsp: " ",
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeChar(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeChar(Number(dec)))
    .replace(/&([a-z0-9#]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}
const safeChar = (n: number) => (n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "");

/** Attributes of one tag: { property: "og:title", content: "…" }. */
function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g))
    out[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
  return out;
}

/** The card from a page: og:title (else twitter:title, else <title>) and og:image as an absolute http(s) URL. */
export function parseCard(html: string, base: URL): { title: string | null; image: string | null } {
  const head = html.slice(0, PAGE_MAX);
  const meta: Record<string, string> = {};
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property ?? a.name ?? "").toLowerCase();
    if (key && a.content && !(key in meta)) meta[key] = a.content;
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const rawTitle = meta["og:title"] ?? meta["twitter:title"] ?? titleTag ?? "";
  const title = decodeEntities(rawTitle).replace(/\s+/g, " ").trim().slice(0, 300) || null;

  const rawImage =
    meta["og:image:secure_url"] ??
    meta["og:image"] ??
    meta["og:image:url"] ??
    meta["twitter:image"];
  let image: string | null = null;
  if (rawImage) {
    try {
      const u = new URL(decodeEntities(rawImage.trim()), base);
      if ((u.protocol === "https:" || u.protocol === "http:") && !blockedHost(u.hostname))
        image = u.toString().slice(0, 2048);
    } catch {
      image = null;
    }
  }
  return { title, image };
}
