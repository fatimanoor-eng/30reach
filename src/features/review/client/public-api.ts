// The client's review link (Part 2, 11 Dec 2026): everything goes through the `review-public` Edge Function,
// which checks the token. No sign-in, no table access. Media come as signed URLs that last an hour, so the page
// loads again every 50 minutes (and when a file fails to load).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { callFunction } from "../../../lib/pulls/api";
import type { GridData } from "../../../../supabase/functions/_shared/profile-grid";
import type { VersionStatus } from "../../../../supabase/functions/_shared/review-versions";
import type { PreviewMedia } from "../identity";
import type { PostKind } from "../profile-rules";
import type { Captions, Formats, LinkCard, Poll } from "../review-formats";
import type { ReviewPlatform } from "../review-rules";
import type { ClientStatus } from "../review-share";
import type { NoteView } from "../review-api";
import type { PinSpot } from "../pin-rules";

export type PublicComment = {
  id: string;
  post_id: string;
  author_name: string;
  author_kind: "team" | "client";
  body: string;
  slide: number;
  pin_x: number | null;
  pin_y: number | null;
  /** Round B2: the platform tab it was left on (null: older notes, on the whole post). */
  platform?: ReviewPlatform | null;
  /** Round C: a box from the pin, in % (null: a pin). */
  box_w?: number | null;
  box_h?: number | null;
  /** Round C: the screen it was left on. */
  view?: NoteView | null;
  /** Round C: a reply's note. */
  parent_id?: string | null;
  /** Round C: its round's number, and whether that's the round on now (earlier ones are read-only). */
  round?: number;
  current?: boolean;
  resolved_at: string | null;
  created_at: string;
  /** Polish round (16 Dec): left from this device (its key matches), so the client can edit or delete it. */
  mine?: boolean;
  /** Polish round: when the client last changed its words (null: never). */
  edited_at?: string | null;
};

/** Round B2: one platform's decision (23d's status dots, "Approve Instagram"). */
export type PublicVersion = {
  platform: ReviewPlatform;
  status: VersionStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  changed_after_approval: boolean;
  /** Sent back with a decision: if it changed since, the page looks again (409 stale). */
  updated_at: string;
};

export type PublicPost = {
  id: string;
  title: string | null;
  caption: string;
  platforms: ReviewPlatform[];
  media: PreviewMedia[];
  goes_live_at: string | null;
  formats: Formats;
  captions: Captions;
  poll: Poll | null;
  thread: { text: string; media: PreviewMedia[] }[];
  link: LinkCard | null;
  /** Polish round (16 Dec): TikTok's sound line (null: "original sound"). */
  sound?: string | null;
  /** Round B1: versions with their own media (the others show `media`). */
  own_media?: Partial<Record<ReviewPlatform, PreviewMedia[]>>;
  client_status: ClientStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  changed_after_approval: boolean;
  /** Round B2: a post, or a profile setup item (one platform; overnight 1.1: every part, images tagged with `part`). */
  kind?: PostKind;
  versions: PublicVersion[];
  comments: PublicComment[];
};

export type PublicReview = {
  /** Round E: the reviewer's name the team set ("Hi Doug"), or null. */
  link: { name: string; expires_at: string; reviewer_name?: string | null };
  client: {
    name: string;
    handles: Partial<Record<ReviewPlatform, string>>;
    logo: string | null;
    /** Round E: the wide logo for the top bar (null: square logo + name). */
    wordmark?: string | null;
    website: string | null;
    /** Round D: the client's bio (null: none). */
    bio?: string | null;
  };
  posts: PublicPost[];
  /** Overnight 1.3: the team's Preview as client before the link is sent: nothing on it is saved. */
  preview?: "draft";
};

/** Round E (23i): what an ended link still says about itself (nothing for a token that never existed). */
export type EndedLink = {
  linkName: string | null;
  client: { name: string; logo: string | null; wordmark: string | null } | null;
};

/** The link was revoked, has expired or never existed. */
export class LinkEnded extends Error {
  constructor(readonly link: EndedLink = { linkName: null, client: null }) {
    super("This link has ended.");
  }
}

/** What went wrong, in words the client can act on. */
export class PublicError extends Error {}

/** Polish round: the note can't be changed any more (the team replied, or it isn't this device's). */
export class NoteLocked extends PublicError {}

/** Round B2: the team changed the post (or it was decided elsewhere) since the page loaded. */
export class Stale extends PublicError {
  constructor() {
    super("This post just changed. Have another look before you decide.");
  }
}

const REFRESH_MS = 50 * 60_000;
export const publicKey = (token: string) => ["review_public", token] as const;

/** numeric() comes back as a string from PostgREST; pins are numbers here. */
const num = (v: unknown) => (v == null ? null : Number(v));
const tidy = (c: PublicComment): PublicComment => ({
  ...c,
  pin_x: num(c.pin_x),
  pin_y: num(c.pin_y),
  box_w: num(c.box_w),
  box_h: num(c.box_h),
  // Notes from before rounds are the current round's.
  current: c.current ?? true,
});

