// Brand scan (B2, Figma 18b / 18d / 18g): pure rules for turning a website read + an Instagram page into a
// brand. Tested in brand-scan-logic.test.ts; scan-site/brand.ts does the I/O.
//
// Steps (the browser calls them in order, 18b's live checklist):
//   site    Firecrawl scrape with branding (1 credit): logo(s), colours by role, fonts (or a free stand-in)
//   voice   Groq over the page text (free): voice + 3–5 content pillars
//   photos  ScrapeCreators instagram/user-posts (2 credits): up to 12 of their own photos
//   finish  status to_check: the team confirms or fixes each part (18d)

import type { MappedPost } from "./pull-logic.ts";

export type ScanStep = "site" | "voice" | "photos" | "finish";
export const SCAN_STEPS: readonly ScanStep[] = ["site", "voice", "photos", "finish"];

/** Credits needed to start: website 1 + Instagram 2, with 1 to spare (Firecrawl has no top-ups). */
export const SCAN_FLOOR = 4;
/** Credits needed to (re)try the photos step alone. */
export const PHOTOS_FLOOR = 3;
/** Their own photos kept from one Instagram page. */
export const MAX_SCAN_PHOTOS = 12;
/** Same as the brand-assets bucket limit (as delivered; Instagram images are ≤ 1080 px, rule 8). */
export const PHOTO_MAX_BYTES = 300 * 1024;
export const PHOTO_TYPES = /^image\/(jpeg|webp)\b/;
/** Page text kept for the voice step. */
export const SCAN_TEXT_MAX = 12_000;

export type Role = "text" | "bg" | "primary" | "accent" | "extra";
export type Swatch = { role: Role; hex: string };
export type ScanFont = { family: string; weight: number; original?: string };

export type ScanProblem =
  | { part: "logo"; reason: "none" }
  | { part: "colours"; reason: "few" }
  | { part: "font"; role: "heading" | "body"; original: string }
  | { part: "voice"; reason: "ai" | "no_text" }
  | {
      part: "photos";
      reason: "no_handle" | "not_found" | "blocked" | "none_saved" | "none_on_site";
    };

// ───────────────────────────────────────────── colours

