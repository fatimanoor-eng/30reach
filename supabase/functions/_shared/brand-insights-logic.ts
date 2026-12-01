// Brand B4 (Figma 18c): "Next to competitors" and pillar stats. Pure rules for brand-insights; tested in
// brand-insights-logic.test.ts.
//
// Spike 1 Dec (INTEGRATIONS › Groq vision): qwen/qwen3.8-27b reads ONE contact sheet (a row of top posts per
// brand) as well as separate images, for ~1K prompt tokens; separate images cost ~2K tokens each against
// the free 8K tokens / minute (7K input). So: one sheet, one vision call per pull.

export const VISION_MODEL = "qwen/qwen3.8-27b";
export const MAX_ROWS = 9; // the client + up to 8 competitors
export const MAX_CAPTIONS = 80;
export const CAPTION_CHARS = 200;
/** A format needs this many posts in a pillar to "win" there. */
export const MIN_FORMAT_POSTS = 2;
/** The sheet the browser sends (base64 JPEG / WebP). */
export const MAX_SHEET_BYTES = 1_500_000;

const S = { type: "string" };
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

// ───────────────────────────────────────────── style words (vision)

export const STYLE_SCHEMA = {
  name: "brand_looks",
  schema: obj({
    rows: { type: "array", items: obj({ row: { type: "integer" }, style: S }) },
  }),
};

export function styleSystem(): string {
  return [
    "You describe how brands' Instagram posts LOOK, for a social media team. Answer in JSON only.",
    "Each row of the image is one brand's top posts, labelled Row 1, Row 2…",
    "style: 2–4 lower-case words naming what the pictures mostly are, e.g. 'studio product shots', 'doctor portraits', 'food photos', 'illustrations', 'text on photos', 'moody body close-ups'.",
    "Only what you can see. No brand guesses, no judgement, no colours.",
  ].join("\n");
}

export function styleUser(rows: number): string {
  return `The image has ${rows} rows. Return one entry per row, in order: {"rows": [{"row": 1, "style": "…"}, …]}.`;
}

