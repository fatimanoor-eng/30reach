// Browser side of the AI Edge Functions (Slice 11). Types mirror supabase/functions/*/index.ts
// (kept in sync by hand). The browser never talks to Groq: it only calls our team-only functions.

import type { Platform } from "../platforms";
import { callFunction } from "../pulls/api";

/** UI copy from AI_PROMPTS.md › Errors (Blip's voice). Written here, never generated. */
export const AI_COPY = {
  rateLimited: "I need a quick breather. Groq asked me to slow down. Try again in a minute.",
  failed: "Something went wrong on my side. Nothing’s lost, want to try again?",
  noPull: "I need a saved pull to work from. Press Refresh on the Overview first.",
  /** Polish #23: no competitors yet, so Refresh has nothing to pull. */
  noCompetitors: "I need competitors to read. Add a few on Competitors, then press Refresh.",
} as const;

/** "about 40 seconds", "about a minute", "about 3 hours". */
function waitWords(seconds: number): string {
  if (seconds < 50) return `about ${Math.max(5, Math.round(seconds / 5) * 5)} seconds`;
  if (seconds < 90) return "about a minute";
  if (seconds < 3_000) return `about ${Math.round(seconds / 60)} minutes`;
  const h = Math.round(seconds / 3600);
  return h <= 1 ? "about an hour" : `about ${h} hours`;
}

/**
 * Audit 1 Dec (#16): the rate-limit line says which limit it was. Per minute: a short wait. Per day:
 * Groq's free daily allowance is used up, back after its reset (it was always "try again in a minute").
 */
export function rateLimitCopy(
  scope: "minute" | "day" = "minute",
  retryAfter: number | null = null,
) {
  if (scope === "day")
    return `I’ve used today’s free Groq allowance. It comes back in ${waitWords(retryAfter ?? 3600)}; nothing’s lost meanwhile.`;
  return `I need a quick breather. Groq asked me to slow down. Try again in ${retryAfter ? waitWords(retryAfter) : "about a minute"}.`;
}

export type AiErrorKind = "rate_limited" | "no_pull" | "failed";
export class AiError extends Error {
  constructor(
    public kind: AiErrorKind,
    public retryAfter: number | null = null,
    /** Rate limits only: Groq's per-minute or per-day limit. */
    public scope: "minute" | "day" = "minute",
  ) {
    super(
      kind === "rate_limited"
        ? rateLimitCopy(scope, retryAfter)
        : kind === "no_pull"
          ? AI_COPY.noPull
          : AI_COPY.failed,
    );
  }
}

/** Calls a function; any non-200 becomes an AiError (429 → rate_limited, 409 no_pull → no_pull). */
async function call<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const res = await callFunction<T>(name, body);
  if (res.ok) return res.data;
  if (res.status === 429) {
    const wait = res.data?.retryAfter;
    throw new AiError(
      "rate_limited",
      typeof wait === "number" ? wait : null,
      res.data?.scope === "day" ? "day" : "minute",
    );
  }
  if (res.status === 409 && res.data?.error === "no_pull") throw new AiError("no_pull");
  throw new AiError("failed");
}

export type SourcePost = {
  id: string;
  brand: string;
  platform: Platform;
  format: string | null;
  postedAt: string | null;
  url: string;
  likes: number | null;
  views: number | null;
};

// ───────────────────────────── ask-blip
export type AskTurn = { q: string; a: string };
export type BlipInsight = {
  type: "insight";
  lead: string;
  points: string[];
  forClient: string;
  /** forClient as plain idea text ("For Acme:" and emoji removed) for "Add idea to board". */
  idea: string;
  inData: boolean;
  sources: SourcePost[];
  pull: { id: string; startedAt: string };
  /** 0–3 next questions about this answer (Smart Blip round 1): the chips above the input. */
  followUps?: string[];
  /** 3 Dec: several post ideas, each added on its own (Add / Add all). Missing before ask-blip is redeployed. */
  ideas?: string[];
};
/** Small talk: one or two warm sentences, no sources, nothing to add to the board. */
export type BlipChat = {
  type: "chat";
  message: string;
  /** Starting points under the line (hesitation replies, written in code): tapping one asks it. */
  suggestions?: string[];
  /** General questions (round 2): one line back to the client's data, and "may be out of date". */
  tieBack?: string;
  mayBeOutdated?: boolean;
};
export type BlipAnswer = BlipInsight | BlipChat;

/**
 * `light`: small talk, sent without the data summary (see isLightQuestion in blip-rules.ts). `days`: 90 when
 * the page shows 90 days (3 Dec); Blip reads 90 only if the pull covers them, else 30 as before.
 */
