// Design DNA (2 Dec 2026, Fatima's item 6): a richer design profile than palette + fonts, written by Groq
// (free) from what we already have: the homepage screenshot (top part, cropped in the browser), the brand's
// colours and fonts, and the page's HTML / CSS (a plain fetch: sizes, weights, radii, spacing it really
// uses). Pure rules for scan-site `mode: "dna"`; tested in design-dna-logic.test.ts.
//
// Stored on brands.design_dna (migration 20261214120000_design_dna.sql). Studio's "design as code" spike
// (Fatima's item 7) feeds it to the model that writes a post as SVG.

export type TypeRole = {
  /** "Display", "Heading", "Subheading", "Body", "Label"… */
  role: string;
  /** px at desktop width. */
  size: number;
  weight: number;
  case: "upper" | "title" | "sentence" | "lower";
  /** "tight", "normal", "wide". */
  tracking: string;
};

export type DesignDna = {
  /** One line: the brand's look in plain words. */
  summary: string;
  type: { scale: TypeRole[]; hierarchy: string };
  spacing: { base: number; rhythm: string };
  radii: { small: number; large: number; style: string };
  /** How things are laid out: 3–5 short patterns. */
  composition: string[];
  do: string[];
  dont: string[];
  imageStyle: { recipe: string; lighting: string; subjects: string; treatment: string };
  /** What it was written from (shown on the Brand page). */
  from: { screenshot: boolean; css: boolean };
  madeAt: string;
};

/** The facts read from the page's HTML and CSS: each a value and how often it appears, most used first. */
export type CssFacts = {
  fontSizes: [number, number][];
  weights: [number, number][];
  radii: [number, number][];
  spacing: [number, number][];
  tracking: [string, number][];
  uppercase: number;
  shadows: number;
  /** Rules / classes read: 0 means the page gave us nothing. */
  rules: number;
};

const ROOT_PX = 16;
const TOP = 8;

/** "1.25rem" → 20, "18px" → 18, "clamp(2rem, 5vw, 3.5rem)" → 56 (the largest fixed size). */
export function toPx(value: string): number | null {
  const nums = [...value.matchAll(/(-?\d*\.?\d+)(px|rem|em)\b/g)].map(
    (m) => Number(m[1]) * (m[2] === "px" ? 1 : ROOT_PX),
  );
  if (!nums.length) return null;
  const px = Math.max(...nums);
  return Number.isFinite(px) && px > 0 && px < 400 ? Math.round(px * 10) / 10 : null;
}

const WEIGHT_WORDS: Record<string, number> = {
  thin: 100,
  extralight: 200,
  light: 300,
  normal: 400,
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  extrabold: 800,
  black: 900,
};

/** Tailwind's default type scale (px) and its spacing unit, for sites built with utility classes. */
const TW_TEXT: Record<string, number> = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
  "4xl": 36,
  "5xl": 48,
  "6xl": 60,
  "7xl": 72,
  "8xl": 96,
  "9xl": 128,
};
const TW_ROUNDED: Record<string, number> = {
  none: 0,
  sm: 2,
  "": 4,
  md: 6,
  lg: 8,
  xl: 12,
  "2xl": 16,
  "3xl": 24,
  full: 9999,
};