/** Style words per row (index 0 = Row 1); "" where the model gave nothing usable. */
export function validateStyles(raw: unknown, rows: number): string[] | null {
  const list = (raw as { rows?: unknown })?.rows;
  if (!Array.isArray(list)) return null;
  const out = Array.from({ length: rows }, () => "");
  for (const item of list) {
    const r = item as { row?: unknown; style?: unknown };
    const i = Number(r.row) - 1;
    if (!Number.isInteger(i) || i < 0 || i >= rows || typeof r.style !== "string") continue;
    out[i] = r.style
      .toLowerCase()
      .replace(/[^a-z0-9 &'+-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .slice(0, 5)
      .join(" ")
      .slice(0, 40);
  }
  return out.some(Boolean) ? out : null;
}

// ───────────────────────────────────────────── pillar labels + Blip's note (text)

export type Pillar = { id: string; name: string; description: string };
export type LookRow = { name: string; colours: string; style: string; client: boolean };

export const LABEL_SCHEMA = {
  name: "pillar_labels",
  schema: obj({
    labels: { type: "array", items: obj({ i: { type: "integer" }, pillar: S }) },
    note: S,
  }),
};

export function labelSystem(): string {
  return [
    "Facts: Breakthirty is a social media agency; 30reach is its tool; you are Blip, its friendly helper. Answer in JSON only.",
    "1) labels: for each numbered caption, the id of the client's content pillar it is about, or 'other'. Use only the ids given.",
    "2) note: 1–2 short plain sentences (max 220 characters) for the team: how the client's look compares with the competitors' (colours and style), what stands out, and what to lean into. Name brands as given. No hype, no emoji, no claims about results.",
  ].join("\n");
}

export function labelUser(
  client: string,
  pillars: readonly Pillar[],
  rows: readonly LookRow[],
  captions: readonly string[],
): string {
  const p = pillars.map((x) => `- ${x.id}: ${x.name}${x.description ? ` (${x.description})` : ""}`);
  const looks = rows.map(
    (r) =>
      `- ${r.name}${r.client ? " (the client)" : ""}: ${r.colours || "colours unknown"}${r.style ? ` · ${r.style}` : ""}`,
  );
  const c = captions.map((t, i) => `${i}: ${t.replace(/\s+/g, " ").slice(0, CAPTION_CHARS)}`);
  return [
    `Client: ${client}`,
    `Pillars:\n${p.join("\n") || "- (none)"}`,
    `How each brand looks:\n${looks.join("\n")}`,
    `Competitors' top post captions:\n${c.join("\n")}`,
  ].join("\n\n");
}

/** Pillar id per caption (null = other / unknown) and the note; null if nothing usable came back. */
export function validateLabels(
  raw: unknown,
  captions: number,
  pillarIds: readonly string[],
): { labels: (string | null)[]; note: string | null } | null {
  const r = (raw ?? {}) as { labels?: unknown; note?: unknown };
  const labels: (string | null)[] = Array.from({ length: captions }, () => null);
  if (Array.isArray(r.labels))
    for (const item of r.labels) {
      const x = item as { i?: unknown; pillar?: unknown };
      const i = Number(x.i);
      if (Number.isInteger(i) && i >= 0 && i < captions && pillarIds.includes(String(x.pillar)))
        labels[i] = String(x.pillar);
    }
  const note =
    typeof r.note === "string" ? r.note.replace(/\s+/g, " ").trim().slice(0, 300) || null : null;
  if (!note && labels.every((l) => l === null)) return null;
  return { labels, note };
}

// ───────────────────────────────────────────── pillar stats

export type Format =
  "reel" | "carousel" | "image" | "video" | "text" | "document" | "article" | "poll" | "short";
export const FORMAT_WORD: Record<Format, string> = {
  reel: "Reels",
  carousel: "Carousels",
  image: "Single images",
  video: "Videos",
  text: "Text posts",
  document: "Documents",
  article: "Links",
  poll: "Polls",
  short: "Shorts",
};

export type LabelledPost = { pillar: string | null; format: Format | null; engagement: number };
export type PillarStat = {
  id: string;
  name: string;
  /** Share of the labelled top posts (0–100, whole numbers that add up to 100). */
  share: number;
  posts: number;
  /** "Carousels" — the format whose typical post does best in this pillar; null if too few. */
  format: string | null;
  /** Its median engagement ÷ the median of all labelled top posts, one decimal. */
  multiple: number | null;
};

export function median(list: readonly number[]): number {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Shares that add up to exactly 100 (largest remainder). */
export function wholeShares(counts: readonly number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return counts.map(() => 0);
  const raw = counts.map((c) => (c / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (!left) break;
    out[i]++;
    left--;
  }
  return out;
}

/**
 * Per pillar: what share of competitors' labelled top posts it has, and the format that wins there (its
 * median engagement against the median of all labelled top posts). Posts labelled "other" don't count.
 */
export function pillarStats(
  pillars: readonly Pillar[],
  posts: readonly LabelledPost[],
): PillarStat[] {
  const labelled = posts.filter((p) => p.pillar && pillars.some((x) => x.id === p.pillar));
  const overall = median(labelled.map((p) => p.engagement));
  const counts = pillars.map((x) => labelled.filter((p) => p.pillar === x.id).length);
  const shares = wholeShares(counts);
  return pillars.map((x, i) => {
    const mine = labelled.filter((p) => p.pillar === x.id);
    let format: string | null = null;
    let multiple: number | null = null;
    let best = -1;
    for (const f of new Set(mine.map((p) => p.format).filter((f): f is Format => !!f))) {
      const list = mine.filter((p) => p.format === f).map((p) => p.engagement);
      if (list.length < MIN_FORMAT_POSTS) continue;
      const typical = median(list);
      if (typical > best) {
        best = typical;
        format = FORMAT_WORD[f];
        multiple = overall > 0 ? Math.round((typical / overall) * 10) / 10 : null;
      }
    }
    return { id: x.id, name: x.name, share: shares[i], posts: counts[i], format, multiple };
  });
}

/** The pillars the stats were made for: when the client's pillars change, the stats are out of date. */
export const pillarsKey = (pillars: readonly { id: string; name: string }[]) =>
  pillars.map((p) => `${p.id}:${p.name.toLowerCase()}`).join("|");

// ───────────────────────────────────────────── request checks

/** "navy + white": colour words the browser named (letters, spaces, +). */
export const coloursOk = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 40 && /^[a-z +]*$/.test(v);
export const hexOk = (v: unknown): v is string => typeof v === "string" && /^#[0-9A-F]{6}$/.test(v);

/** data:image/jpeg;base64,… → raw size in bytes (null if it isn't a JPEG / WebP data URL). */
export function sheetBytes(dataUrl: unknown): number | null {
  if (typeof dataUrl !== "string") return null;
  const m = dataUrl.match(/^data:image\/(jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  return m ? Math.floor((m[2].length * 3) / 4) : null;
}