export const askBlip = (
  clientId: string,
  question: string,
  history: AskTurn[],
  light = false,
  days: 30 | 90 = 30,
) =>
  call<BlipAnswer>("ask-blip", {
    clientId,
    question,
    history,
    ...(light && { light: true }),
    ...(days === 90 && { days }),
  });

/** An answer as one short text: the history Blip gets for follow-ups, and what "Copy" copies. */
export function answerText(a: BlipAnswer): string {
  if (a.type === "chat") return [a.message, a.tieBack].filter(Boolean).join("\n");
  return [a.lead, ...a.points.map((p, i) => `${i + 1}. ${p}`), a.forClient]
    .filter(Boolean)
    .join("\n");
}

// ───────────────────────────── plan-month
export type PlanEvent = { date: string; name: string; kind: "holiday" | "marketing" | "health" };
export type PlanSuggestion = {
  date: string;
  platform: Platform;
  format: string;
  title: string;
  reason: string;
  sources: SourcePost[];
};
export type PlanFacts = {
  events: number;
  bestFormat: string | null;
  bestTime: string | null;
  boardIdeas: number;
  /** B5: "brand" = no saved pull yet, planned from the brand's pillars and the dates. */
  basis?: "pull" | "brand";
  pillars?: number;
};
export type MonthPlan = {
  from: string;
  to: string;
  ideas: PlanSuggestion[];
  facts: PlanFacts;
};
/**
 * Batch 5 ("Plan for"): ideas for the dates `from`–`to` (inclusive). `count` 3–15 per call (more come
 * as batches, see planBatches), the client's platforms to spread them over, and `avoid`: titles an
 * earlier batch already suggested.
 */
export const planMonth = (
  clientId: string,
  range: { from: string; to: string },
  events: PlanEvent[],
  opts: { count?: number; platforms?: string[]; avoid?: string[] } = {},
) => call<MonthPlan>("plan-month", { clientId, ...range, events, ...opts });

// ───────────────────────────── check-claims
export type ClaimIssue = { quote: string; why: string };
export type ClaimsResult = {
  status: "clear" | "flagged";
  issues: ClaimIssue[];
  hash: string;
  checkedAt: string;
};
export const checkClaims = (
  cardId: string,
  draft: { title: string; hook: string | null; caption: string | null; visualIdea: string | null },
) => call<ClaimsResult>("check-claims", { cardId, ...draft });

/** compliance_notes as saved by check-claims ({ v, hash, issues }); null if missing or unreadable. */
export function readComplianceNotes(notes: string | null | undefined): ClaimIssue[] | null {
  if (!notes) return null;
  try {
    const parsed = JSON.parse(notes) as { issues?: unknown };
    if (!Array.isArray(parsed.issues)) return null;
    return parsed.issues.filter(
      (i): i is ClaimIssue =>
        !!i && typeof i === "object" && typeof i.quote === "string" && typeof i.why === "string",
    );
  } catch {
    return null;
  }
}

// ───────────────────────────── suggest-hooks
export const suggestHooks = (
  clientId: string,
  draft: {
    title: string;
    caption: string | null;
    platform: Platform | null;
    format: string | null;
  },
) => call<{ hooks: string[] }>("suggest-hooks", { clientId, ...draft });

// ───────────────────────────── suggest-caption
/**
 * Two caption options in the platform's style (Instagram: lines + CTA + 3–5 hashtags; TikTok: short;
 * LinkedIn: professional, 3–8 lines + 2–3 hashtags).
 */
export const suggestCaption = (
  clientId: string,
  draft: {
    title: string;
    hook: string | null;
    platform: Platform | null;
    format: string | null;
  },
) => call<{ captions: string[] }>("suggest-caption", { clientId, ...draft });

// ───────────────────────────── suggest-names (27 Nov: short names backfill, once per client)
export const suggestNames = (clientId: string) =>
  call<{ status: "ok" | "done_before"; updated?: number }>("suggest-names", { clientId });

// ───────────────────────────── shorten-text (S6: versions for other platforms)
/** Lines that no longer fit a re-flowed version, shortened by Blip; null = keep that line as it is. */
export const shortenText = (clientId: string, lines: { text: string; max: number }[]) =>
  call<{ lines: (string | null)[] }>("shorten-text", { clientId, lines });

/** Community (19e): Blip's comment for a found post. Mirrors supabase/functions/_shared/comment-logic.ts. */
export type CommentMode = "draft" | "rewrite" | "shorter" | "warmer" | "question";
export type CommentDraft = { text: string; mode: CommentMode; at: string; by: string | null };

/** Draft (or change) a comment; the function also saves it on the post. */
export const draftComment = (postId: string, mode: CommentMode = "draft", current = "") =>
  call<{ draft: CommentDraft }>("draft-comment", { postId, mode, current });