function count<T>(map: Map<T, number>, key: T | null) {
  if (key === null) return;
  map.set(key, (map.get(key) ?? 0) + 1);
}
const top = <T>(map: Map<T, number>, n = TOP): [T, number][] =>
  [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

/**
 * What the page's own CSS (inline <style>, style="…" and fetched stylesheets) and utility classes use.
 * Values are counted, not judged: Groq turns them into a type scale and spacing rhythm.
 */
export function cssFacts(html: string, css: readonly string[] = []): CssFacts {
  const sizes = new Map<number, number>();
  const weights = new Map<number, number>();
  const radii = new Map<number, number>();
  const spacing = new Map<number, number>();
  const tracking = new Map<string, number>();
  let uppercase = 0;
  let shadows = 0;
  let rules = 0;

  const styleBlocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1]);
  const inline = [...html.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
  const text = [...styleBlocks, ...inline, ...css].join("\n").slice(0, 1_500_000);

  for (const m of text.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)/gi)) {
    const prop = m[1].toLowerCase();
    const value = m[2].trim().toLowerCase();
    if (value.startsWith("var(") && !/\d/.test(value)) continue;
    rules++;
    if (prop === "font-size") count(sizes, toPx(value));
    else if (prop === "font-weight") {
      const w = /^\d{3}$/.test(value) ? Number(value) : (WEIGHT_WORDS[value] ?? null);
      count(weights, w);
    } else if (prop === "border-radius") {
      if (/(^|\s)(50%|9999px|999px|100px|100vw)/.test(value)) count(radii, 9999);
      else count(radii, toPx(value.split(/\s+/)[0] ?? ""));
    } else if (
      /^(padding|margin|gap|row-gap|column-gap)(-(top|bottom|left|right|block|inline))?$/.test(prop)
    ) {
      for (const part of value.split(/\s+/)) {
        const px = toPx(part);
        if (px && px >= 2 && px <= 200) count(spacing, px);
      }
    } else if (prop === "letter-spacing") {
      const v = value.match(/-?\d*\.?\d+(em|px|rem)/)?.[0];
      if (v) count(tracking, v);
    } else if (prop === "text-transform" && value.startsWith("uppercase")) uppercase++;
    else if (prop === "box-shadow" && value !== "none") shadows++;
  }

  // Utility classes (Tailwind-style sites): text-2xl, font-semibold, rounded-xl, p-6, gap-4, uppercase.
  for (const m of html.matchAll(/\sclass\s*=\s*"([^"]*)"/gi)) {
    for (const raw of m[1].split(/\s+/)) {
      const cls = raw.replace(/^[a-z0-9]+:/i, ""); // md:text-4xl → text-4xl
      let t: RegExpMatchArray | null;
      if ((t = cls.match(/^text-(xs|sm|base|lg|[2-9]?xl)$/))) count(sizes, TW_TEXT[t[1]] ?? null);
      else if ((t = cls.match(/^text-\[(\d+(?:\.\d+)?(?:px|rem))\]$/))) count(sizes, toPx(t[1]));
      else if (
        (t = cls.match(
          /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/,
        ))
      )
        count(weights, WEIGHT_WORDS[t[1]] ?? null);
      else if ((t = cls.match(/^rounded(?:-(none|sm|md|lg|xl|2xl|3xl|full))?$/)))
        count(radii, TW_ROUNDED[t[1] ?? ""] ?? null);
      else if (
        (t = cls.match(
          /^(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|gap|gap-x|gap-y|space-y|space-x)-(\d+(?:\.5)?)$/,
        ))
      )
        count(spacing, Number(t[1]) * 4 || null);
      else if (cls === "uppercase") uppercase++;
      else if (/^shadow(-|$)/.test(cls) && cls !== "shadow-none") shadows++;
      else if ((t = cls.match(/^tracking-(tighter|tight|normal|wide|wider|widest)$/)))
        count(tracking, t[1]);
      else continue;
      rules++;
    }
  }

  return {
    fontSizes: top(sizes),
    weights: top(weights, 5),
    radii: top(radii, 5),
    spacing: top(spacing),
    tracking: top(tracking, 4),
    uppercase,
    shadows,
    rules,
  };
}

/** Stylesheets the page links to, as absolute URLs (at most `max`; print-only sheets skipped). */
export function stylesheetUrls(html: string, pageUrl: string, max = 3): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/rel\s*=\s*["']?[^"'>]*stylesheet/i.test(tag) || /media\s*=\s*["']?print/i.test(tag))
      continue;
    const href = tag.match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    try {
      const url = new URL(href.replace(/&amp;/g, "&"), pageUrl);
      if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      if (/fonts\.googleapis\.com|use\.typekit|fonts\.bunny/.test(url.host)) continue; // fonts only
      if (!out.includes(url.href)) out.push(url.href);
    } catch {
      // skip
    }
    if (out.length >= max) break;
  }
  return out;
}

