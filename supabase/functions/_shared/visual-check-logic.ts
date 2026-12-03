// Studio S3 (3 Dec 2026, Figma 19b checks): the two AI checks on a Studio post, in one Groq call via check-claims
// ({ visualId }). "Sounds like {brand}": the words against the brand's voice (description, words they use,
// words to avoid) and the client's rules. "No health claims": the claims check cards already have (prompt +
// the code list of red flags). Words to avoid are also found in code, so that part never depends on the model.
// Pure: tested in visual-check-logic.test.ts. Advisory only: nothing is ever blocked by a check.
import { type ClaimsResult, type Issue, validateClaims } from "./ai-logic.ts";

export type VisualSpecLike = {
  slides?: {
    headline?: string;
    small?: string;
    number?: string;
    items?: string[];
    fact?: string;
    alt?: string;
  }[];
};

export type BrandVoice = { description: string; use: string[]; avoid: string[] };

export type VoiceResult = { status: "ok" | "off"; issues: Issue[] };

/** What's stored in visuals.checks and sent to the app. */
export type VisualChecks = {
  v: 1;
  /** The text the result is for: a new check runs only when the words change. */
  hash: string;
  /** The brand has a voice to check against (description or word lists). */
  voiceSet: boolean;
  voice: VoiceResult;
  /** The client's health check is on: "No health claims" shows only then. */
  health: boolean;
  claims: ClaimsResult;
  checkedAt: string;
};

const MAX_DRAFT = 2400;
const squish = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * The post as text, slide by slide, then its alt text and the caption it goes out with:
 * "Slide 1: Myth vs fact · Swipe\nAlt 1: Black slide with…\nCaption: …".
 */
export function visualDraft(spec: VisualSpecLike, caption?: string | null): string {
  const slides = (spec.slides ?? []).slice(0, 10);
  const lines: string[] = [];
  slides.forEach((s, i) => {
    const words = [s.number, s.headline, s.small, ...(s.items ?? []), s.fact]
      .map(squish)
      .filter(Boolean);
    if (words.length) lines.push(`Slide ${i + 1}: ${words.join(" · ")}`);
  });
  slides.forEach((s, i) => {
    const alt = squish(s.alt);
    if (alt) lines.push(`Alt ${i + 1}: ${alt}`);
  });
  const cap = squish(caption ?? "");
  if (cap) lines.push(`Caption: ${cap}`);
  return lines.join("\n").slice(0, MAX_DRAFT);
}

/** The words people read (not the line labels): where quotes and avoided words are looked for. */
const readable = (draft: string) => draft.replace(/^(Slide|Alt) \d+: |^Caption: /gm, "");

/** Words to avoid found in the post, in code: "miracle" → { quote: "miracle", why: "On the words to avoid" }. */
export function avoidedWords(draft: string, avoid: readonly string[]): Issue[] {
  const text = readable(draft);
  const out: Issue[] = [];
  for (const raw of avoid) {
    const w = squish(raw);
    if (!w) continue;
    const re = new RegExp(
      `(^|[^\\p{L}\\p{N}])(${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=$|[^\\p{L}\\p{N}])`,
      "iu",
    );
    const m = text.match(re);
    if (m) out.push({ quote: m[2], why: `“${w}” is on the brand’s words to avoid.` });
  }
  return out;
}

export const VISUAL_CHECK_SCHEMA = {
  name: "visual_check",
  schema: {
    type: "object",
    properties: {
      voice: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["ok", "off"] },
          issues: {
            type: "array",
            items: {
              type: "object",
              properties: { quote: { type: "string" }, why: { type: "string" } },
              required: ["quote", "why"],
              additionalProperties: false,
            },
          },
        },
        required: ["status", "issues"],
        additionalProperties: false,
      },
      claims: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["clear", "flagged"] },
          issues: {
            type: "array",
            items: {
              type: "object",
              properties: { quote: { type: "string" }, why: { type: "string" } },
              required: ["quote", "why"],
              additionalProperties: false,
            },
          },
        },
        required: ["status", "issues"],
        additionalProperties: false,
      },
    },
    required: ["voice", "claims"],
    additionalProperties: false,
  },
};

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

/**
 * Groq's answer → both results, or null (asked again once). Voice quotes must really be in the post; avoided
 * words found in code are added. Claims go through the card check's own rules (quotes kept only when real,
 * plus the code red flags when the health check is on).
 */
export function validateVisualCheck(
  raw: unknown,
  draft: string,
  o: { health: boolean; avoid: readonly string[]; voiceSet: boolean },
): { voice: VoiceResult; claims: ClaimsResult } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const v = (r.voice ?? {}) as Record<string, unknown>;
  const haystack = norm(readable(draft));
  const voiceIssues: Issue[] = [];
  const add = (quote: string, why: string) => {
    const q = quote
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
      .trim()
      .slice(0, 200);
    if (!q || !haystack.includes(norm(q))) return;
    if (voiceIssues.some((x) => norm(x.quote).includes(norm(q)) || norm(q).includes(norm(x.quote))))
      return;
    voiceIssues.push({
      quote: q,
      why: (why || "Doesn’t sound like the brand.").trim().slice(0, 140),
    });
  };
  for (const a of avoidedWords(draft, o.avoid)) add(a.quote, a.why);
  if (o.voiceSet && Array.isArray(v.issues))
    for (const i of v.issues as unknown[]) {
      const x = (i ?? {}) as Record<string, unknown>;
      if (typeof x.quote === "string") add(x.quote, typeof x.why === "string" ? x.why : "");
    }
  const claims = o.health
    ? validateClaims(r.claims ?? { status: "clear", issues: [] }, readable(draft), { health: true })
    : { status: "clear" as const, issues: [] };
  if (!claims) return null;
  return {
    voice: { status: voiceIssues.length ? "off" : "ok", issues: voiceIssues.slice(0, 6) },
    claims,
  };
}

/** Nothing to ask the model: no voice and no health check (the code part still runs). */
export const needsModel = (o: { voiceSet: boolean; health: boolean; rules: number }) =>
  o.voiceSet || o.health || o.rules > 0;

/** The brand's voice from brands.voice (any shape) → description and word lists. */
export function brandVoice(raw: unknown): BrandVoice {
  const v = (raw ?? {}) as Record<string, unknown>;
  const list = (x: unknown) =>
    (Array.isArray(x) ? x : [])
      .filter((s): s is string => typeof s === "string")
      .map((s) => squish(s))
      .filter(Boolean)
      .slice(0, 20);
  return {
    description: typeof v.description === "string" ? squish(v.description).slice(0, 400) : "",
    use: list(v.use),
    avoid: list(v.avoid),
  };
}

export const voiceIsSet = (v: BrandVoice) => !!(v.description || v.use.length || v.avoid.length);
