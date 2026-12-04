// Brand (B1, Figma 18a–18f, M26): the brand's shape and its rules. Pure; tested in brand-rules.test.ts.
// The database checks the same limits again in save_brand() (supabase/migrations/*_brand.sql).

export type PaletteRole = "text" | "bg" | "primary" | "accent" | "extra";
export type Swatch = { role: PaletteRole; hex: string };
export type BrandFont = {
  family: string;
  weight: number;
  /** B2: the site's own font when it isn't free; `family` is the stand-in until the team picks (18g). */
  original?: string;
  /** 18j (4 Dec): their own font file, uploaded (path in brand-assets); `family` is its name. */
  file?: string;
};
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
  /** The last scan (B2); null for a brand made by hand or from a starter look. */
  scan?: ScanNotes | null;
  /** Scan again (B3): changes waiting for Keep / Use new (18h), or a re-scan still running. */
  pending?: Pending | null;
  updated_at: string;
};

// ───────────────────────────────────────────── scan (B2)

export type ScanStep = "site" | "voice" | "photos" | "finish";
export type ScanProblem =
  | { part: "logo"; reason: "none" }
  | { part: "colours"; reason: "few" }
  | { part: "font"; role: "heading" | "body"; original: string }
  | { part: "voice"; reason: "ai" | "no_text" }
  | {
      part: "photos";
      reason: "no_handle" | "not_found" | "blocked" | "none_saved" | "none_on_site";
    };