export function normalizeHex(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(s))
    return `#${s
      .split("")
      .map((c) => c + c)
      .join("")
      .toUpperCase()}`;
  if (/^[0-9a-f]{6}$/i.test(s)) return `#${s.toUpperCase()}`;
  // rgb(10, 20, 30) / rgba(…, 1)
  const m = input.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/i,
  );
  if (m && (m[4] === undefined || Number(m[4]) >= 0.99)) {
    const parts = [m[1], m[2], m[3]].map(Number);
    if (parts.every((n) => n <= 255))
      return `#${parts
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()}`;
  }
  return null;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Two colours a person would call "the same" (RGB distance; #0A0A0A ≈ #0B0B0C ≈ #111111). */
export function sameColour(a: string, b: string): boolean {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 28;
}

/**
 * Firecrawl `branding.colors` → a palette by role (18c strip). Background and text first (text is
 * swapped for ink or white if it can't be read on the background); then the brand's own colours
 * (primary, accent, secondary, link) as Primary, Accent, Extra, skipping repeats and anything that
 * is really the text or background colour. A black-and-white site gives just Text + BG (problem
 * "colours few": the team adds the brand colours).
 */
export function paletteFromBranding(colors: Record<string, unknown> | null | undefined): Swatch[] {
  const c = colors ?? {};
  const bg = normalizeHex(c.background) ?? "#FFFFFF";
  let text = normalizeHex(c.textPrimary) ?? normalizeHex(c.text);
  if (!text || sameColour(text, bg) || contrast(text, bg) < 3)
    text = contrast("#0B0B0C", bg) >= contrast("#FFFFFF", bg) ? "#0B0B0C" : "#FFFFFF";
  const out: Swatch[] = [
    { role: "text", hex: text },
    { role: "bg", hex: bg },
  ];
  const roles: Role[] = ["primary", "accent", "extra"];
  for (const key of ["primary", "accent", "secondary", "link", "textSecondary"]) {
    const hex = normalizeHex(c[key]);
    if (!hex || out.some((s) => sameColour(s.hex, hex))) continue;
    if (key === "textSecondary" && Math.abs(luminance(hex) - luminance(text)) < 0.15) continue;
    out.push({ role: roles[out.length - 2], hex });
    if (out.length === 5) break;
  }
  return out;
}

// ───────────────────────────────────────────── fonts

/** Fonts everyone has: shown with a near-identical free stand-in, not as a problem. */
const SYSTEM_SANS =
  /^(arial|helvetica|helvetica neue|segoe ui|system ui|system-ui|-apple-system|blinkmacsystemfont|sans-serif|sf pro( text| display)?|verdana|tahoma|ui-sans-serif)$/i;
const SYSTEM_SERIF = /^(georgia|times|times new roman|serif|ui-serif|garamond)$/i;
const GENERIC = /^(inherit|initial|unset|monospace|cursive|fantasy|emoji|math|var\(.*\))$/i;

/** `"Gilroy", sans-serif` → "Gilroy"; `var(--font)` / generic names → null. Spaces tidied. */
export function cleanFamily(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  for (const part of raw.split(",")) {
    const name = part
      .trim()
      .replace(/^['"]|['"]$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!name || GENERIC.test(name)) continue;
    return name.slice(0, 80);
  }
  return null;
}

/** A family name save_brand accepts (letters, digits, spaces). */
export const safeFamily = (family: string) => /^[A-Za-z0-9][A-Za-z0-9 ]{0,59}$/.test(family);

/**
 * The site's heading and body fonts from Firecrawl `branding` (two shapes seen: `typography.fontFamilies`
 * {heading, primary, body} and a `fonts` list of {family} or strings). Body falls back to the heading
 * font and the other way round.
 */
export function siteFonts(branding: Record<string, unknown> | null | undefined): {
  heading: string | null;
  body: string | null;
} {
  const t = (branding?.typography ?? {}) as Record<string, unknown>;
  const fam = (t.fontFamilies ?? {}) as Record<string, unknown>;
  const list = Array.isArray(branding?.fonts)
    ? (branding!.fonts as unknown[])
        .map((f) =>
          cleanFamily(typeof f === "string" ? f : (f as Record<string, unknown> | null)?.family),
        )
        .filter((f): f is string => !!f)
    : [];
  const heading = cleanFamily(fam.heading) ?? list[0] ?? null;
  const body = cleanFamily(fam.body) ?? cleanFamily(fam.primary) ?? list[1] ?? list[0] ?? null;
  return { heading: heading ?? body, body: body ?? heading };
}

/** A system font → its free stand-in (Arial → Inter); null when it isn't a system font. */
export function systemStandIn(family: string): string | null {
  if (SYSTEM_SANS.test(family)) return "Inter";
  if (SYSTEM_SERIF.test(family)) return "Source Serif 4";
  return null;
}

/** The free font used until the team picks one, when theirs isn't free (18g "pick the closest match"). */
export function standInFor(original: string, role: "heading" | "body"): ScanFont {
  const serif =
    /serif|garamond|caslon|baskerville|didot|bodoni|times|georgia|tiempos|canela|freight|lyon|domaine|playfair|recoleta|chronicle|mercury/i.test(
      original,
    ) && !/sans/i.test(original);
  return {
    family: serif ? "Source Serif 4" : "Inter",
    weight: role === "heading" ? 500 : 400,
    original,
  };
}

/** Weights to try on Google Fonts, best first. */
export const weightsToTry = (role: "heading" | "body") =>
  role === "heading" ? [500, 600, 700, 400] : [400, 500, 300];

export function googleCssUrl(family: string, weight: number): string {
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@${weight}&display=swap`;
}

// ───────────────────────────────────────────── voice + pillars (Groq)

const S = { type: "string" };
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const strings = { type: "array", items: S };

export const VOICE_SCHEMA = {
  name: "brand_voice",
  schema: obj({
    description: S,
    traits: strings,
    words_we_use: strings,
    words_we_avoid: strings,
    sounds_like: S,
    pillars: { type: "array", items: obj({ name: S, description: S }) },
  }),
};

export function voiceSystem(): string {
  return [
    "Facts: Breakthirty is a social media agency; 30reach is its tool; you are Blip. We are writing down a client's brand so the team can make posts that sound like them.",
    "Read their website and describe how the brand talks. Answer in JSON only. Use only what the page shows; don't invent claims, prices or results.",
    "- description: 1–2 plain sentences on how they sound and who they talk to (max 300 characters).",
    "- traits: exactly 3 short traits, 1–2 words each, capitalised (e.g. 'Warm', 'Straight-talking').",
    "- words_we_use: 4–6 single words or short phrases they really use or would use.",
    "- words_we_avoid: 3–6 words they would never say (hype, clichés, or claims a careful brand avoids).",
    "- sounds_like: one short line in their voice, as a post headline (max 120 characters), not copied from the page.",
    "- pillars: 3–5 content pillars: what their posts should be about. name: 1–3 words. description: one short phrase (max 80 characters).",
  ].join("\n");
}

export function voiceUser(site: string, text: string): string {
  return `Website: ${site}\n\nPage:\n${text.slice(0, SCAN_TEXT_MAX)}`;
}

export type ScanVoice = {
  voice: { description: string; traits: string[]; use: string[]; avoid: string[]; sample: string };
  pillars: { id: string; name: string; description: string }[];
};

const clip = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "";

function words(v: unknown, max: number, maxLen: number): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of v) {
    const w = clip(raw, maxLen).replace(/^["“']|["”']$/g, "");
    if (!w || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    out.push(w);
    if (out.length === max) break;
  }
  return out;
}

/** "Myth-busting" → "myth-busting", unique among `taken` (same rule as the Brand page). */
export function pillarId(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "pillar";
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
}

/** Groq's answer → a voice and pillars save_brand accepts (same limits), or null without a description. */
export function validateVoice(raw: unknown): ScanVoice | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const description = clip(r.description, 600);
  if (!description) return null;
  const traits = words(r.traits, 3, 30).map((t) => t.charAt(0).toUpperCase() + t.slice(1));
  const pillars: ScanVoice["pillars"] = [];
  for (const p of Array.isArray(r.pillars) ? r.pillars : []) {
    const name = clip((p as Record<string, unknown>)?.name, 40);
    if (!name || pillars.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
    pillars.push({
      id: pillarId(
        name,
        pillars.map((x) => x.id),
      ),
      name,
      description: clip((p as Record<string, unknown>)?.description, 140),
    });
    if (pillars.length === 5) break;
  }
  return {
    voice: {
      description,
      traits,
      use: words(r.words_we_use, 8, 40),
      avoid: words(r.words_we_avoid, 8, 40),
      sample: clip(r.sounds_like, 200).replace(/^["“]|["”]$/g, ""),
    },
    pillars,
  };
}

// ───────────────────────────────────────────── photos

/** Their newest posts' images (one per post), at most `max`. */
export function photoSources(posts: readonly MappedPost[], max = MAX_SCAN_PHOTOS): string[] {
  const sorted = [...posts].sort((a, b) => (b.posted_at ?? "").localeCompare(a.posted_at ?? ""));
  const out: string[] = [];
  for (const p of sorted) {
    if (!p.thumbnail_source || out.includes(p.thumbnail_source)) continue;
    out.push(p.thumbnail_source);
    if (out.length === max) break;
  }
  return out;
}

/** A ScrapeCreators error code → why there are no photos (18g says it in plain words). */
export function photosProblem(code: string): "not_found" | "blocked" {
  return code === "not_found" ? "not_found" : "blocked";
}

// ───────────────────────────────────────────── scan notes

export type ScanNotes = {
  by?: string;
  started_at?: string;
  finished_at?: string;
  sources?: { website?: string | null; instagram?: string | null; photos?: PhotoSource[] };
  steps?: Partial<Record<Exclude<ScanStep, "finish">, "done" | "failed" | "skipped">>;
  found?: { logos?: number; colours?: number; fonts?: string[]; pillars?: number; photos?: number };
  credits?: number;
  problems?: ScanProblem[];
  text?: string;
  /** B3: fingerprint of the page text (voice is only rewritten when the site's words changed). */
  text_hash?: string;
  /** B3: the site's own font names, to tell a changed site from a font the team picked. */
  site_fonts?: { heading: string | null; body: string | null };
};

/** Replace this part's problems (a retry clears the old ones). */
export function withProblems(
  notes: ScanNotes,
  part: ScanProblem["part"] | ScanProblem["part"][],
  add: ScanProblem[],
): ScanProblem[] {
  const parts = Array.isArray(part) ? part : [part];
  return [...(notes.problems ?? []).filter((p) => !parts.includes(p.part)), ...add];
}

/** One step's outcome merged into the notes. */
export function mergeNotes(notes: ScanNotes, patch: Partial<ScanNotes>): ScanNotes {
  return {
    ...notes,
    ...patch,
    steps: { ...notes.steps, ...patch.steps },
    found: { ...notes.found, ...patch.found },
    credits: (notes.credits ?? 0) + (patch.credits ?? 0),
  };
}

// ───────────────────────────────────────────── Scan again (B3, 18h)

/** sha-256 of a file, lower-case hex (brand_assets.hash). */
export async function sha256Hex(bytes: Uint8Array | string): Promise<string> {
  // a copy backed by a plain ArrayBuffer (what crypto.subtle accepts)
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes.slice();
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The page's words, minus what changes every day (numbers: prices, dates, counts; case; spacing). Same
 * fingerprint → the voice isn't rewritten on Scan again (no Groq call, no noise in 18h).
 */
export function textFingerprint(text: string): Promise<string> {
  return sha256Hex(
    text
      .toLowerCase()
      .replace(/[0-9]+/g, "")
      .replace(/[^\p{L}\s]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

export type ScanVoiceValue = ScanVoice["voice"];
export type PendingPhoto = {
  path: string;
  hash: string;
  bytes: number;
  type: string;
  /** B5: where it came from (older pending scans: Instagram). */
  source?: PhotoSource;
};

/** One row of 18h. Ids are stable so the browser can say which ones to use. */
export type PendingChange =
  | {
      id: "logo";
      old: { bucket: string; path: string } | null;
      path: string;
      hash: string;
      bytes: number;
    }
  | { id: `colour:${Role}`; role: Role; old: string | null; new: string }
  | {
      id: "fonts";
      old: { heading?: ScanFont; body?: ScanFont };
      new: { heading: ScanFont; body: ScanFont };
    }
  | { id: "voice"; old: string; new: ScanVoiceValue }
  | { id: "pillars"; old: string[]; new: ScanVoice["pillars"] }
  | { id: "photos"; items: PendingPhoto[] };

export type Pending = {
  by?: string;
  started_at?: string;
  finished_at?: string;
  sources?: { website?: string | null; instagram?: string | null; photos?: PhotoSource[] };
  steps?: Partial<Record<"site" | "voice" | "photos", "done" | "same" | "failed" | "skipped">>;
  credits?: number;
  changes?: PendingChange[];
  problems?: ScanProblem[];
  text?: string;
  text_hash?: string;
  site_fonts?: { heading: string | null; body: string | null };
};

const ROLE_ORDER: Role[] = ["text", "bg", "primary", "accent", "extra"];

/** A colour per role that's new or clearly different. A role the new scan doesn't have is left alone. */
export function colourChanges(
  current: readonly Swatch[],
  next: readonly Swatch[],
): PendingChange[] {
  const out: PendingChange[] = [];
  for (const role of ROLE_ORDER) {
    const now = next.find((s) => s.role === role);
    if (!now) continue;
    const before = current.find((s) => s.role === role)?.hex ?? null;
    if (before && sameColour(before, now.hex)) continue;
    out.push({ id: `colour:${role}`, role, old: before, new: now.hex });
  }
  return out;
}

const fontName = (f: ScanFont | undefined) => (f ? (f.original ?? f.family).toLowerCase() : "");

/**
 * Did the site's fonts change? Compared with the site's own names from the last scan when we have them
 * (so a font the team picked instead of Gilroy isn't "changed" while the site still uses Gilroy);
 * otherwise with the brand's fonts.
 */
export function fontsChange(
  current: { heading?: ScanFont; body?: ScanFont },
  next: { heading: ScanFont; body: ScanFont },
  before: { heading: string | null; body: string | null } | null | undefined,
  now: { heading: string | null; body: string | null },
): PendingChange | null {
  const changed = before
    ? (before.heading ?? "").toLowerCase() !== (now.heading ?? "").toLowerCase() ||
      (before.body ?? "").toLowerCase() !== (now.body ?? "").toLowerCase()
    : fontName(current.heading) !== fontName(next.heading) ||
      fontName(current.body) !== fontName(next.body);
  return changed ? { id: "fonts", old: current, new: next } : null;
}

const plain = (s: string | undefined) =>
  (s ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The new voice, if it reads differently from the saved one. */
export function voiceChange(
  current: { description?: string },
  next: ScanVoiceValue,
): PendingChange | null {
  return plain(current.description) === plain(next.description)
    ? null
    : { id: "voice", old: current.description ?? "", new: next };
}

/** New pillars, if their names differ (order doesn't matter). */
export function pillarsChange(
  current: readonly { name: string }[],
  next: ScanVoice["pillars"],
): PendingChange | null {
  if (!next.length) return null;
  const key = (list: readonly { name: string }[]) =>
    list
      .map((p) => plain(p.name))
      .sort()
      .join("|");
  return key(current) === key(next)
    ? null
    : { id: "pillars", old: current.map((p) => p.name), new: next };
}

/** Photos whose files we don't have yet. */
export function newPhotos<T extends { hash: string }>(
  found: readonly T[],
  known: ReadonlySet<string>,
): T[] {
  const seen = new Set(known);
  return found.filter((p) => (seen.has(p.hash) ? false : (seen.add(p.hash), true)));
}

/** The palette with the chosen colours put in (role order kept). */
export function applyColours(
  current: readonly Swatch[],
  chosen: readonly PendingChange[],
): Swatch[] {
  const byRole = new Map(current.map((s) => [s.role, s.hex]));
  for (const c of chosen) if ("role" in c) byRole.set(c.role, c.new);
  return ROLE_ORDER.filter((r) => byRole.has(r)).map((role) => ({ role, hex: byRole.get(role)! }));
}

const ROLE_WORD: Record<Role, string> = {
  text: "text colour",
  bg: "background colour",
  primary: "primary colour",
  accent: "accent colour",
  extra: "extra colour",
};

/** "logo", "accent colour", "fonts", "voice", "pillars", "4 photos" (history and toasts). */
export function changeLabel(c: PendingChange): string {
  if (c.id === "photos") return `${c.items.length} ${c.items.length === 1 ? "photo" : "photos"}`;
  if ("role" in c) return ROLE_WORD[c.role];
  return c.id;
}

/** Which brand parts a set of applied changes touches (those are confirmed by whoever applied them). */
export function partsOf(changes: readonly PendingChange[]): ("look" | "voice" | "pillars")[] {
  const out = new Set<"look" | "voice" | "pillars">();
  for (const c of changes) {
    if (c.id === "fonts" || c.id.startsWith("colour:")) out.add("look");
    if (c.id === "voice") out.add("voice");
    if (c.id === "pillars") out.add("pillars");
  }
  return [...out];
}

/** Files a pending scan left in storage (to remove when they're not used). */
export function pendingFiles(
  changes: readonly PendingChange[],
): { bucket: string; path: string }[] {
  return changes.flatMap((c) =>
    c.id === "logo"
      ? [{ bucket: "client-logos", path: c.path }]
      : c.id === "photos"
        ? c.items.map((p) => ({ bucket: "brand-assets", path: p.path }))
        : [],
  );
}

// ───────────────────────────────────────────── Website photos (B5)

/** Where the scan takes photos from (the team picks one or both; Instagram costs 2 credits). */
export type PhotoSource = "website" | "instagram";
export const MAX_SITE_PHOTOS = 8;

/** The team's choice from a request: website and / or Instagram; nothing valid → both (the old default). */
export function photoChoice(v: unknown): PhotoSource[] {
  const list = Array.isArray(v)
    ? (["website", "instagram"] as const).filter((x) => v.includes(x))
    : [];
  return list.length ? [...list] : ["website", "instagram"];
}

/** Page decoration, not photos: background glows, blurs, gradients, patterns, dividers. */
const DECORATION =
  /(^|[-_/])(bg|backgrounds?|glow|blur|gradient|pattern|texture|overlay|divider|shape|wave|noise|grain)([-_.]|$)/i;
const NOT_A_PHOTO =
  /logo|icon|favicon|sprite|badge|payment|visa|master-?card|paypal|amex|apple-?pay|google-?pay|klarna|afterpay|trustpilot|stars?[-_.]|rating|arrow|chevron|caret|placeholder|spacer|pixel|tracking|spinner|loader|flag|emoji|qr-?code|app-?store|google-?play|social|instagram|facebook|tiktok|youtube|twitter|linkedin|pinterest/i;

/**
 * The page's own pictures from its markdown (the scrape we already do, so 0 credits): hero, product and
 * team images. Icons, logos, payment marks, SVG / GIF / ICO and tiny Shopify sizes are left out; Shopify
 * images are asked for at 1000 px. Relative links are made absolute. In page order, no repeats.
 */
export function siteImageCandidates(
  markdown: string,
  pageUrl: string,
  /** The site's logo / icon URLs (from branding): never offered as photos. */
  exclude: readonly string[] = [],
  max = 16,
): string[] {
  const out: string[] = [];
  const pathOf = (u: string) => {
    try {
      const x = new URL(u, pageUrl);
      return `${x.host}${x.pathname}`;
    } catch {
      return u;
    }
  };
  const seen = new Set<string>(exclude.map(pathOf));
  const re = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  for (const m of markdown.matchAll(re)) {
    const [, alt, raw] = m;
    let url: URL;
    try {
      url = new URL(raw, pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    if (/\.(svg|gif|ico)$/i.test(url.pathname)) continue;
    if (NOT_A_PHOTO.test(url.pathname) || NOT_A_PHOTO.test(alt)) continue;
    const file = url.pathname.split("/").pop() ?? "";
    if (DECORATION.test(file.replace(/\.[a-z0-9]+$/i, ""))) continue;
    const shopify = url.pathname.includes("/cdn/shop/") || url.host === "cdn.shopify.com";
    if (shopify) {
      // Old Shopify size suffixes ("_300x", "_96x", "_small") are part of the file name: drop them
      // and ask for 1000 px instead.
      url.pathname = url.pathname.replace(
        /_(\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?=\.[a-z0-9]+$)/i,
        "",
      );
      const w = Number(url.searchParams.get("width") ?? url.searchParams.get("w") ?? 0);
      if (w && w < 300) continue;
      url.searchParams.set("width", "1000");
      url.searchParams.delete("height");
      url.searchParams.delete("crop");
    }
    const key = `${url.host}${url.pathname}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url.toString());
    if (out.length === max) break;
  }
  return out;
}

/** Width and height from a JPEG, PNG or WebP file's header (no decoding); null if it can't tell. */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const le24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (b[0] === 0x89 && b[1] === 0x50) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return b.length >= 24 ? { width: dv.getUint32(16), height: dv.getUint32(20) } : null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      const len = u16(i + 2);
      // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { height: u16(i + 5), width: u16(i + 7) };
      i += 2 + len;
    }
    return null;
  }
  const tag = String.fromCharCode(...b.slice(0, 4), ...b.slice(8, 12));
  if (tag === "RIFFWEBP" && b.length >= 30) {
    const chunk = String.fromCharCode(...b.slice(12, 16));
    if (chunk === "VP8 ") return { width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") return { width: le24(24) + 1, height: le24(27) + 1 };
  }
  return null;
}

