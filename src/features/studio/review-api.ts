// Studio S3 + S4 (3 Dec 2026, Figma 19b checks, 19j, 19k, M28c): review, approval and the AI checks of a post.
// SQL: supabase/migrations/*_visual_reviews.sql (send_visual, approve_visual, mark_visual_posted). Status changes
// only through those functions; editing an approved post sends it back to review (a database trigger).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callFunction } from "../../lib/pulls/api";
import { supabase } from "../../lib/supabase";
import { cardReviewsKey, type ReviewKind } from "../comments/card-comments-api";
import { type NewVisual, visualKey, type VisualRow } from "./studio-api";
import type { VisualSpec } from "./visual-spec";

export type VisualStatus = VisualRow["status"];

export type CheckIssue = { quote: string; why: string };
/** visuals.checks as check-claims saves it (supabase/functions/_shared/visual-check-logic.ts). */
export type VisualChecks = {
  v: 1;
  hash: string;
  voiceSet: boolean;
  voice: { status: "ok" | "off"; issues: CheckIssue[] };
  health: boolean;
  claims: { status: "clear" | "flagged"; issues: CheckIssue[] };
  checkedAt: string;
};

export type VisualReview = {
  id: string;
  reviewer_id: string;
  kind: ReviewKind;
  note: string | null;
  requested_at: string;
  done_at: string | null;
};

export const visualReviewsKey = (id: string | undefined) => ["visual_reviews", id] as const;

/** Who was asked (open and done, newest first): the pill's "In review · Ryan", the Approve button. */
export function useVisualReviews(visualId: string | undefined) {
  return useQuery({
    queryKey: visualReviewsKey(visualId),
    enabled: !!visualId,
    queryFn: async (): Promise<VisualReview[]> => {
      const { data, error } = await supabase
        .from("visual_reviews")
        .select("id, reviewer_id, kind, note, requested_at, done_at")
        .eq("visual_id", visualId!)
        .order("requested_at", { ascending: false });
      // Before the migration the table isn't there: nobody was asked.
      if (error) return [];
      return (data ?? []) as VisualReview[];
    },
  });
}

/** send_visual: ask people to approve / have a look; returns how many were asked. */
export async function sendVisual(
  visualId: string,
  people: string[],
  kind: ReviewKind,
  note: string,
): Promise<number> {
  const { data, error } = await supabase.rpc("send_visual", {
    p_visual: visualId,
    p_people: people,
    p_kind: kind,
    p_note: note.trim() || null,
  });
  if (error) throw new Error(error.message?.includes("visual_posted") ? "visual_posted" : "failed");
  return Number(data ?? 0);
}

async function reloadVisual(id: string): Promise<VisualRow> {
  const { data, error } = await supabase.from("visuals").select("*").eq("id", id).single();
  if (error) throw error;
  return data as VisualRow;
}

/** Approve (19k), with an optional note; posted, Make a copy (posted posts are locked). */
export function useReviewActions(row: Pick<VisualRow, "id" | "card_id"> | undefined) {
  const queryClient = useQueryClient();
  const after = async (id: string) => {
    queryClient.setQueryData(visualKey(id), await reloadVisual(id));
    void queryClient.invalidateQueries({ queryKey: visualReviewsKey(id) });
    void queryClient.invalidateQueries({ queryKey: ["visuals"] });
    // A card and its visual move together (approved / posted).
    void queryClient.invalidateQueries({ queryKey: ["calendar_cards"] });
    if (row?.card_id) void queryClient.invalidateQueries({ queryKey: cardReviewsKey(row.card_id) });
  };
  const approve = useMutation({
    mutationFn: async (note: string) => {
      const { error } = await supabase.rpc("approve_visual", {
        p_visual: row!.id,
        p_note: note.trim() || null,
      });
      if (error) throw error;
      await after(row!.id);
    },
  });
  const posted = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("mark_visual_posted", { p_visual: row!.id });
      if (error) throw error;
      await after(row!.id);
    },
  });
  return { approve, posted };
}

/** "Make a copy" of a posted (locked) post: a new draft with the same design, not on any card. */
export async function copyVisual(row: VisualRow): Promise<VisualRow> {
  const copy: NewVisual & { change_reason: string; change_note: string } = {
    client_id: row.client_id,
    origin_card_id: row.origin_card_id,
    idea_id: row.idea_id,
    title: `${row.title} (copy)`.slice(0, 120),
    platform: row.platform,
    format: row.format,
    spec: row.spec,
    why: row.why,
    change_reason: "create",
    change_note: "made a copy",
  };
  const { data, error } = await supabase.from("visuals").insert(copy).select("*").single();
  if (error) throw error;
  return data as VisualRow;
}

/** check-claims { visualId }: both AI checks, saved on the post. Throws { rateLimited, retryAfter } on 429. */
export class CheckError extends Error {
  constructor(
    readonly rateLimited: boolean,
    readonly retryAfter: number | null = null,
  ) {
    super(rateLimited ? "rate_limited" : "failed");
  }
}
export async function runVisualCheck(visualId: string): Promise<VisualChecks> {
  const res = await callFunction<VisualChecks>("check-claims", { visualId });
  if (res.ok) return res.data;
  const wait = res.data?.retryAfter;
  throw new CheckError(res.status === 429, typeof wait === "number" ? wait : null);
}

// ───────────────────────────────────────────── the text the checks read (mirrors the server)

const squish = (s: string | undefined | null) => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * The post as check-claims reads it (visualDraft in supabase/functions/_shared/visual-check-logic.ts, kept in
 * sync by hand; visual-checks.test.ts compares them): a new check runs only when this text changes.
 */
export function visualDraft(spec: Pick<VisualSpec, "slides">, caption?: string | null): string {
  const slides = spec.slides.slice(0, 10);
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
  const cap = squish(caption);
  if (cap) lines.push(`Caption: ${cap}`);
  return lines.join("\n").slice(0, 2400);
}

/** FNV-1a, as textHash in ai-logic.ts. */
export function textHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
