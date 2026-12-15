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
/** Round C: the screen a note was left on (the client page's views; profile setup's page views). */
export const NOTE_VIEWS = [
  "feed",
  "profile",
  "opened",
  "full",
  "post",
  "page_desktop",
  "page_phone",
] as const;
export type NoteView = (typeof NOTE_VIEWS)[number];
/** Round C: a box is at least this big each way (% of the media), so a click never makes a sliver. */
export const BOX_MIN = 1;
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
      /** Round F: the profile grid's data for one platform (loaded when a profile screen first opens). */
      action: "profile";
      token: string;
      platform: string;
      /** "Preview as client" on a link not sent yet: only for a signed-in team member (index.ts checks). */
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
      /** Round C: a box from the pin (its top-left corner), in % of the media; null = a pin. */
      box: { w: number; h: number } | null;
      /** Round C: the view it was left on (null: none given). */
      view: NoteView | null;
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
      box: { w: number; h: number } | null;
      view: NoteView | null;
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

/**
 * Round C: a box from a pin: both sides or neither, numbers, at least BOX_MIN, inside the media (the pin is the
 * top-left corner). null = a pin (or nothing); undefined = not a valid box.
 */
export function cleanBox(
  pin: { x: number; y: number } | null,
  w: unknown,
  h: unknown,
): { w: number; h: number } | null | undefined {
  if (w == null && h == null) return null;
  if (!pin || typeof w !== "number" || typeof h !== "number") return undefined;
  if (!Number.isFinite(w) || !Number.isFinite(h)) return undefined;
  const box = { w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100 };
  if (box.w < BOX_MIN || box.h < BOX_MIN) return undefined;
  if (pin.x + box.w > 100.01 || pin.y + box.h > 100.01) return undefined;
  return box;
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
  if (action === "profile") {
    if (!isPlatform(body.platform)) return { error: "bad_request", field: "platform" };
    return { action, token, platform: body.platform, preview: body.preview === true };
  }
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
  const box = cleanBox(pin, body.box_w, body.box_h);
  if (box === undefined) return { error: "bad_request", field: "box" };
  if (body.view != null && !(NOTE_VIEWS as readonly unknown[]).includes(body.view))
    return { error: "bad_request", field: "view" };
  const view = (body.view ?? null) as NoteView | null;

  if (action === "comment") {
    const comment = cleanBody(body.body);
    if (!comment) return { error: "bad_request", field: "body" };
    if (body.platform != null && !isPlatform(body.platform))
      return { error: "bad_request", field: "platform" };
    const platform = body.platform == null ? null : (body.platform as string);
    return { action, token, postId, name, body: comment, slide, pin, box, view, platform, trap };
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
  return {
    action,
    token,
    postId,
    name,
    decision,
    note,
    slide,
    pin,
    box,
    view,
    platform,
    seen,
    trap,
  };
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
  /** Round C: the round the link is in now. */
  current_round_id?: string | null;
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
  /** Profile setup items (overnight 1.1): which part of the profile the image is. */
  part?: "banner" | "avatar";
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
    ...(m.part ? { part: m.part } : {}),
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

// ───────────────────────────────────────────── Round C: what the client may see

export type NoteRow = {
  id: string;
  round_id: string | null;
  parent_id: string | null;
  hidden_from_client: boolean;
};
export type RoundRow = { id: string; number: number; kind: "internal" | "client" };

/**
 * The notes the client may see, each with its round's number and whether it is from the round they're in now
 * (Fatima, 15 Dec: earlier client rounds stay, collapsed and read-only):
 * - only notes in a client round, up to the current one: never an internal round's (resolved or not), never a
 *   draft's (no round);
 * - never one the team hid from the client;
 * - a reply only when its note is shown.
 * Keeps the order it was given. The `hidden_from_client` flag and the round id don't go to the client.
 */
/**
 * Round C: is the link with the client now (its current round is a client round)? Only then does the client see
 * posts or write: a comment or a decision is refused before anything is saved, never half-saved (15 Dec: a "changes"
 * decision on a link still in Round 1 saved the decision and the note, then answered 500).
 */
export function withClient(rounds: readonly RoundRow[], currentRoundId: string | null): boolean {
  return !!currentRoundId && rounds.some((r) => r.id === currentRoundId && r.kind === "client");
}

export function clientNotes<N extends NoteRow>(
  notes: readonly N[],
  rounds: readonly RoundRow[],
  currentRoundId: string | null,
): (Omit<N, "hidden_from_client" | "round_id"> & { round: number; current: boolean })[] {
  const byId = new Map(rounds.map((r) => [r.id, r]));
  const current = currentRoundId ? byId.get(currentRoundId) : undefined;
  if (!current || current.kind !== "client") return [];
  const shown = (n: NoteRow) => {
    const round = n.round_id ? byId.get(n.round_id) : undefined;
    return (
      !!round && round.kind === "client" && round.number <= current.number && !n.hidden_from_client
    );
  };
  const tops = new Map(notes.filter((n) => !n.parent_id).map((n) => [n.id, n]));
  return notes
    .filter((n) => {
      if (!shown(n)) return false;
      if (!n.parent_id) return true;
      const parent = tops.get(n.parent_id);
      return !!parent && shown(parent);
    })
    .map((n) => {
      const round = byId.get(n.round_id!)!;
      const out = { ...n, round: round.number, current: round.id === current.id } as Partial<N> & {
        round: number;
        current: boolean;
      };
      delete out.hidden_from_client;
      delete out.round_id;
      return out as Omit<N, "hidden_from_client" | "round_id"> & {
        round: number;
        current: boolean;
      };
    });
}
