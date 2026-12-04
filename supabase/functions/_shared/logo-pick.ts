// Logo fix (2 Dec 2026): finding a brand's logo on its website. Pure (tested in logo-pick.test.ts);
// logo-fetch.ts downloads, logo-safe.ts resizes.
//
// Why: Firecrawl's `branding` alone missed logos. A site whose logo is an inline <svg> comes back as a
// `data:image/svg+xml` URL (skipped: not https), its favicon was an .ico (not decodable) and its square
// apple-touch-icon only appeared as og:image (never read). Now every source is a candidate:
//   Firecrawl branding (logo, images.*, og:image) · the page's own <link rel=icon / apple-touch-icon>,
//   <meta og:image / twitter:image> and its header logo <img> · /apple-touch-icon.png and /icon-192.png.
// Each candidate is downloaded and measured from its bytes (PNG, JPEG, GIF, WebP, ICO, SVG), then ranked:
//   the mark (a client's or competitor's avatar): square and large first; an SVG counts as large.
//   brand logos (Brand page, Studio): the site's own logo (any width: a wordmark is right on a post),
//   SVG first, then the best square mark.

import { sizedUrl } from "./logo-logic.ts";

export type CandidateKind = "logo" | "icon" | "og";
export type Candidate = { url: string; kind: CandidateKind; source: string };
export type ImageType = "png" | "jpeg" | "gif" | "webp" | "ico" | "svg";
export type Measured = { type: ImageType; width: number; height: number };
export type Found = Candidate & Measured & { bytes: Uint8Array };

/** Smallest bitmap worth keeping (a 16 px favicon blown up is mush). */
export const MIN_SIDE = 48;
/** How wide a mark may be (width ÷ height, either way) and still read as a square. */
export const MARK_ASPECT = 1.5;
/** A logo wider than this is a banner, not a logo. */
export const MAX_LOGO_ASPECT = 10;
/** Close enough to square to rank as square (a 22 × 24 icon is). */
const SQUARE = 1.15;
/** An SVG is sharp at any size: ranked like a 512 px bitmap. */
const SVG_SIDE = 512;

export const CONTENT_TYPE: Record<ImageType, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
};

// ───────────────────────────────────────────── candidates