// ───────────────────────────────────────────── Groq

const S = { type: "string" };
const N = { type: "number" };
const LIST = { type: "array", items: S };
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const DNA_SCHEMA = {
  name: "design_dna",
  schema: obj({
    summary: S,
    type: obj({
      scale: {
        type: "array",
        items: obj({
          role: S,
          size: N,
          weight: N,
          case: { type: "string", enum: ["upper", "title", "sentence", "lower"] },
          tracking: S,
        }),
      },
      hierarchy: S,
    }),
    spacing: obj({ base: N, rhythm: S }),
    radii: obj({ small: N, large: N, style: S }),
    composition: LIST,
    do: LIST,
    dont: LIST,
    image_style: obj({ recipe: S, lighting: S, subjects: S, treatment: S }),
  }),
};

export function dnaSystem(withImage: boolean): string {
  return [
    "You are Blip, art director at Breakthirty, a social media agency. Write a brand's Design DNA: the rules a designer needs to make Instagram posts that look like this brand. Answer in JSON only.",
    withImage
      ? "You get the top of the brand's homepage as an image, plus facts read from its CSS. Trust what you see for composition and image style; use the CSS numbers for sizes, radii and spacing."
      : "You get facts read from the brand's CSS (no image). Say only what the facts support.",
    "summary: one plain sentence (≤ 20 words) on the look.",
    "type.scale: 3–5 roles from biggest to smallest (Display, Heading, Subheading, Body, Label), each with size in px, weight (100–900), case and tracking (tight / normal / wide). type.hierarchy: one sentence on how size and weight build hierarchy.",
    "spacing.base: the base unit in px (often 4 or 8); spacing.rhythm: one sentence (tight / airy, how much room around blocks).",
    "radii: small and large corner radius in px (9999 = pill), style: one short phrase (sharp, soft, pill buttons…).",
    "composition: 3–5 short patterns (≤ 12 words each), e.g. 'Big headline left, photo bleeding off the right'.",
    "do / dont: 4–6 each, short and concrete, for social posts in this brand's style.",
    "image_style: recipe (one sentence a photographer or image model could follow), lighting, subjects, treatment (filters, crops, overlays). If no photos are visible, say what would fit.",
    "No brand names, no hex codes you weren't given, no guesses about the company.",
  ].join("\n");
}

export function dnaUser(input: {
  palette: readonly { hex: string; role?: string }[];
  fonts: { heading?: string | null; body?: string | null };
  facts: CssFacts | null;
}): string {
  const f = input.facts;
  const pairs = <T>(list: [T, number][], unit = "") =>
    list.map(([v, n]) => `${v === 9999 ? "pill" : v}${v === 9999 ? "" : unit}×${n}`).join(", ") ||
    "none read";
  return [
    `Colours: ${input.palette.map((p) => `${p.hex}${p.role ? ` (${p.role})` : ""}`).join(", ") || "unknown"}`,
    `Fonts: heading ${input.fonts.heading || "unknown"}, body ${input.fonts.body || "unknown"}`,
    f && f.rules > 0
      ? [
          "CSS facts (value×times used):",
          `font sizes ${pairs(f.fontSizes, "px")}`,
          `weights ${pairs(f.weights)}`,
          `radii ${pairs(f.radii, "px")}`,
          `spacing ${pairs(f.spacing, "px")}`,
          `letter-spacing ${pairs(f.tracking)}`,
          `uppercase ×${f.uppercase}, shadows ×${f.shadows}`,
        ].join("\n")
      : "CSS facts: none (the page couldn't be read).",
  ].join("\n");
}

const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
const num = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};
const lines = (v: unknown, max: number, chars = 90) =>
  (Array.isArray(v) ? v : [])
    .map((x) => str(x, chars))
    .filter(Boolean)
    .slice(0, max);