/** Big enough to be a real photo (not a thumbnail or a thin banner strip). */
export const sitePhotoOk = (s: { width: number; height: number } | null) =>
  !!s &&
  Math.min(s.width, s.height) >= 300 &&
  Math.max(s.width, s.height) >= 500 &&
  Math.max(s.width, s.height) / Math.min(s.width, s.height) <= 3.5;

// ───────────────────────────────────────────── photo or not? (B5 fix, 2 Dec)

export type PixelVariety = {
  /** Spread of brightness (0–255): ~0 for a blank or flat image. */
  lumaStd: number;
  /** Mean brightness change between neighbouring pixels: low for flat fills and smooth gradients. */
  detail: number;
  /** Different colours (16 levels per channel): photos have hundreds, icons and illustrations few. */
  colours: number;
  /** Share of pixels in the most common colour: high for a background, a fill or an icon on white. */
  topShare: number;
};

/** Measures an RGBA image (already shrunk, e.g. 48 × 48). Transparent pixels count as white. */
export function pixelVariety(rgba: ArrayLike<number>, width: number, height: number): PixelVariety {
  const n = width * height;
  const luma = new Float32Array(n);
  const bins = new Map<number, number>();
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const [r, g, b] = [0, 1, 2].map((k) => rgba[i * 4 + k] * a + 255 * (1 - a));
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    luma[i] = y;
    sum += y;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    bins.set(key, (bins.get(key) ?? 0) + 1);
  }
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) sq += (luma[i] - mean) ** 2;
  let diff = 0;
  let pairs = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x + 1 < width) {
        diff += Math.abs(luma[i] - luma[i + 1]);
        pairs++;
      }
      if (y + 1 < height) {
        diff += Math.abs(luma[i] - luma[i + width]);
        pairs++;
      }
    }
  return {
    lumaStd: Math.sqrt(sq / n),
    detail: pairs ? diff / pairs : 0,
    colours: bins.size,
    topShare: Math.max(...bins.values()) / n,
  };
}

/**
 * A real photo, not a blank / flat background, a smooth gradient, or an icon / illustration (few colours,
 * one colour filling most of it). Thresholds set on real site and Instagram images (2 Dec).
 */
export function looksLikePhoto(v: PixelVariety): boolean {
  if (v.lumaStd < 12 || v.detail < 3) return false; // blank, flat, a smooth gradient
  if (v.topShare > 0.75) return false; // nearly all one colour: a logo / icon on white, a fill
  // Few colours AND little detail: a flat illustration or a text card. (Black-and-white photos have few
  // colours but lots of detail; small product shots have little detail but many colours.)
  if (v.colours < 60 && v.detail < 12) return false;
  return true;
}
