// Pure helpers for `shorten-text` (S6, 4 Dec 2026, Figma 19l): when a post is re-flowed for another size and a
// line no longer fits even at its smallest text size, Blip shortens just that line. Tested in
// shorten-logic.test.ts. One small Groq call for all the lines of one version set.
import { healthRedFlags, isUuid, squish, stripEmoji } from "./ai-logic.ts";

export const SHORTEN_LIMITS = { lines: 12, chars: 400, minMax: 8 } as const;

export type ShortenLine = { text: string; max: number };
export type ShortenInput = { clientId: string; lines: ShortenLine[] };

export function parseShortenInput(raw: unknown): ShortenInput | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "bad_request" };
  const o = raw as Record<string, unknown>;
  if (!isUuid(o.clientId)) return { error: "bad_client" };
  if (!Array.isArray(o.lines) || !o.lines.length || o.lines.length > SHORTEN_LIMITS.lines)
    return { error: "bad_request" };
  const lines: ShortenLine[] = [];
  for (const l of o.lines) {
    if (!l || typeof l !== "object") return { error: "bad_request" };
    const { text, max } = l as Record<string, unknown>;
    if (typeof text !== "string" || typeof max !== "number") return { error: "bad_request" };
    const t = squish(text);
    if (!t || t.length > SHORTEN_LIMITS.chars) return { error: "bad_request" };
    const m = Math.floor(max);
    if (!Number.isFinite(m) || m < SHORTEN_LIMITS.minMax) return { error: "bad_request" };
    lines.push({ text: t, max: Math.min(m, t.length) });
  }
  return { clientId: o.clientId, lines };
}

export const SHORTEN_SCHEMA = {
  name: "shortened",
  schema: {
    type: "object",
    properties: { lines: { type: "array", items: { type: "string" } } },
    required: ["lines"],
    additionalProperties: false,
  },
};

export function shortenSystem(client: string, rules: string): string {
  return `You shorten headlines on social media graphics for ${client}.
Each line must keep its meaning, its tone and any key words (names, numbers, "myth", "fact"), and fit within its character limit.
Never add claims, promises, numbers or medical advice that the original line doesn't make. No emoji, no hashtags, no quotes around the line.
${rules}
Answer in JSON: {"lines": [...]}, one shortened line per input line, in the same order.`;
}

export function shortenUser(lines: readonly ShortenLine[]): string {
  return JSON.stringify({
    lines: lines.map((l, i) => ({ n: i + 1, text: l.text, max_characters: l.max })),
  });
}

/**
 * Each answer: plain text, within its limit (a little slack: the app re-fits it and keeps the original if it
 * still doesn't fit), no health red flags. A line that fails keeps its original text (null): the person can
 * still edit it in the post maker. Null overall only when nothing usable came back.
 */
export function validateShortened(
  raw: unknown,
  lines: readonly ShortenLine[],
): (string | null)[] | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { lines?: unknown }).lines))
    return null;
  const got = (raw as { lines: unknown[] }).lines;
  const out = lines.map((l, i) => {
    const v = got[i];
    if (typeof v !== "string") return null;
    const t = squish(stripEmoji(v))
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
      .trim();
    if (!t || t.length > Math.ceil(l.max * 1.1) || t.length >= l.text.length) return null;
    if (healthRedFlags(t).length > healthRedFlags(l.text).length) return null;
    return t;
  });
  return out.some((v) => v != null) ? out : null;
}
