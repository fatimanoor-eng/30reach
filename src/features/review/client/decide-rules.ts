// Round B2 (14 Dec 2026, Figma 23d / 23e): the client decides per platform. "Approve Instagram" and "Ask for
// changes" are about the tab being looked at; "or approve all 4 platforms at once" approves the rest (approving
// only, Fatima's answer 1). After a decision the page moves on: the post's next platform still to review, else the
// next post still to review.
import { REVIEW_PLATFORM_NAME, REVIEW_PLATFORMS, type ReviewPlatform } from "../review-rules";
import type { ClientStatus } from "../review-share";
import type { PublicPost, PublicVersion } from "./public-api";

type Version = Pick<PublicVersion, "platform" | "status">;
type Post = { id: string; client_status: ClientStatus; versions: readonly Version[] };

/** "To review" / "Approved" / "Changes asked", per version (same words as the team). */
export const VERSION_WORD: Record<PublicVersion["status"], string> = {
  to_review: "to review",
  approved: "approved",
  changes: "changes asked",
};

/** The platform tab's accessible name: "Facebook, approved" (the dot alone says nothing to a screen reader). */
export const tabLabel = (v: Version) =>
  `${REVIEW_PLATFORM_NAME[v.platform]}, ${VERSION_WORD[v.status]}`;

/** The versions still to decide (not approved), in the usual order. */
export const notApproved = (versions: readonly Version[]) =>
  sorted(versions).filter((v) => v.status !== "approved");

const sorted = (versions: readonly Version[]) =>
  [...versions].sort(
    (a, b) => REVIEW_PLATFORMS.indexOf(a.platform) - REVIEW_PLATFORMS.indexOf(b.platform),
  );

/**
 * "or approve all 4 platforms at once" (none decided yet), "or approve the 2 left at once" (some are). Null when
 * there's nothing it would add to the main button: one platform, or the only one left is the one on screen.
 * Overnight 1.3: "left" = still to review; a version with changes asked isn't swept up (approveAll, shared).
 */
export function approveAllLine(versions: readonly Version[], current: ReviewPlatform) {
  const left = sorted(versions).filter((v) => v.status === "to_review");
  if (versions.length < 2 || !left.length) return null;
  if (left.length === 1 && left[0].platform === current) return null;
  return left.length === versions.length
    ? `approve all ${left.length} platforms at once`
    : `approve the ${left.length} left at once`;
}

/** The main button: "Approve Instagram", or (a profile item) "Approve the profile". */
export function approveLabel(platform: ReviewPlatform, profile = false): string {
  return profile ? "Approve the profile" : `Approve ${REVIEW_PLATFORM_NAME[platform]}`;
}

export type NextStep =
  { to: "platform"; platform: ReviewPlatform } | { to: "post"; id: string } | null;

/**
 * Where to go once a decision is in (`posts` already has it): this post's next platform still to review (after
 * the one decided, then from the start), else the next post still to review, else nowhere.
 */
export function nextStep<P extends Post>(
  posts: readonly P[],
  postId: string,
  decided: ReviewPlatform | "all",
): NextStep {
  const post = posts.find((p) => p.id === postId);
  if (post) {
    const order = sorted(post.versions);
    const at = decided === "all" ? -1 : order.findIndex((v) => v.platform === decided);
    const after = [...order.slice(at + 1), ...order.slice(0, Math.max(0, at))];
    const next = after.find((v) => v.status === "to_review");
    if (next) return { to: "platform", platform: next.platform };
  }
  const at = posts.findIndex((p) => p.id === postId);
  const others = [...posts.slice(at + 1), ...posts.slice(0, Math.max(0, at))];
  const next = others.find((p) => p.client_status === "waiting");
  return next ? { to: "post", id: next.id } : null;
}

/** The toast after a decision: what happened, then where the page goes. */
export function decidedToast(
  decision: "approved" | "changes",
  decided: ReviewPlatform | "all",
  next: NextStep,
  single: boolean,
): string {
  const what =
    decided === "all"
      ? "Every platform approved"
      : single
        ? decision === "approved"
          ? "Approved"
          : "Changes asked"
        : decision === "approved"
          ? `${REVIEW_PLATFORM_NAME[decided]} approved`
          : `Changes asked on ${REVIEW_PLATFORM_NAME[decided]}`;
  if (!next) return decision === "approved" ? `${what}. That’s every post.` : `${what}.`;
  if (next.to === "platform") return `${what}. On to ${REVIEW_PLATFORM_NAME[next.platform]}.`;
  return `${what}. On to the next one.`;
}

/** A post's versions after a decision, before the server answers (to work out where to go). */
export function withDecision(
  post: PublicPost,
  decided: ReviewPlatform | "all",
  decision: "approved" | "changes",
): PublicPost {
  // "All" approves only the versions still to review, like the server (Overnight 1.3): changes asked stay.
  const versions = post.versions.map((v) =>
    (decided === "all" && v.status === "to_review") || v.platform === decided
      ? { ...v, status: decision }
      : v,
  );
  const status: ClientStatus = versions.some((v) => v.status === "changes")
    ? "changes"
    : versions.length && versions.every((v) => v.status === "approved")
      ? "approved"
      : "waiting";
  return { ...post, versions, client_status: status };
}
