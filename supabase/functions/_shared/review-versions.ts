// Review v2, Round B1 (14 Dec 2026): one post, a version per platform (docs/REVIEW_V2_PLAN.md §1.4–1.6). Plain
// TypeScript with no imports, so the browser (src/features/review) and review-public use this same file.
//
// A version's caption / media null = it uses the post's main caption / media.
// versionsReset() must agree with the two triggers in 20261227170000_review_versions.sql; scripts/check-review.mjs
// runs the same cases against the database.

export type VersionStatus = "to_review" | "approved" | "changes";

/** What the team edits on a version (the triggers compare exactly these). */
export type VersionContent<M = unknown> = {
  platform: string;
  format: string;
  caption: string | null;
  media: M[] | null;
  poll: unknown;
  thread: unknown[];
  link: unknown;
  /** Polish round (16 Dec): TikTok's sound line ("original sound", a song); null / missing = none. */
  sound?: string | null;
};

export type VersionDecision = {
  status: VersionStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  changed_after_approval: boolean;
};

/** The post's own content that versions can depend on. */
export type PostContent<M = unknown> = {
  title: string | null;
  caption: string;
  media: M[];
  goes_live_at: string | null;
};

/** What the client sees for a version: its own caption and media, else the post's main ones. */
export function effectiveVersion<M, V extends VersionContent<M>>(
  post: { caption: string; media: M[] },
  version: V,
): V & { caption: string; media: M[]; ownCaption: boolean; ownMedia: boolean } {
  return {
    ...version,
    caption: version.caption ?? post.caption,
    media: version.media ?? post.media,
    ownCaption: version.caption !== null,
    ownMedia: version.media !== null,
  };
}

/** A post's status from its versions: any "changes" → changes; all approved → approved; else to_review. */
export function postStatus(versions: readonly { status: VersionStatus }[]): VersionStatus {
  if (versions.some((v) => v.status === "changes")) return "changes";
  if (versions.length && versions.every((v) => v.status === "approved")) return "approved";
  return "to_review";
}

/** The newest decision on any version (who and when, for "Approved by Doug · 2 h ago"). */
export function lastDecision<V extends VersionDecision>(versions: readonly V[]): V | null {
  let out: V | null = null;
  for (const v of versions)
    if (v.decided_at && (!out || Date.parse(v.decided_at) > Date.parse(out.decided_at!))) out = v;
  return out;
}

/** JSON equality with keys in any order (jsonb compares that way). undefined counts as null. */
export function sameJson(a: unknown, b: unknown): boolean {
  return stable(a ?? null) === stable(b ?? null);
}
function stable(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (typeof v === "object")
    return `{${Object.keys(v as object)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

/** Did the team change this version's own content? */
export function versionChanged(before: VersionContent, after: VersionContent): boolean {
  return (
    before.format !== after.format ||
    before.caption !== after.caption ||
    !sameJson(before.media, after.media) ||
    !sameJson(before.poll, after.poll) ||
    !sameJson(before.thread, after.thread) ||
    !sameJson(before.link, after.link) ||
    (before.sound ?? null) !== (after.sound ?? null)
  );
}

/**
 * Which decided versions a save sends back to "To review", in the order given. Same rules as the triggers:
 * the version's own content changed; or the main caption changed and it used it; or the main media changed and it
 * used it; or the title or goes-live date changed. Versions turned off (gone from `after`) aren't listed.
 */
export function versionsReset(
  before: { post: PostContent; versions: readonly (VersionContent & { status: VersionStatus })[] },
  after: { post: PostContent; versions: readonly VersionContent[] },
): string[] {
  const captionChanged = before.post.caption !== after.post.caption;
  const mediaChanged = !sameJson(before.post.media, after.post.media);
  const allChanged =
    (before.post.title ?? null) !== (after.post.title ?? null) ||
    !sameInstant(before.post.goes_live_at, after.post.goes_live_at);
  const out: string[] = [];
  for (const old of before.versions) {
    if (old.status === "to_review") continue;
    const next = after.versions.find((v) => v.platform === old.platform);
    if (!next) continue;
    if (
      allChanged ||
      (captionChanged && old.caption === null) ||
      (mediaChanged && old.media === null) ||
      versionChanged(old, next)
    )
      out.push(old.platform);
  }
  return out;
}

/** Two timestamps for the same moment (the database answers "+00:00" where the browser sends "Z"). */
function sameInstant(a: string | null, b: string | null): boolean {
  if (!a || !b) return !a && !b;
  return Date.parse(a) === Date.parse(b);
}

// ───────────────────────────────────────────── Round B2 (14 Dec 2026): the client decides per platform

/** The client's decision: one platform's version, or "all" (approving only: Fatima's answer 1, 14 Dec). */
export type DecideTarget = string | "all";

/**
 * Which versions a decision changes, or an error: a platform the post doesn't have; "all" with "changes" (asking
 * for changes is always about the platform being looked at). "all" = the versions not approved yet.
 */
export function decideTargets<V extends { platform: string; status: VersionStatus }>(
  versions: readonly V[],
  target: DecideTarget,
  decision: "approved" | "changes",
): { platforms: string[] } | { error: "platform" | "decision" } {
  if (target === "all") {
    if (decision !== "approved") return { error: "decision" };
    return { platforms: approveAll(versions) };
  }
  if (!versions.some((v) => v.platform === target)) return { error: "platform" };
  return { platforms: [target] };
}

/**
 * The versions that changed since the client loaded the page: `seen` is platform → the updated_at they saw. A
 * missing or different time is stale (the team edited it, or another decision came in), so the client looks again
 * instead of deciding on something they haven't seen.
 */
export function staleVersions<V extends { platform: string; updated_at: string }>(
  versions: readonly V[],
  platforms: readonly string[],
  seen: Readonly<Record<string, string>>,
): string[] {
  return platforms.filter((p) => {
    const v = versions.find((x) => x.platform === p);
    return !v || !seen[p] || !sameInstant(seen[p], v.updated_at);
  });
}

/**
 * "Approve all": the versions it changes, the ones still to review. Overnight 1.3: not one the client asked changes
 * on (approving all right after asking would undo the request); that one is approved on its own tab.
 */
export function approveAll<V extends { platform: string; status: VersionStatus }>(
  versions: readonly V[],
): string[] {
  return versions.filter((v) => v.status === "to_review").map((v) => v.platform);
}
