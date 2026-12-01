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
  | { part: "photos"; reason: "no_handle" | "not_found" | "blocked" | "none_saved" };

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
  sources?: { website?: string | null; instagram?: string | null };
  steps?: Partial<Record<Exclude<ScanStep, "finish">, "done" | "failed" | "skipped">>;
  found?: { logos?: number; colours?: number; fonts?: string[]; pillars?: number; photos?: number };
  credits?: number;
  problems?: ScanProblem[];
  text?: string;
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