/** B5: where the scan takes photos from (the team picks one or both). */
export type PhotoSource = "website" | "instagram";
export type ScanFound = {
  logos?: number;
  colours?: number;
  fonts?: string[];
  pillars?: number;
  photos?: number;
};
export type ScanNotes = {
  by?: string;
  started_at?: string;
  finished_at?: string;
  sources?: { website?: string | null; instagram?: string | null; photos?: PhotoSource[] };
  steps?: Partial<Record<Exclude<ScanStep, "finish">, "done" | "failed" | "skipped">>;
  found?: ScanFound;
  credits?: number;
  problems?: ScanProblem[];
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

/** 18a until the brand has been started (by hand, a starter look or a finished scan). */
export const isSetUp = (b: Brand | null | undefined): b is Brand =>
  !!b && (b.status === "to_check" || b.status === "ready");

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

/** A tile in "Brand in action": one of the client's own posts ("You"), or an approved / posted Studio post. */
export type InActionTile<P, V> = { kind: "own"; post: P } | { kind: "studio"; row: V };

/**
 * Live review test (3 Dec 2026): Brand in action shows real posts, not samples. The client's own recent posts
 * (pulled as "You" on Refresh), best first (likes + comments; hidden counts last), and approved / posted
 * Studio posts when there are any (posted first, then the newest). Up to `max`; up to 2 places are kept for
 * Studio posts so they always show. Empty = the calm empty state.
 */
export function inActionTiles<
  P extends {
    counts_hidden?: boolean | null;
    likes: number | null;
    comments: number | null;
    posted_at: string | null;
  },
  V extends { status: string; updated_at: string },
>(own: readonly P[], studio: readonly V[], max: number): InActionTile<P, V>[] {
  const time = (iso: string | null) => (iso ? Date.parse(iso) : 0);
  const best = [...own].sort(
    (a, b) =>
      Number(!!a.counts_hidden) - Number(!!b.counts_hidden) ||
      (a.counts_hidden
        ? 0
        : (b.likes ?? 0) + (b.comments ?? 0) - (a.likes ?? 0) - (a.comments ?? 0)) ||
      time(b.posted_at) - time(a.posted_at),
  );
  const made = studio
    .filter((v) => v.status === "posted" || v.status === "approved")
    .sort(
      (a, b) =>
        Number(b.status === "posted") - Number(a.status === "posted") ||
        time(b.updated_at) - time(a.updated_at),
    );
  const keep = Math.min(made.length, 2, max);
  const ownTiles = best.slice(0, max - keep);
  const studioTiles = made.slice(0, max - ownTiles.length);
  return [
    ...ownTiles.map((post) => ({ kind: "own" as const, post })),
    ...studioTiles.map((row) => ({ kind: "studio" as const, row })),
  ];
}

// ───────────────────────────────────────────── Find the brand (B2: 18b, 18d, 18g)

/** The steps still to run, in order (a scan that stopped part way carries on from here). */
export function scanStepsLeft(
  notes: ScanNotes | null | undefined,
  hasInstagram: boolean,
): ScanStep[] {
  const steps = notes?.steps ?? {};
  const out: ScanStep[] = [];
  if (steps.site !== "done") out.push("site");
  if (!steps.voice) out.push("voice");
  if (!steps.photos && hasInstagram) out.push("photos");
  out.push("finish");
  return out;
}

export type ChecklistRow = {
  id: "logo" | "colours" | "fonts" | "voice" | "photos";
  label: string;
  state: "done" | "current" | "next" | "problem";
  /** Mono note on the right: "3 versions", "Writing…", "Next". */
  note: string;
};

/**
 * 18b's live checklist. The website read gives logo, colours and fonts at once (Logo turns while it
 * runs); then the voice; then Instagram photos (or "No Instagram" without a handle).
 */
export function scanChecklist(
  found: ScanFound,
  steps: ScanNotes["steps"],
  current: ScanStep | null,
  /** The scan reads Instagram photos (a handle, and the team chose Instagram). */
  hasInstagram: boolean,
  /** Scan again (B3): done rows say "Checked"; what changed is shown after (18h). */
  again = false,
  /** B5: the team chose the website's photos too (they come with the website read). */
  fromWebsite = false,
): ChecklistRow[] {
  const s = steps ?? {};
  const siteDone = s.site === "done";
  const n = (count: number | undefined, one: string, many: string) =>
    `${count ?? 0} ${count === 1 ? one : many}`;
  const row = (
    id: ChecklistRow["id"],
    label: string,
    done: boolean,
    running: boolean,
    doneNote: string,
    runningNote: string,
    problem: string | null = null,
  ): ChecklistRow =>
    problem
      ? { id, label, state: "problem", note: problem }
      : done
        ? { id, label, state: "done", note: again ? "Checked" : doneNote }
        : running
          ? { id, label, state: "current", note: runningNote }
          : { id, label, state: "next", note: "Next" };
  return [
    row(
      "logo",
      "Logo",
      siteDone,
      current === "site",
      n(found.logos, "version", "versions"),
      "Reading…",
      siteDone && !found.logos && !again ? "None found" : null,
    ),
    row("colours", "Colours", siteDone, false, n(found.colours, "colour", "colours"), ""),
    row(
      "fonts",
      "Fonts",
      siteDone,
      false,
      [...new Set(found.fonts ?? [])].join(", ") || "Inter",
      "",
    ),
    row(
      "voice",
      "Voice",
      s.voice === "done",
      current === "voice",
      found.pillars ? n(found.pillars, "pillar", "pillars") : "Written",
      "Writing…",
      s.voice === "failed" ? (again ? "Couldn’t check" : "Write it after") : null,
    ),
    hasInstagram
      ? row(
          "photos",
          "Photos",
          s.photos === "done",
          current === "photos",
          n(found.photos, "photo", "photos"),
          "Copying…",
          s.photos === "failed" || s.photos === "skipped"
            ? found.photos
              ? null
              : "Couldn’t get them"
            : null,
        )
      : fromWebsite
        ? // Website photos only: they arrive with the website read.
          row(
            "photos",
            "Photos",
            siteDone,
            false,
            n(found.photos, "photo", "photos"),
            "",
            siteDone && !found.photos && !again ? "None on their site" : null,
          )
        : row("photos", "Photos", false, false, "", "", "No Instagram"),
  ];
}

/** B5: the photo choice to start with: both when there's an Instagram handle, else the website. */
export const defaultPhotos = (instagram: string | null): PhotoSource[] =>
  instagram ? ["website", "instagram"] : ["website"];

/** Does this scan read Instagram? A handle, and the team chose Instagram photos (B5). */
export const readsInstagram = (instagram: string | null | undefined, photos?: PhotoSource[]) =>
  !!instagram && (photos ?? ["website", "instagram"]).includes("instagram");

/** Rough cost shown before and during a scan (decision 1 Dec): website 1, Instagram 2. */
export const scanCostLabel = (hasInstagram: boolean) =>
  hasInstagram ? "about 3 credits" : "about 1 credit";

/** "acmehealth.com and @acmehealth on Instagram" (18b subtitle). */
export function scanSourcesLine(website: string | null, instagram: string | null): string {
  const site = website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") ?? "their website";
  return instagram ? `${site} and @${instagram} on Instagram` : site;
}

/** Header line after a scan: "Found on acmehealth.com and Instagram, 26 Nov." */
export function scanFoundLine(scan: ScanNotes | null | undefined, date: string | null): string {
  const site = scan?.sources?.website ?? "their website";
  const ig = scan?.steps?.photos === "done" ? " and Instagram" : "";
  return `Found on ${site}${ig}${date ? `, ${date}` : ""}.`;
}

/** Parts Blip found that nobody has confirmed yet (18d's dark bar). */
export function partsToConfirm(b: Brand | null | undefined): BrandPart[] {
  if (!b) return [];
  return (["look", "voice", "pillars", "rules"] as const).filter((p) => !b.confirmed[p]);
}

/** 18d: the bar and the Fix / Looks right buttons show for a scanned brand until each part is confirmed. */
export const askToConfirm = (b: Brand | null | undefined, part: BrandPart) =>
  !!b && b.source === "scan" && !b.confirmed[part];

export type OpenProblem = {
  part: "logo" | "colours" | "font" | "voice" | "photos";
  /** One plain sentence for 18g's bar. */
  text: string;
  /** Photos: the line in the empty Photos & assets box ("No photos yet. Instagram blocked the visit."). */
  note?: string;
};

/**
 * What still needs a person after a scan (18g), worked out from the brand as it is now: a problem goes
 * away when it's fixed (a photo uploaded, a font picked, the voice written), not when it's dismissed.
 */
export function openProblems(
  b: Brand | null | undefined,
  counts: { photos: number; logos: number },
): OpenProblem[] {
  if (!b || b.source !== "scan") return [];
  const out: OpenProblem[] = [];
  const problems = b.scan?.problems ?? [];
  const photos = problems.find((p) => p.part === "photos");
  if (photos && counts.photos === 0) {
    const why =
      photos.reason === "no_handle"
        ? "There’s no Instagram account for them"
        : photos.reason === "not_found"
          ? "Their Instagram account wasn’t found"
          : photos.reason === "none_saved"
            ? "Their Instagram photos couldn’t be copied"
            : photos.reason === "none_on_site"
              ? "Their website had no photos Blip could use"
              : "Instagram blocked the visit";
    out.push({
      part: "photos",
      text: `${why}, so there are no photos yet.`,
      note: `No photos yet. ${why}.`,
    });
  }
  const font = [b.fonts.heading, b.fonts.body].find((f) => f?.original);
  if (font) out.push({ part: "font", text: `Their font isn’t free, so pick one.` });
  if (!hasVoice(b)) out.push({ part: "voice", text: "Blip couldn’t write the voice, so add it." });
  if (problems.some((p) => p.part === "logo") && counts.logos === 0)
    out.push({ part: "logo", text: "No logo was found on their site, so upload one." });
  if (problems.some((p) => p.part === "colours") && b.palette.length < 3)
    out.push({
      part: "colours",
      text: "Their site is mostly black and white, so add their brand colours.",
    });
  return out;
}

/** 18g headline: "Blip found most of it. 2 things need you." */
export function problemsHeadline(n: number): string {
  return n === 1
    ? "Blip found most of it. 1 thing needs you."
    : `Blip found most of it. ${n} things need you.`;
}

/** The site's font that isn't free, for "Their font (Gilroy) isn’t free. Pick the closest match". */
export const notFreeFont = (fonts: Partial<BrandFonts>) =>
  fonts.heading?.original ?? fonts.body?.original ?? null;

// ───────────────────────────────────────────── Scan again (B3: 18h) and history

export type PendingPhoto = {
  path: string;
  hash: string;
  bytes: number;
  type: string;
  source?: PhotoSource;
};
export type PendingChange =
  | {
      id: "logo";
      old: { bucket: string; path: string } | null;
      path: string;
      hash: string;
      bytes: number;
    }
  | { id: `colour:${PaletteRole}`; role: PaletteRole; old: string | null; new: string }
  | { id: "fonts"; old: Partial<BrandFonts>; new: BrandFonts }
  | { id: "voice"; old: string; new: Voice }
  | { id: "pillars"; old: string[]; new: Pillar[] }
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
};