/**
 * Polish round (16 Dec 2026): a random key kept on this device. Its hash goes on each note the client leaves, so
 * they can edit or delete their own notes later from the same browser (no sign-in). Lost if storage is cleared.
 */
const NOTE_KEY = "review_note_key";
export function noteKey(): string | null {
  try {
    const kept = localStorage.getItem(NOTE_KEY);
    if (kept && /^[A-Za-z0-9_-]{32,64}$/.test(kept)) return kept;
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const key = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    localStorage.setItem(NOTE_KEY, key);
    return key;
  } catch {
    // Private mode or storage blocked: notes still go, just not editable later.
    return null;
  }
}
const withKey = () => {
  const key = noteKey();
  return key ? { note_key: key } : {};
};

const OFFLINE = "You’re offline. Nothing on screen is lost: try again once you’re back online.";

async function call<T>(body: Record<string, unknown>): Promise<T> {
  // Overnight 1.4: offline, say so at once instead of waiting on the request.
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    throw new PublicError(OFFLINE);
  const res = await callFunction<T>("review-public", body);
  if (res.ok) return res.data;
  const answer = res.data as {
    error?: string;
    link?: { name?: string };
    client?: { name?: string; logo?: string | null; wordmark?: string | null };
  } | null;
  const code = answer?.error;
  if (code === "link_ended")
    throw new LinkEnded({
      linkName: answer?.link?.name ?? null,
      client: answer?.client
        ? {
            name: answer.client.name ?? "",
            logo: answer.client.logo ?? null,
            wordmark: answer.client.wordmark ?? null,
          }
        : null,
    });
  if (code === "slow_down")
    throw new PublicError("That’s a lot of comments at once. Wait a minute, then send it again.");
  if (code === "stale") throw new Stale();
  if (code === "post_not_found")
    throw new PublicError("This post isn’t on the link any more. Reload the page.");
  if (code === "locked")
    throw new NoteLocked("The team has replied to this note or closed it, so it can’t change now.");
  if (code === "not_yours")
    throw new NoteLocked("Only notes left from this browser can be changed here.");
  if (code === "note_not_found") throw new NoteLocked("This note isn’t here any more.");
  if (res.status === 0) throw new PublicError("Couldn’t reach the server. Check the connection.");
  throw new PublicError("Couldn’t send it. Try again.");
}

/**
 * The link's posts. The first load says "opened" (Round A: the team sees "Doug opened it 2 h ago"), with the name
 * the client gave on this device; reloads don't. `preview` (the team's "Preview as client") is honoured only for a
 * signed-in team member, so it never counts as the client opening it.
 */
export function usePublicReview(
  token: string,
  { name = "", preview = false }: { name?: string; preview?: boolean } = {},
) {
  const opened = useRef(false);
  return useQuery({
    queryKey: publicKey(token),
    queryFn: async () => {
      const first = !opened.current;
      opened.current = true;
      const data = await call<PublicReview>({
        action: "load",
        token,
        ...withKey(),
        ...(first ? { opened: true, ...(name ? { name } : {}) } : {}),
        ...(preview ? { preview: true } : {}),
      });
      return {
        ...data,
        posts: data.posts.map((p) => ({
          ...p,
          versions: p.versions ?? [],
          comments: p.comments.map(tidy),
        })),
      };
    },
    // Signed URLs last an hour: load again before they run out (quietly; the page keeps what it shows).
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,
    retry: (count, error) => !(error instanceof LinkEnded) && count < 1,
  });
}

/**
 * Round F: one platform's real profile grid (the client's own pulled posts, approved Review posts, followers), loaded
 * when a profile screen first shows. Loaded again with the page (signed URLs last an hour). A failure leaves the
 * grid with this link's posts and grey tiles; it never blocks the review.
 */
export function usePublicGrid(
  token: string,
  platform: ReviewPlatform,
  { preview = false, enabled = true }: { preview?: boolean; enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: [...publicKey(token), "profile", platform],
    enabled,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    retry: false,
    queryFn: () =>
      call<GridData>({ action: "profile", token, platform, ...(preview ? { preview: true } : {}) }),
  });
}

/** Where a note is: a pin, or a box from it (Round C). */
export type Spot = PinSpot | null;

/** Put a change into the cached page (a new comment, a decision) without loading it again. */
function usePatchPost(token: string) {
  const queryClient = useQueryClient();
  return (postId: string, change: (p: PublicPost) => PublicPost) =>
    queryClient.setQueryData<PublicReview>(publicKey(token), (old) =>
      old ? { ...old, posts: old.posts.map((p) => (p.id === postId ? change(p) : p)) } : old,
    );
}

const pinFields = (spot: Spot, view: NoteView | null) => ({
  ...(spot
    ? {
        slide: spot.slide,
        pin_x: spot.x,
        pin_y: spot.y,
        ...(spot.w != null && spot.h != null ? { box_w: spot.w, box_h: spot.h } : {}),
      }
    : { slide: 0 }),
  ...(view ? { view } : {}),
});

