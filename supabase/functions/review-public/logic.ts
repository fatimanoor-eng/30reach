// review-public (Review Part 2, 11 Dec 2026): the checks, with no I/O, so they can be tested.
// See index.ts for what the function does.
import {
  type DecideTarget,
  lastDecision,
  postStatus,
  type VersionStatus,
} from "../_shared/review-versions.ts";

export const TOKEN_RE = /^[A-Za-z0-9_-]{43,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const NAME_MAX = 60;
export const BODY_MAX = 2000;
/** Client comments (and "Ask for changes" notes) per link per minute. */
export const COMMENTS_PER_MINUTE = 10;
/** Signed media URLs last an hour; the page loads again before then. */
export const MEDIA_URL_SECONDS = 3600;

export type Pin = { slide: number; x: number; y: number };

export const PLATFORMS = ["instagram", "facebook", "x", "linkedin", "tiktok"] as const;
const isPlatform = (v: unknown): v is string =>
  typeof v === "string" && (PLATFORMS as readonly string[]).includes(v);

export type PublicRequest =
  | {
      action: "load";
      token: string;
      /** The page's first load (not its hourly reload): the client opened the link. */
      opened: boolean;
      /** The name the client gave on this device, if any. */
      name: string | null;
      /** "Preview as client": only honoured for a signed-in team member (index.ts checks). */
      preview: boolean;
    }
  | {
      action: "comment";
      token: string;
      postId: string;
      name: string;
      body: string;
      slide: number;
      pin: { x: number; y: number } | null;
      /** Round B2: the platform tab it was left on (null: none given). */
      platform: string | null;
      /** The hidden field: a person leaves it empty. */
      trap: boolean;
    }
  | {
      action: "decide";
      token: string;
      postId: string;
      name: string;
      decision: "approved" | "changes";
      /** What should change (required for "changes"); saved as a comment, with its pin if any. */
      note: string;
      slide: number;
      pin: { x: number; y: number } | null;
      /** Round B2: one platform's version, or "all" (approving only). */
      platform: DecideTarget;
      /** platform → the version's updated_at the client saw (stale → 409, the page looks again). */
      seen: Record<string, string>;
      trap: boolean;
    };

export type BadRequest = { error: "bad_request"; field: string };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const chars = (s: string) => Array.from(s).length;

/** A name, a comment: trimmed, inside the limits. */
export function cleanName(v: unknown): string | null {
  const s = text(v).replace(/\s+/g, " ");
  return s && chars(s) <= NAME_MAX ? s : null;
}
export function cleanBody(v: unknown): string | null {
  const s = text(v);
  return s && chars(s) <= BODY_MAX ? s : null;
}

/** A pin: x and y in % (0–100, two decimals), or none. */
export function cleanPin(x: unknown, y: unknown): { x: number; y: number } | null | undefined {
  if (x == null && y == null) return null;
  if (typeof x !== "number" || typeof y !== "number") return undefined;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  if (x < 0 || x > 100 || y < 0 || y > 100) return undefined;
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}

export function parseRequest(body: Record<string, unknown>): PublicRequest | BadRequest {
  const token = text(body.token);
  if (!TOKEN_RE.test(token)) return { error: "bad_request", field: "token" };
  const action = body.action;
  if (action === "load")
    return {
      action,
      token,
      opened: body.opened === true,
      name: cleanName(body.name),
      preview: body.preview === true,
    };
  if (action !== "comment" && action !== "decide") return { error: "bad_request", field: "action" };

  const postId = text(body.post_id);
  if (!UUID_RE.test(postId)) return { error: "bad_request", field: "post_id" };
  const name = cleanName(body.name);
  if (!name) return { error: "bad_request", field: "name" };
  const trap = text(body.website) !== "";

  const slide = body.slide == null ? 0 : body.slide;
  if (typeof slide !== "number" || !Number.isInteger(slide) || slide < 0 || slide > 299)
    return { error: "bad_request", field: "slide" };
  const pin = cleanPin(body.pin_x, body.pin_y);
  if (pin === undefined) return { error: "bad_request", field: "pin" };

  if (action === "comment") {
    const comment = cleanBody(body.body);
    if (!comment) return { error: "bad_request", field: "body" };
    if (body.platform != null && !isPlatform(body.platform))
      return { error: "bad_request", field: "platform" };
    const platform = body.platform == null ? null : (body.platform as string);
    return { action, token, postId, name, body: comment, slide, pin, platform, trap };
  }

  const decision = body.decision;
  if (decision !== "approved" && decision !== "changes")
    return { error: "bad_request", field: "decision" };
  const note = body.note == null || body.note === "" ? "" : cleanBody(body.note);
  if (note === null) return { error: "bad_request", field: "note" };
  // "Ask for changes" needs a comment saying what.
  if (decision === "changes" && !note) return { error: "bad_request", field: "note" };
  const platform = body.platform;
  if (platform !== "all" && !isPlatform(platform))
    return { error: "bad_request", field: "platform" };
  // "Approve all" only approves: asking for changes is about the platform being looked at.
  if (platform === "all" && decision === "changes")
    return { error: "bad_request", field: "decision" };
  const seen = cleanSeen(body.seen);
  if (!seen) return { error: "bad_request", field: "seen" };
  return { action, token, postId, name, decision, note, slide, pin, platform, seen, trap };
}

/** { instagram: "2026-12-14T10:00:00.123+00:00", … }: platform names to timestamps, nothing else. */
export function cleanSeen(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, string> = {};
  for (const [k, t] of Object.entries(v as Record<string, unknown>)) {
    if (!isPlatform(k) || typeof t !== "string" || t.length > 40 || Number.isNaN(Date.parse(t)))
      return null;
    out[k] = t;
  }
  return out;
}

export type LinkRow = {
  id: string;
  client_id: string;
  name: string;
  expires_at: string;
  revoked_at: string | null;
};

/** A link works until it is revoked or its date passes. */
export const linkOpen = (link: LinkRow | null, now = Date.now()): link is LinkRow =>
  !!link && !link.revoked_at && Date.parse(link.expires_at) > now;

/**
 * Record "the client opened it"? Only on the page's first load, and not for a team preview. `isTeam` is asked
 * only when the request says it is a preview (it costs a call).
 */
export async function shouldStampOpened(
  req: { opened: boolean; preview: boolean },
  isTeam: () => Promise<boolean>,
): Promise<boolean> {
  if (!req.opened) return false;
  if (req.preview && (await isTeam())) return false;
  return true;
}

/** Too many client comments on this link in the last minute? */
export const overLimit = (recent: number) => recent >= COMMENTS_PER_MINUTE;

export type StoredMedia = {
  path: string;
  type: "image" | "video" | "pdf";
  width: number | null;
  height: number | null;
  pages?: number | null;
};

/** Every file a post shows (its media, then each thread part's), for one batch of signed URLs. */
export function mediaPaths(post: { media: StoredMedia[]; thread: { media: StoredMedia[] }[] }) {
  return [...post.media, ...post.thread.flatMap((p) => p.media)].map((m) => m.path);
}

/** A file as the client gets it: no storage path, a short-lived URL instead. */
export function publicMedia(m: StoredMedia, key: string, urls: Map<string, string>) {
  return {
    key,
    type: m.type,
    width: m.width ?? null,
    height: m.height ?? null,
    ...(m.type === "pdf" ? { pages: m.pages ?? null } : {}),
    url: urls.get(m.path) ?? null,
  };
}

/** Posts in the order they go live (no date last), then oldest first. */
export function byGoLive<T extends { goes_live_at: string | null; created_at: string }>(
  a: T,
  b: T,
) {
  if (a.goes_live_at && b.goes_live_at && a.goes_live_at !== b.goes_live_at)
    return a.goes_live_at < b.goes_live_at ? -1 : 1;
  if (!!a.goes_live_at !== !!b.goes_live_at) return a.goes_live_at ? -1 : 1;
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
}

// ───────────────────────────────────────────── Round B1 (14 Dec 2026): versions

export type VersionRow = {
  platform: string;
  format: string;
  caption: string | null;
  media: StoredMedia[] | null;
  poll: unknown;
  thread: { text: string; media: StoredMedia[] }[] | null;
  link: unknown;
  status: VersionStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  changed_after_approval: boolean;
  position: number;
  updated_at: string;
};

const ORDER = ["instagram", "facebook", "x", "linkedin", "tiktok"];

/** Every file the post's versions show besides the main media (their own media, X's thread parts). */
export function versionPaths(versions: readonly VersionRow[]): string[] {
  return versions.flatMap((v) => [
    ...(v.media ?? []).map((m) => m.path),
    ...(v.thread ?? []).flatMap((p) => p.media.map((m) => m.path)),
  ]);
}

/**
 * What today's client page reads, worked out from the versions (B2 sends the versions themselves): platforms in
 * the usual order, each one's format, own captions, the poll / thread / link, versions with their own media, and
 * the post's status ("waiting" = a version still to review) with its newest decision.
 */
export function postFromVersions(versions: readonly VersionRow[]) {
  const sorted = [...versions].sort(
    (a, b) => ORDER.indexOf(a.platform) - ORDER.indexOf(b.platform),
  );
  const formats: Record<string, string> = {};
  const captions: Record<string, string> = {};
  for (const v of sorted) {
    formats[v.platform] = v.format;
    if (v.caption !== null) captions[v.platform] = v.caption;
  }
  const status = postStatus(sorted);
  const decided = lastDecision(sorted);
  return {
    platforms: sorted.map((v) => v.platform),
    formats,
    captions,
    poll: sorted.find((v) => v.poll)?.poll ?? null,
    thread: sorted.find((v) => v.platform === "x")?.thread ?? [],
    link: sorted.find((v) => v.link)?.link ?? null,
    own: sorted
      .filter((v) => v.media !== null)
      .map((v) => ({ platform: v.platform, media: v.media! })),
    client_status: status === "to_review" ? "waiting" : status,
    decided_by_name: decided?.decided_by_name ?? null,
    decided_at: decided?.decided_at ?? null,
    changed_after_approval: sorted.some(
      (v) => v.changed_after_approval && v.status === "to_review",
    ),
    // Round B2: each version's decision, for the status dots and "Approve Instagram".
    versions: sorted.map((v) => ({
      platform: v.platform,
      status: v.status,
      decided_by_name: v.decided_by_name,
      decided_at: v.decided_at,
      changed_after_approval: v.changed_after_approval,
      updated_at: v.updated_at,
    })),
  };
}
