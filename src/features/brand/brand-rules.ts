// Brand (B1, Figma 18a–18f, M26): the brand's shape and its rules. Pure; tested in brand-rules.test.ts.
// The database checks the same limits again in save_brand() (supabase/migrations/*_brand.sql).

export type PaletteRole = "text" | "bg" | "primary" | "accent" | "extra";
export type Swatch = { role: PaletteRole; hex: string };
export type BrandFont = { family: string; weight: number };
export type BrandFonts = { heading: BrandFont; body: BrandFont };
export type Voice = {
  description: string;
  traits: string[];
  use: string[];
  avoid: string[];
  sample: string;
};
export type Pillar = { id: string; name: string; description: string };
export type BrandPart = "look" | "voice" | "pillars" | "rules";
export type Confirmation = { by: string | null; at: string };
export type StarterLookId = "clean" | "bold" | "warm" | "playful" | "editorial" | "minimal";

export type Brand = {
  client_id: string;
  status: "none" | "scanning" | "to_check" | "ready";
  source: "scan" | "starter" | "manual" | null;
  starter_look: StarterLookId | null;
  palette: Swatch[];
  fonts: Partial<BrandFonts>;
  voice: Partial<Voice>;
  pillars: Pillar[];
  confirmed: Partial<Record<BrandPart, Confirmation>>;
  updated_at: string;
};

/** The palette rows, in order (18c hero strip, 18e Edit look). Text and background are required. */
export const ROLES: { role: PaletteRole; label: string; required: boolean }[] = [
  { role: "text", label: "Text", required: true },
  { role: "bg", label: "Background", required: true },
  { role: "primary", label: "Primary", required: false },
  { role: "accent", label: "Accent", required: false },
  { role: "extra", label: "Extra", required: false },
];
/** Mono labels on the hero strip: "TEXT", "BG", "PRIMARY"… */
export const ROLE_SHORT: Record<PaletteRole, string> = {
  text: "Text",
  bg: "BG",
  primary: "Primary",
  accent: "Accent",
  extra: "Extra",
};

export const LIMITS = {
  description: 600,
  sample: 200,
  traits: 5,
  trait: 30,
  words: 15,
  word: 40,
  pillars: 6,
  pillarName: 40,
  pillarDescription: 140,
} as const;

// ───────────────────────────────────────────── colours

/** "#abc", "abc", "#a1b2c3" → "#AABBCC" / "#A1B2C3"; anything else → null. */
export function normalizeHex(input: string | null | undefined): string | null {
  const s = (input ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(s))
    return `#${s
      .split("")
      .map((c) => c + c)
      .join("")
      .toUpperCase()}`;
  if (/^[0-9a-f]{6}$/i.test(s)) return `#${s.toUpperCase()}`;
  return null;
}

export const colorOf = (palette: readonly Swatch[], role: PaletteRole): string | undefined =>
  palette.find((s) => s.role === role)?.hex;

/** WCAG 2.x relative luminance of "#RRGGBB". */
export function luminance(hex: string): number {
  const n = normalizeHex(hex);
  if (!n) return 0;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** AA = normal text (≥ 4.5), large = large text only (≥ 3), low = hard to read. */
export type ContrastLevel = "aa" | "large" | "low";
export function contrastLevel(ratio: number): ContrastLevel {
  return ratio >= 4.5 ? "aa" : ratio >= 3 ? "large" : "low";
}

/** The live check beside a colour in Edit look (18e: "AA on cream ✓"). */
export function contrastNote(fg: string, bg: string): { level: ContrastLevel; text: string } {
  const level = contrastLevel(contrastRatio(fg, bg));
  return {
    level,
    text:
      level === "aa"
        ? "AA on background ✓"
        : level === "large"
          ? "Large text only"
          : "Hard to read on background",
  };
}

/** Ink or white, whichever reads better on `hex` (labels on the hero colour strip). */
export function readableOn(hex: string): "#0B0B0C" | "#FFFFFF" {
  return contrastRatio("#0B0B0C", hex) >= contrastRatio("#FFFFFF", hex) ? "#0B0B0C" : "#FFFFFF";
}

/** Palette rows in role order, empty roles left out. */
export function cleanPalette(rows: { role: PaletteRole; hex: string }[]): Swatch[] {
  return ROLES.flatMap(({ role }) => {
    const hex = normalizeHex(rows.find((r) => r.role === role)?.hex);
    return hex ? [{ role, hex }] : [];
  });
}

/** What's wrong with a look before saving, or null (mirrors save_brand). */
export function lookProblem(palette: Swatch[], fonts: Partial<BrandFonts>): string | null {
  if (!colorOf(palette, "text")) return "A text colour is needed.";
  if (!colorOf(palette, "bg")) return "A background colour is needed.";
  if (!fonts.heading?.family || !fonts.body?.family) return "Pick a heading and a body font.";
  return null;
}

// ───────────────────────────────────────────── voice, pillars

/** "plan, clinician; real\nsupport" → ["plan", "clinician", "real", "support"]: trimmed, no repeats. */
export function parseWords(
  text: string,
  max: number = LIMITS.words,
  maxLen: number = LIMITS.word,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,;\n]/)) {
    const w = raw.trim().replace(/\s+/g, " ").slice(0, maxLen);
    if (!w || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    out.push(w);
    if (out.length === max) break;
  }
  return out;
}