/** Scan again's steps still to run (a re-scan that stopped part way carries on). */
export function rescanStepsLeft(p: Pending | null | undefined, hasInstagram: boolean): ScanStep[] {
  const steps = p?.steps ?? {};
  const out: ScanStep[] = [];
  if (steps.site !== "done") out.push("site");
  if (!steps.voice) out.push("voice");
  if (!steps.photos && hasInstagram) out.push("photos");
  out.push("finish");
  return out;
}

/** Changes waiting for Keep / Use new. */
export const changesWaiting = (b: Brand | null | undefined) =>
  b?.pending?.finished_at ? (b.pending.changes ?? []) : [];

/** A re-scan that started but didn't finish (a reload, a failed step). */
export const rescanStopped = (b: Brand | null | undefined) =>
  !!b?.pending && !b.pending.finished_at;

const ROLE_TITLE: Record<PaletteRole, string> = {
  text: "Text colour",
  bg: "Background colour",
  primary: "Primary colour",
  accent: "Accent colour",
  extra: "Extra colour",
};

/** 18h row title: "Logo", "Accent colour", "Fonts", "Voice", "Pillars", "Photos". */
export function changeTitle(c: PendingChange): string {
  if ("role" in c) return ROLE_TITLE[c.role];
  return { logo: "Logo", fonts: "Fonts", voice: "Voice", pillars: "Pillars", photos: "Photos" }[
    c.id
  ];
}