function absolute(href: string, base: string): string | null {
  const h = href.trim().replace(/&amp;/g, "&");
  if (/^data:image\/svg\+xml/i.test(h)) return h;
  if (/^data:/i.test(h)) return null;
  try {
    const u = new URL(h, base);
    return /^https?:$/.test(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Attributes of one tag: `<link rel="icon" href="/x.png">` → { rel: "icon", href: "/x.png" }. */
export function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g))
    out[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
  return out;
}

/** Icons, og:image and the header logo from the page's HTML (only its first 400 KB are read). */
export function htmlCandidates(html: string, pageUrl: string): Candidate[] {
  const doc = html.slice(0, 400_000);
  const out: Candidate[] = [];
  const add = (href: string | undefined, kind: CandidateKind, source: string) => {
    const url = href ? absolute(href, pageUrl) : null;
    if (url && !out.some((c) => c.url === url)) out.push({ url, kind, source });
  };
  for (const m of doc.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const rel = (a.rel ?? "").toLowerCase();
    // mask-icon is a one-colour Safari pin: not the logo.
    if (/apple-touch-icon/.test(rel)) add(a.href, "icon", "apple-touch-icon");
    else if (/(^|\s)icon(\s|$)/.test(rel)) add(a.href, "icon", "icon");
  }
  for (const m of doc.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property ?? a.name ?? "").toLowerCase();
    if (key === "og:image" || key === "twitter:image") add(a.content, "og", key);
  }
  // The header logo: an <img> marked "logo" inside the first <header>, or in a link to the home page.
  const header = /<header\b[\s\S]*?<\/header\s*>/i.exec(doc)?.[0] ?? "";
  const host = (u: string) => {
    try {
      return new URL(u, pageUrl).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  const homeLinks = [...doc.matchAll(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi)]
    .map((m) => m[0])
    .filter((a) => {
      const href = (attrs(/<a\b[^>]*>/i.exec(a)?.[0] ?? "").href ?? "").trim();
      const home =
        href === "/" || (/^https?:\/\/[^/]+\/?$/.test(href) && host(href) === host(pageUrl));
      return home && /<img\b|<svg\b/i.test(a);
    })
    .slice(0, 3);
  // An inline <svg> in the home link is the logo itself (often no file exists). Only the first: sites
  // repeat it for the phone and desktop headers.
  for (const a of homeLinks) {
    if (out.some((c) => c.source === "header" && c.url.startsWith("data:"))) break;
    const svg = /<svg\b[\s\S]*?<\/svg\s*>/i.exec(a)?.[0];
    if (!svg || svg.length > 200_000) continue;
    const full = /\sxmlns=/.test(svg)
      ? svg
      : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    add(`data:image/svg+xml,${encodeURIComponent(full)}`, "logo", "header");
  }
  for (const block of [header, ...homeLinks]) {
    for (const m of block.matchAll(/<img\b[^>]*>/gi)) {
      const a = attrs(m[0]);
      const marked = /logo/i.test(`${a.src ?? ""} ${a.alt ?? ""} ${a.class ?? ""} ${a.id ?? ""}`);
      if (marked || block !== header) add(a.src, "logo", "header");
      if (out.filter((c) => c.source === "header").length >= 2) break;
    }
  }
  return out;
}

/** Firecrawl's branding + metadata: the logo (inline SVGs too), icons and og:image. */
export function brandingCandidates(
  branding: Record<string, unknown> | null | undefined,
  metadata: Record<string, unknown> | null | undefined,
  pageUrl: string,
): Candidate[] {
  const images = (branding?.images ?? {}) as Record<string, unknown>;
  const raw: [unknown, CandidateKind, string][] = [
    [branding?.logo, "logo", "branding.logo"],
    [images.logo, "logo", "branding.logo"],
    [images.appleTouchIcon, "icon", "apple-touch-icon"],
    [images.favicon, "icon", "icon"],
    [metadata?.favicon, "icon", "icon"],
    [images.ogImage, "og", "og:image"],
    [metadata?.ogImage, "og", "og:image"],
  ];
  const out: Candidate[] = [];
  for (const [v, kind, source] of raw) {
    const url = typeof v === "string" ? absolute(v, pageUrl) : null;
    if (url && !out.some((c) => c.url === url)) out.push({ url, kind, source });
  }
  return out;
}

/** The usual places for a big square icon, tried with a plain fetch (free). */
export function conventionalCandidates(pageUrl: string): Candidate[] {
  try {
    const origin = new URL(pageUrl).origin;
    return [
      { url: `${origin}/apple-touch-icon.png`, kind: "icon", source: "apple-touch-icon" },
      { url: `${origin}/icon-192.png`, kind: "icon", source: "icon" },
    ];
  } catch {
    return [];
  }
}

/** Every source, logos first, no duplicates (an inline SVG and its copy count once). */
export function allCandidates(...lists: Candidate[][]): Candidate[] {
  const out: Candidate[] = [];
  for (const raw of lists.flat()) {
    // Shopify CDN icons take their size from the URL: ask for 256 px.
    const c = raw.url.startsWith("data:") ? raw : { ...raw, url: sizedUrl(raw.url) };
    if (!out.some((o) => o.url === c.url)) out.push(c);
  }
  const order: Record<CandidateKind, number> = { logo: 0, icon: 1, og: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

// ───────────────────────────────────────────── reading the file

const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u32le = (b: Uint8Array, i: number) => (u16le(b, i) | (u16le(b, i + 2) << 16)) >>> 0;
const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number) => ((u16be(b, i) << 16) | u16be(b, i + 2)) >>> 0;
const isPng = (b: Uint8Array, at = 0) =>
  b.length >= at + 24 &&
  b[at] === 0x89 &&
  b[at + 1] === 0x50 &&
  b[at + 2] === 0x4e &&
  b[at + 3] === 0x47;

/** An SVG's size from width/height, else its viewBox. */
export function svgSize(text: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!root) return null;
  const a = attrs(root);
  const num = (v?: string) => (v && /^\s*[\d.]+(px)?\s*$/.test(v) ? parseFloat(v) : NaN);
  const w = num(a.width);
  const h = num(a.height);
  if (w > 0 && h > 0) return { width: w, height: h };
  const vb = (a.viewbox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? { width: vb[2], height: vb[3] } : null;
}

/**
 * Safe to keep and show: no scripts, event handlers, javascript: links, embedded HTML, entities or anything
 * loaded from elsewhere (an SVG opened on its own runs its scripts; in an <img> it never does, but a stored
 * file shouldn't carry them either).
 */
export function svgSafe(text: string): boolean {
  return (
    /<svg\b/i.test(text) &&
    !/<script\b|<foreignObject\b|<!ENTITY|<iframe\b|<embed\b|<object\b/i.test(text) &&
    !/\son[a-z]+\s*=/i.test(text) &&
    !/javascript:/i.test(text) &&
    !/(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/)/i.test(text) &&
    !/url\(\s*["']?\s*(?:https?:|\/\/)/i.test(text) &&
    !/@import/i.test(text)
  );
}

/** A data: URL's bytes (SVG only; base64 or URL-encoded). */
export function dataUrlBytes(url: string): Uint8Array | null {
  const m = /^data:image\/svg\+xml(;[^,]*)?,(.*)$/is.exec(url);
  if (!m) return null;
  try {
    const text = /;base64/i.test(m[1] ?? "") ? atob(m[2]) : decodeURIComponent(m[2]);
    return new TextEncoder().encode(text);
  } catch {
    return null;
  }
}

/** The largest PNG inside an .ico (modern icons store PNGs; old BMP entries are skipped). */
export function icoLargestPng(b: Uint8Array): Uint8Array | null {
  if (b.length < 6 || u16le(b, 0) !== 0 || u16le(b, 2) !== 1) return null;
  const count = u16le(b, 4);
  let best: { bytes: Uint8Array; side: number } | null = null;
  for (let i = 0; i < count && 6 + i * 16 + 16 <= b.length; i++) {
    const e = 6 + i * 16;
    const size = u32le(b, e + 8);
    const offset = u32le(b, e + 12);
    if (offset + size > b.length || !isPng(b, offset)) continue;
    const side = Math.min(u32be(b, offset + 16), u32be(b, offset + 20));
    if (!best || side > best.side) best = { bytes: b.subarray(offset, offset + size), side };
  }
  return best?.bytes ?? null;
}

/** What a file is and how big, from its first bytes. Null when it isn't an image we can use. */
export function measure(b: Uint8Array): Measured | null {
  if (isPng(b)) return { type: "png", width: u32be(b, 16), height: u32be(b, 20) };
  if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46)
    return { type: "gif", width: u16le(b, 6), height: u16le(b, 8) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    // JPEG: walk the segments to the first frame header (SOF0–SOF15, not DHT / JPG / DAC).
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      const len = u16be(b, i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { type: "jpeg", width: u16be(b, i + 7), height: u16be(b, i + 5) };
      i += 2 + len;
    }
    return null;
  }
  if (b.length > 30 && String.fromCharCode(...b.subarray(0, 4)) === "RIFF") {
    const fourcc = String.fromCharCode(...b.subarray(12, 16));
    if (fourcc === "VP8 ")
      return { type: "webp", width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (fourcc === "VP8L") {
      const bits = u32le(b, 21);
      return { type: "webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (fourcc === "VP8X")
      return {
        type: "webp",
        width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)),
        height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)),
      };
    return null;
  }
  if (b.length > 6 && u16le(b, 0) === 0 && u16le(b, 2) === 1) {
    const png = icoLargestPng(b);
    const m = png ? measure(png) : null;
    return m ? { type: "ico", width: m.width, height: m.height } : null;
  }
  const head = new TextDecoder().decode(b.subarray(0, Math.min(b.length, 4096)));
  if (/<svg\b/i.test(head) || /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg/i.test(head)) {
    const text = new TextDecoder().decode(b);
    const size = svgSize(text);
    return size ? { type: "svg", ...size } : null;
  }
  return null;
}

// ───────────────────────────────────────────── ranking

const aspectOf = (f: Measured) =>
  Math.max(f.width, f.height) / Math.max(1, Math.min(f.width, f.height));
const sideOf = (f: Measured) => (f.type === "svg" ? SVG_SIDE : Math.min(f.width, f.height));
const usable = (f: Measured) => f.type === "svg" || Math.min(f.width, f.height) >= MIN_SIDE;

/** Marks for an avatar, best first: square-ish and large; an SVG counts as large. */
export function rankMarks<T extends Found>(found: readonly T[]): T[] {
  const score = (f: T) =>
    (aspectOf(f) <= SQUARE ? 2000 : 1000) +
    Math.min(sideOf(f), SVG_SIDE) +
    (f.type === "svg" ? 50 : 0) +
    (f.kind === "logo" ? 25 : 0);
  return found
    .filter((f) => usable(f) && aspectOf(f) <= MARK_ASPECT)
    .sort((a, b) => score(b) - score(a));
}

/** The mark for an avatar, or null when nothing fits a square. */
export function pickMark<T extends Found>(found: readonly T[]): T | null {
  return rankMarks(found)[0] ?? null;
}

/** 4 Dec: a site icon makes the client's avatar on its own only from this size (a 32 px favicon doesn't). */
export const MARK_MIN_PX = 128;

/**
 * The client's own marks worth an avatar (4 Dec): square and at least 128 px, or an SVG (sharp at any size).
 * Without one, the avatar is their Instagram picture, else their wordmark on a square (see logo.ts).
 */
export function strongMarks<T extends Found>(found: readonly T[]): T[] {
  return rankMarks(found).filter(
    (f) =>
      aspectOf(f) <= SQUARE && (f.type === "svg" || Math.min(f.width, f.height) >= MARK_MIN_PX),
  );
}

/** The site's wordmark: its own logo that's wider than a square (SVG first, then the widest). */
export function pickWordmark<T extends Found>(found: readonly T[]): T | null {
  return (
    found
      .filter(
        (f) =>
          f.kind === "logo" &&
          usable(f) &&
          f.type !== "ico" &&
          f.type !== "webp" &&
          aspectOf(f) > SQUARE &&
          aspectOf(f) <= MAX_LOGO_ASPECT,
      )
      .sort(
        (a, b) => Number(b.type === "svg") - Number(a.type === "svg") || b.width - a.width,
      )[0] ?? null
  );
}

/** A hex colour for a square's background, or white. */
export const squareBg = (hex: string | null | undefined) =>
  hex && /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : "#FFFFFF";

// ───────────────────────────────────────────── the square's colour (4 Dec: contrast)

const hex6 = (c: string): string | null => {
  const v = c.trim().toLowerCase();
  if (v === "white") return "#FFFFFF";
  if (v === "black") return "#000000";
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/.exec(v);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1];
  return `#${h.toUpperCase()}`;
};

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio of two #RRGGBB colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The colours an SVG draws with (fill / stroke, attributes or styles); none set → black (SVG's default). */
export function svgInkColors(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(
    /(?:fill|stroke)\s*[:=]\s*["']?\s*(#[0-9a-fA-F]{3,8}|white|black)\b/g,
  )) {
    const h = hex6(m[1]);
    if (h) out.add(h);
  }
  return out.size ? [...out] : ["#000000"];
}

/**
 * The square behind a wordmark: the brand's background, unless the wordmark would barely show on it (white on
 * white); then the brand's text colour, then white or ink: the first that reaches 3:1 against the wordmark's
 * colours, else the one with the most contrast.
 */
export function squareColor(ink: readonly string[], bg: string, alt: string | null): string {
  const candidates = [squareBg(bg), ...(alt ? [squareBg(alt)] : []), "#FFFFFF", "#0B0B0C"];
  const score = (c: string) => Math.max(...ink.map((i) => contrastRatio(c, i)));
  return (
    candidates.find((c) => score(c) >= 3) ??
    candidates.reduce((best, c) => (score(c) > score(best) ? c : best))
  );
}

/**
 * An SVG wordmark centred on a padded square in `bg` (4 Dec): the viewBox grows to a square with `pad` of
 * the width on each side, and a rectangle of the brand's background colour fills it.
 */
export function svgOnSquare(text: string, bg: string, pad = 0.16): string {
  const root = /<svg\b[^>]*>/i.exec(text)?.[0];
  const size = svgSize(text);
  if (!root || !size) return text;
  const a = attrs(root);
  const vb = (a.viewbox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [x, y, w, h] =
    vb.length === 4 && vb.every(Number.isFinite) ? vb : [0, 0, size.width, size.height];
  const side = Math.max(w, h) * (1 + 2 * pad);
  const [bx, by] = [x - (side - w) / 2, y - (side - h) / 2].map((n) => +n.toFixed(3));
  const s = +side.toFixed(3);
  const cleaned = root
    .replace(/\s(viewBox|width|height|class|style)\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/<svg\b/i, `<svg viewBox="${bx} ${by} ${s} ${s}" width="512" height="512"`);
  const rect = `<rect x="${bx}" y="${by}" width="${s}" height="${s}" fill="${squareBg(bg)}"/>`;
  return text.replace(root, cleaned + rect);
}

/** An SVG padded to a square (its viewBox grows around the drawing), so round avatars never crop it. */
export function squareSvg(text: string): string {
  const root = /<svg\b[^>]*>/i.exec(text)?.[0];
  const size = svgSize(text);
  if (!root || !size) return text;
  const a = attrs(root);
  const vb = (a.viewbox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [x, y, w, h] =
    vb.length === 4 && vb.every(Number.isFinite) ? vb : [0, 0, size.width, size.height];
  const side = Math.max(w, h);
  const box = [x - (side - w) / 2, y - (side - h) / 2, side, side]
    .map((n) => +n.toFixed(3))
    .join(" ");
  const cleaned = root
    .replace(/\s(viewBox|width|height|class|style)\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/<svg\b/i, `<svg viewBox="${box}" width="${side}" height="${side}"`);
  return text.replace(root, cleaned);
}

/** Brand logos (≤ `max`): the site's own logo (SVG first, then the largest), then the best square mark. */
export function pickBrandLogos<T extends Found>(found: readonly T[], max: number): T[] {
  const logos = found
    .filter((f) => f.kind === "logo" && usable(f) && aspectOf(f) <= MAX_LOGO_ASPECT)
    .sort(
      (a, b) => (b.type === "svg" ? 1 : 0) - (a.type === "svg" ? 1 : 0) || sideOf(b) - sideOf(a),
    );
  const out: T[] = [];
  const add = (f: T | null | undefined) => {
    if (f && out.length < max && !out.some((o) => sameImage(o, f))) out.push(f);
  };
  add(logos[0]);
  add(pickMark(found));
  for (const l of logos.slice(1)) add(l);
  return out;
}

function sameImage(a: Found, b: Found): boolean {
  if (a.url === b.url) return true;
  if (a.bytes.length !== b.bytes.length) return false;
  for (let i = 0; i < a.bytes.length; i++) if (a.bytes[i] !== b.bytes[i]) return false;
  return true;
}

/** Everything one scraped page offers: Firecrawl's branding, the page's own tags, the usual icon paths. */
export function pageCandidates(
  page: {
    branding?: Record<string, unknown> | null;
    metadata?: Record<string, unknown> | null;
    html?: string;
  },
  pageUrl: string,
): Candidate[] {
  return allCandidates(
    brandingCandidates(page.branding, page.metadata, pageUrl),
    htmlCandidates(page.html ?? "", pageUrl),
    conventionalCandidates(pageUrl),
  );
}
