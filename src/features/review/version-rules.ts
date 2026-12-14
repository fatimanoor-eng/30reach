// Review v2, Round B1 (14 Dec 2026, Figma 24c): the words and states of the post editor's Versions list, and what a
// save sends back to the client as "To review" (the same rule as the database triggers, see versionsReset).
import {
  versionsReset,
  type VersionStatus,
} from "../../../supabase/functions/_shared/review-versions";
import type { PostDraft, ReviewPost } from "./review-api";
import { type FormatId, formatLabel, platformBlocked } from "./review-formats";
import { type MediaType, REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";

export const VERSION_STATUS_LABEL: Record<VersionStatus, string> = {
  to_review: "To review",
  approved: "Approved",
  changes: "Changes asked",
};

/** The status dot on a version row and a preview tab. */
export const VERSION_STATUS_DOT: Record<VersionStatus, string> = {
  to_review: "bg-line-dash",
  approved: "bg-fresh",
  changes: "bg-spark",
};

/** "Carousel · main media", "Thread · 3 parts · own media", "Text". */
export function versionLine(
  platform: ReviewPlatform,
  format: FormatId | null,
  { own, files, parts }: { own: boolean; files: number; parts: number },
): string {
  const out: string[] = [format ? formatLabel(platform, format) : "Pick a format"];
  if (format === "thread") out.push(`${parts + 1} parts`);
  if (own) out.push("own media");
  else if (files) out.push("main media");
  return out.join(" · ");
}

/** Why a platform can't take this media, short ("needs a video or photos"), or null. */
export function needsLine(platform: ReviewPlatform, media: readonly { type: MediaType }[]) {
  const why = platformBlocked(platform, media);
  if (!why) return null;
  const short = why
    .replace(new RegExp(`^${REVIEW_PLATFORM_NAME[platform]} `), "")
    .replace(/\.$/, "");
  return short.charAt(0).toLowerCase() + short.slice(1);
}

/** An off version's row: "Off", or "Off · needs a video or photos" when the main media can't go there. */
export const offLine = (platform: ReviewPlatform, media: readonly { type: MediaType }[]) => {
  const needs = needsLine(platform, media);
  return needs ? `Off · ${needs}` : "Off";
};

/** The versions a save would send back to "To review", and which of them the client had approved. */
export function pendingResets(
  saved: ReviewPost | null,
  draft: PostDraft,
): { platforms: ReviewPlatform[]; approved: ReviewPlatform[] } {
  if (!saved) return { platforms: [], approved: [] };
  const platforms = versionsReset(
    { post: saved, versions: saved.versions },
    { post: draft, versions: draft.versions },
  ) as ReviewPlatform[];
  const approved = platforms.filter(
    (p) => saved.versions.find((v) => v.platform === p)?.status === "approved",
  );
  return { platforms, approved };
}

const names = (platforms: readonly ReviewPlatform[]) => {
  const n = platforms.map((p) => REVIEW_PLATFORM_NAME[p]);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : (n[0] ?? "");
};

/** "Saving sends Instagram back to Doug as “To review”. Other versions stay as they are." */
export function resetLine(
  platforms: readonly ReviewPlatform[],
  versions: number,
  reviewer: string | null,
): string {
  if (!platforms.length) return "";
  const who = reviewer?.trim() || "the client";
  const what = platforms.length === versions && versions > 1 ? "every version" : names(platforms);
  return `Saving sends ${what} back to ${who} as “To review”.${
    platforms.length < versions ? " Other versions stay as they are." : ""
  }`;
}

/** The confirm before a save undoes an approval: title and text. */
export function approvedConfirm(approved: readonly ReviewPlatform[], reviewer: string | null) {
  const who = reviewer?.trim() || "The client";
  const one = approved.length === 1;
  return {
    title: `Send ${names(approved)} back to ${reviewer?.trim() || "the client"}?`,
    description: `${who} approved ${one ? "it" : "them"}. Saving sends ${
      one ? "it" : "them"
    } back as “To review”, marked “Changed after approval”.`,
  };
}