const CASES = new Set(["upper", "title", "sentence", "lower"]);

/** Groq's answer → a DesignDna, or null when the important parts are missing. Never trusts sizes blindly. */
export function validateDna(
  raw: unknown,
  from: DesignDna["from"],
  madeAt = new Date().toISOString(),
): DesignDna | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const t = (r.type ?? {}) as Record<string, unknown>;
  const scale = (Array.isArray(t.scale) ? t.scale : [])
    .map((x) => {
      const s = (x ?? {}) as Record<string, unknown>;
      const role = str(s.role, 24);
      if (!role) return null;
      return {
        role,
        size: num(s.size, 8, 200, 16),
        weight: Math.round(num(s.weight, 100, 900, 400) / 100) * 100,
        case: (CASES.has(String(s.case)) ? s.case : "sentence") as TypeRole["case"],
        tracking: str(s.tracking, 16) || "normal",
      };
    })
    .filter((x): x is TypeRole => !!x)
    .sort((a, b) => b.size - a.size)
    .slice(0, 5);
  const sp = (r.spacing ?? {}) as Record<string, unknown>;
  const rd = (r.radii ?? {}) as Record<string, unknown>;
  const im = (r.image_style ?? {}) as Record<string, unknown>;
  const dna: DesignDna = {
    summary: str(r.summary, 160),
    type: { scale, hierarchy: str(t.hierarchy, 200) },
    spacing: { base: num(sp.base, 2, 32, 8), rhythm: str(sp.rhythm, 200) },
    radii: {
      small: num(rd.small, 0, 9999, 4),
      large: num(rd.large, 0, 9999, 12),
      style: str(rd.style, 60),
    },
    composition: lines(r.composition, 5),
    do: lines(r.do, 6),
    dont: lines(r.dont, 6),
    imageStyle: {
      recipe: str(im.recipe, 240),
      lighting: str(im.lighting, 80),
      subjects: str(im.subjects, 120),
      treatment: str(im.treatment, 120),
    },
    from,
    madeAt,
  };
  return dna.summary && dna.type.scale.length >= 2 && dna.do.length && dna.dont.length ? dna : null;
}

/** The DNA as a short brief for another model (Studio "design as code"): ≈ 250 tokens. */
export function dnaBrief(d: DesignDna): string {
  return [
    `Look: ${d.summary}`,
    `Type: ${d.type.scale.map((s) => `${s.role} ${s.size}px/${s.weight} ${s.case}${s.tracking !== "normal" ? ` ${s.tracking}` : ""}`).join("; ")}. ${d.type.hierarchy}`,
    `Spacing: base ${d.spacing.base}px. ${d.spacing.rhythm}`,
    `Corners: ${d.radii.small}px / ${d.radii.large === 9999 ? "pill" : `${d.radii.large}px`} (${d.radii.style})`,
    `Composition: ${d.composition.join("; ")}`,
    `Do: ${d.do.join("; ")}`,
    `Don't: ${d.dont.join("; ")}`,
    `Images: ${d.imageStyle.recipe}`,
  ].join("\n");
}

/** The DNA for Design with Blip, every turn: the parts that change a post (≈ 130 tokens). */
export function dnaBriefShort(d: DesignDna): string {
  const big = d.type.scale[0];
  return [
    `Look: ${d.summary}`,
    big
      ? `Headlines: ${big.weight >= 600 ? "heavy" : "light"}${big.case === "upper" ? ", capitals" : ""}.`
      : "",
    `Corners: ${d.radii.style || `${d.radii.small}px`}.`,
    d.composition.length ? `Layouts: ${d.composition.slice(0, 2).join("; ")}.` : "",
    `Do: ${d.do.slice(0, 3).join("; ")}. Don't: ${d.dont.slice(0, 3).join("; ")}.`,
  ]
    .filter(Boolean)
    .join("\n");
}
