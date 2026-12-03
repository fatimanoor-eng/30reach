// Studio S3 + S4 (3 Dec 2026): what the status pill, the approved line and the checks list say. Pure: tested in
// review-logic.test.ts.
import { editedAgo } from "../calendar/card-time";
import type { Check } from "./blip-logic";
import type { VisualChecks, VisualReview, VisualStatus } from "./review-api";

/** The team's names by id (first names, as everywhere else). */
export type Names = ReadonlyMap<string, string>;

/** Who is still asked to approve (open "approve" requests), first names. */
export function waitingOn(reviews: readonly VisualReview[], names: Names): string[] {
  return reviews
    .filter((r) => !r.done_at && r.kind === "approve")
    .map((r) => names.get(r.reviewer_id) ?? "someone");
}

/** 19j / 19k pill: "Draft" · "In review · Ryan" · "Approved by Ryan · 2 h ago" · "Posted". */
export function statusLine(
  status: VisualStatus,
  o: {
    reviews: readonly VisualReview[];
    names: Names;
    approvedBy?: string | null;
    approvedAt?: string | null;
    changesBy?: string | null;
    now?: number;
  },
): string {
  if (status === "posted") return "Posted";
  if (status === "changes_requested") {
    const who = (o.changesBy && o.names.get(o.changesBy)) || "";
    return who ? `Changes requested · ${who}` : "Changes requested";
  }
  if (status === "approved") {
    const who = (o.approvedBy && o.names.get(o.approvedBy)) || "";
    const when = o.approvedAt ? editedAgo(o.approvedAt, o.now).replace(/^edited /, "") : "";
    return [who ? `Approved by ${who}` : "Approved", when].filter(Boolean).join(" · ");
  }
  if (status === "in_review") {
    const who = waitingOn(o.reviews, o.names);
    if (!who.length) return "In review";
    return `In review · ${who.length > 2 ? `${who.slice(0, 2).join(", ")} +${who.length - 2}` : who.join(", ")}`;
  }
  return "Draft";
}

/** This person was asked to approve and hasn't yet: Approve shows. */
export const askedMe = (reviews: readonly VisualReview[], me: string | null | undefined) =>
  !!me && reviews.some((r) => !r.done_at && r.kind === "approve" && r.reviewer_id === me);

/** The open request on this post for this person (approve or have a look): the review screen. */
export const myRequest = (reviews: readonly VisualReview[], me: string | null | undefined) =>
  (me && reviews.find((r) => !r.done_at && r.reviewer_id === me)) || null;

const quoted = (note: string | null | undefined) => {
  const t = note?.replace(/\s+/g, " ").trim();
  return t ? `: “${t}”` : ".";
};

/**
 * 19k + review flow (3 Dec): "Hamza approved: “Love the dark cover.” Editing now makes a new version and asks
 * again."
 */
export function approvedLine(o: {
  approvedBy?: string | null;
  note?: string | null;
  names: Names;
}): string {
  const who = o.approvedBy && o.names.get(o.approvedBy);
  return `${who ? `${who} approved` : "Approved"}${quoted(o.note)} Editing now makes a new version and asks again.`;
}

/** Review flow: "Changes requested by Hamza: “Darker cover.”" (the author edits, then sends it again). */
export function changesLine(o: { by?: string | null; note?: string | null; names: Names }): string {
  const who = o.by && o.names.get(o.by);
  return `Changes requested${who ? ` by ${who}` : ""}${quoted(o.note)}`;
}

/**
 * Review flow: the requester's note while it's in review: "Fatima asked: “Check the cover.”" (the newest open
 * request with a note; for the reviewer, their own request). Null when nobody wrote one.
 */
export function askedLine(
  reviews: readonly VisualReview[],
  names: Names,
  me?: string | null,
): string | null {
  const open = reviews.filter((r) => !r.done_at && r.note?.trim());
  const mine = me ? open.find((r) => r.reviewer_id === me) : undefined;
  const r = mine ?? open[0];
  if (!r) return null;
  const who = (r.requested_by && names.get(r.requested_by)) || "Someone";
  return `${who} asked${quoted(r.note)}`;
}

export const POSTED_LINE =
  "Posted, so it’s locked: this is the record of what went out. Make a copy to change it.";

// ───────────────────────────────────────────── checks (19b)

/** A check in the list: done (ok or not), still checking, or couldn't check (Try again). */
export type CheckRow = {
  id: string;
  label: string;
  state: "ok" | "flagged" | "checking" | "failed" | "unset";
  issues?: { quote: string; why: string }[];
  /** Under the label, muted: "Add the brand's voice on the Brand page to check this." */
  note?: string;
};

/**
 * The 19b list: Sounds like {brand} · No health claims (when the health check is on) · then the code checks
 * (easy to read, contrast, colour) · Alt text on every slide. `ai` = the saved result when it's for these words
 * (same hash), else null; `running` = a check is on its way.
 */
export function checksList(o: {
  brand: string;
  ai: VisualChecks | null;
  running: boolean;
  failed: boolean;
  code: readonly Check[];
  altOk: boolean;
  /** Before any check: is the client's health check on? (true until the first result says.) */
  health?: boolean;
}): CheckRow[] {
  const pending: CheckRow["state"] = o.failed ? "failed" : "checking";
  const voice: CheckRow = o.ai
    ? o.ai.voiceSet || o.ai.voice.issues.length
      ? {
          id: "voice",
          label: `Sounds like ${o.brand}`,
          state: o.ai.voice.status === "ok" ? "ok" : "flagged",
          issues: o.ai.voice.issues,
        }
      : {
          id: "voice",
          label: `Sounds like ${o.brand}`,
          state: "unset",
          note: "Add the brand’s voice on the Brand page to check this.",
        }
    : { id: "voice", label: `Sounds like ${o.brand}`, state: o.running ? "checking" : pending };
  const health = o.ai ? o.ai.health : (o.health ?? true);
  const claims: CheckRow[] = health
    ? [
        o.ai
          ? {
              id: "claims",
              label: "No health claims",
              state: o.ai.claims.status === "clear" ? "ok" : "flagged",
              issues: o.ai.claims.issues,
            }
          : { id: "claims", label: "No health claims", state: o.running ? "checking" : pending },
      ]
    : [];
  return [
    voice,
    ...claims,
    ...o.code.map((c): CheckRow => ({ id: c.id, label: c.label, state: c.ok ? "ok" : "flagged" })),
    { id: "alt", label: "Alt text on every slide", state: o.altOk ? "ok" : "flagged" },
  ];
}

/** Every slide has alt text (S3 code check; screen readers). */
export const altOnEverySlide = (slides: readonly { alt?: string }[]) =>
  slides.every((s) => !!s.alt?.trim());