/** Overnight 1.3: in the team's draft preview, notes and decisions aren't sent (the link isn't with the client). */
export const DRAFT_PREVIEW_MESSAGE =
  "This is a preview. Notes and decisions start once the link is sent.";
function useNotDraft(token: string) {
  const queryClient = useQueryClient();
  return () => {
    if (queryClient.getQueryData<PublicReview>(publicKey(token))?.preview === "draft")
      throw new PublicError(DRAFT_PREVIEW_MESSAGE);
  };
}

export function useComment(token: string) {
  const patch = usePatchPost(token);
  const notDraft = useNotDraft(token);
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async (v: {
      postId: string;
      name: string;
      body: string;
      spot: Spot;
      /** The platform tab it's left on. */
      platform: ReviewPlatform | null;
      /** Round C: the screen it's left on. */
      view: NoteView | null;
      website: string;
    }) => {
      notDraft();
      const res = await call<{ comment: PublicComment | null }>({
        action: "comment",
        token,
        ...withKey(),
        post_id: v.postId,
        name: v.name,
        body: v.body,
        website: v.website,
        ...(v.platform ? { platform: v.platform } : {}),
        ...pinFields(v.spot, v.view),
      });
      return { postId: v.postId, comment: res.comment ? tidy(res.comment) : null };
    },
    onSuccess: ({ postId, comment }) => {
      if (comment) patch(postId, (p) => ({ ...p, comments: [...p.comments, comment] }));
    },
  });
}

/**
 * Round B2: decide on one platform's version, or approve all of them. `seen` comes from the versions on screen
 * (their updated_at): if one changed since, the function answers "stale" and the page loads again.
 */
export function useDecide(token: string) {
  const patch = usePatchPost(token);
  const queryClient = useQueryClient();
  const notDraft = useNotDraft(token);
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async (v: {
      post: PublicPost;
      name: string;
      decision: "approved" | "changes";
      platform: ReviewPlatform | "all";
      note: string;
      spot: Spot;
      view: NoteView | null;
      website: string;
    }) => {
      notDraft();
      const seen = Object.fromEntries(v.post.versions.map((x) => [x.platform, x.updated_at]));
      const res = await call<{
        post: Pick<
          PublicPost,
          "client_status" | "decided_by_name" | "decided_at" | "changed_after_approval" | "versions"
        > | null;
        comment: PublicComment | null;
      }>({
        action: "decide",
        token,
        ...withKey(),
        post_id: v.post.id,
        name: v.name,
        decision: v.decision,
        platform: v.platform,
        seen,
        note: v.note,
        website: v.website,
        ...pinFields(v.spot, v.view),
      });
      return { postId: v.post.id, ...res };
    },
    onSuccess: ({ postId, post, comment }) =>
      patch(postId, (p) => ({
        ...p,
        ...(post ?? {}),
        comments: comment ? [...p.comments, tidy(comment)] : p.comments,
      })),
    // Stale: what's on screen is out of date; show the team's latest before the client decides again.
    onError: (error) => {
      if (error instanceof Stale)
        void queryClient.invalidateQueries({ queryKey: publicKey(token) });
    },
  });
}

/** Polish round (16 Dec 2026): the client changes the words of one of their own notes (this round, no reply yet). */
export function useEditNote(token: string) {
  const patch = usePatchPost(token);
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (v: { postId: string; noteId: string; body: string }) => {
      const key = noteKey();
      if (!key) throw new NoteLocked("This browser can’t keep notes to change later.");
      const res = await call<{ comment: PublicComment | null }>({
        action: "edit_note",
        token,
        note_id: v.noteId,
        note_key: key,
        body: v.body,
      });
      return {
        postId: v.postId,
        noteId: v.noteId,
        comment: res.comment ? tidy(res.comment) : null,
      };
    },
    onSuccess: ({ postId, noteId, comment }) =>
      patch(postId, (p) => ({
        ...p,
        comments: p.comments.map((c) => (c.id === noteId && comment ? comment : c)),
      })),
    // Locked (the team replied meanwhile): show what's there now.
    onError: (error) => {
      if (error instanceof NoteLocked)
        void queryClient.invalidateQueries({ queryKey: publicKey(token) });
    },
  });
}

/** Polish round: the client deletes one of their own notes (this round, no reply yet). */
export function useDeleteNote(token: string) {
  const patch = usePatchPost(token);
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (v: { postId: string; noteId: string }) => {
      const key = noteKey();
      if (!key) throw new NoteLocked("This browser can’t keep notes to change later.");
      await call<{ deleted: string }>({
        action: "delete_note",
        token,
        note_id: v.noteId,
        note_key: key,
      });
      return v;
    },
    onSuccess: ({ postId, noteId }) =>
      patch(postId, (p) => ({
        ...p,
        comments: p.comments.filter((c) => c.id !== noteId && c.parent_id !== noteId),
      })),
    onError: (error) => {
      if (error instanceof NoteLocked)
        void queryClient.invalidateQueries({ queryKey: publicKey(token) });
    },
  });
}