export const wordsText = (words: readonly string[] | undefined) => (words ?? []).join(", ");

/** A voice ready to save, or a reason it can't be. */
export function cleanVoice(v: {
  description: string;
  traits: string;
  use: string;
  avoid: string;
  sample: string;
}): { voice: Voice } | { problem: string } {
  const description = v.description.trim().slice(0, LIMITS.description);
  if (!description) return { problem: "Describe how they sound in a sentence or two." };
  return {
    voice: {
      description,
      traits: parseWords(v.traits, LIMITS.traits, LIMITS.trait),
      use: parseWords(v.use),
      avoid: parseWords(v.avoid),
      sample: v.sample
        .trim()
        .replace(/^["“]|["”]$/g, "")
        .slice(0, LIMITS.sample),
    },
  };
}

/** "Myth-busting" → "myth-busting"; unique among `taken`. */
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

/** Pillar rows ready to save: named ones only, ids kept or made, at most 6. */
export function cleanPillars(rows: { id?: string; name: string; description: string }[]): Pillar[] {
  const out: Pillar[] = [];
  for (const r of rows) {
    const name = r.name.trim().slice(0, LIMITS.pillarName);
    if (!name) continue;
    const taken = out.map((p) => p.id);
    const id =
      r.id && /^[a-z0-9-]{1,40}$/.test(r.id) && !taken.includes(r.id)
        ? r.id
        : pillarId(name, taken);
    out.push({ id, name, description: r.description.trim().slice(0, LIMITS.pillarDescription) });
    if (out.length === LIMITS.pillars) break;
  }
  return out;
}

// ───────────────────────────────────────────── states and summaries

/** 18a until the brand has been started (by hand, a starter look or a scan). */
export const isSetUp = (b: Brand | null | undefined): b is Brand => !!b && b.status !== "none";

/** Studio makes posts once Look and Voice are confirmed (Pillars and Rules are optional). */
export const studioReady = (b: Brand | null | undefined) =>
  !!b?.confirmed.look && !!b?.confirmed.voice;

export const hasVoice = (b: Brand | null | undefined) => !!b?.voice.description?.trim();

/** M26 row: "Warm, straight-talking, medically careful". */
export function voiceSummary(voice: Partial<Voice>): string {
  const traits = voice.traits ?? [];
  if (!traits.length) return voice.description?.trim() ? "Described" : "Not written yet";
  return traits.map((t, i) => (i === 0 ? t : t.toLowerCase())).join(", ");
}

/** M26 row: "4 pillars · Myth-busting, Real stories…". */
export function pillarsSummary(pillars: readonly Pillar[]): string {
  if (!pillars.length) return "None yet";
  const names = pillars
    .slice(0, 2)
    .map((p) => p.name)
    .join(", ");
  return `${pillars.length} ${pillars.length === 1 ? "pillar" : "pillars"} · ${names}${pillars.length > 2 ? "…" : ""}`;
}

/** Font list for the hero ("HEADINGS · FRAUNCES") and M26 ("FRAUNCES · INTER TIGHT"). */
export const fontPair = (fonts: Partial<BrandFonts>) =>
  [fonts.heading?.family, fonts.body?.family].filter(Boolean).join(" · ");

// ───────────────────────────────────────────── Brand in action

export type SamplePost = {
  kind: "cover" | "stat" | "list";
  bgRole: PaletteRole;
  headline: string;
  small?: string;
  items?: string[];
};

/**
 * The three sample posts (18c "Brand in action"; M26 shows two), made from the brand's own words: the
 * "sounds like" line, the first pillar and the pillar list. Placeholders where those are still empty.
 * Shuffle rotates which sample is the big one and which brand colour the second sits on. Studio's real
 * templates replace these in S1.
 */
export function samplePosts(brand: Brand, turn: number): SamplePost[] {
  const tints = (["primary", "accent", "extra"] as const).filter((r) => colorOf(brand.palette, r));
  const tint: PaletteRole = tints.length ? tints[turn % tints.length] : "bg";
  const pillar = brand.pillars[0];
  const samples: SamplePost[] = [
    {
      kind: "cover",
      bgRole: "bg",
      headline: brand.voice.sample?.trim() || "Your headline goes right here",
    },
    {
      kind: "cover",
      bgRole: tint,
      headline: pillar?.name ?? "Your headline goes right here",
      small: pillar?.description || undefined,
    },
    {
      kind: "list",
      bgRole: "bg",
      headline: brand.pillars.length ? "What we post about" : "Three things to know",
      items: brand.pillars.length
        ? brand.pillars.map((p) => p.name)
        : ["Your first point", "Your second point", "Your third point"],
    },
  ];
  const n = turn % samples.length;
  return [...samples.slice(n), ...samples.slice(0, n)];
}