export type QuietRow = { id: string; title: string; note: string };

/**
 * 18h's rows below the changes: the parts that didn't change ("No change"), or that couldn't be
 * checked this time, so the list always says what was looked at.
 */
export function unchangedRows(p: Pending): QuietRow[] {
  const ids = new Set<string>(
    (p.changes ?? []).map((c) => (c.id.startsWith("colour:") ? "colours" : c.id)),
  );
  const steps = p.steps ?? {};
  const rows: QuietRow[] = [];
  const add = (id: string, title: string, checked: boolean, why: string) => {
    if (!ids.has(id)) rows.push({ id, title, note: checked ? "No change" : why });
  };
  add("logo", "Logo", steps.site === "done", "Not checked");
  add("colours", "Colours", steps.site === "done", "Not checked");
  add("fonts", "Fonts", steps.site === "done", "Not checked");
  add(
    "voice",
    "Voice",
    steps.voice === "done" || steps.voice === "same",
    "Couldn’t check this time",
  );
  // A re-scan from before B5 has no choice saved: it only read Instagram.
  const fromSite = (p.sources?.photos ?? ["instagram"]).includes("website");
  add(
    "photos",
    "Photos",
    steps.photos === "done" || (steps.photos === "skipped" && fromSite && steps.site === "done"),
    steps.photos === "skipped" ? "No Instagram account" : "Instagram blocked the visit",
  );
  return rows;
}

/** "Apply 3 changes" / "Apply 1 change". */
export const applyLabel = (n: number) => `Apply ${n} ${n === 1 ? "change" : "changes"}`;

/** "logo, accent colour and voice". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

export type BrandEvent = {
  id: number;
  kind: "starter" | "edit" | "confirm" | "scan" | "apply_changes";
  parts: string[];
  detail: {
    again?: boolean;
    changes?: number;
    credits?: number;
    applied?: string[];
    kept?: string[];
  } | null;
  created_at: string;
  actor: { full_name: string | null } | null;
};

const PART_WORD: Record<string, string> = {
  look: "look",
  voice: "voice",
  pillars: "pillars",
  rules: "rules",
};

/**
 * One line of the brand history (18h annotation: "who applied what"), plus an optional second line.
 * "Fatima used the new logo and accent colour" / "Kept: 4 photos".
 */
export function historyLine(e: BrandEvent): { text: string; more: string | null } {
  const who = e.actor?.full_name?.trim().split(/\s+/)[0] || "Someone";
  const parts = listWords(e.parts.map((x) => PART_WORD[x] ?? x));
  const credits = e.detail?.credits
    ? `${e.detail.credits} ${e.detail.credits === 1 ? "credit" : "credits"}`
    : null;
  switch (e.kind) {
    case "starter":
      return { text: `${who} started from a starter look`, more: null };
    case "edit":
      return { text: `${who} edited the ${parts || "brand"}`, more: null };
    case "confirm":
      return { text: `${who} confirmed the ${parts || "brand"}`, more: null };
    case "scan":
      if (!e.detail?.again) return { text: `${who} found the brand with a scan`, more: credits };
      return {
        text:
          e.detail.changes === 0
            ? `${who} scanned again: nothing had changed`
            : `${who} scanned again`,
        more: credits,
      };
    case "apply_changes": {
      const applied = e.detail?.applied ?? [];
      const kept = e.detail?.kept ?? [];
      if (!applied.length) return { text: `${who} kept everything from the new scan`, more: null };
      return {
        text: `${who} used the new ${listWords(applied)}`,
        more: kept.length ? `Kept: ${kept.join(", ")}` : null,
      };
    }
  }
}
