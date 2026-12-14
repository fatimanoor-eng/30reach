// The client's review link (Part 2, 11 Dec 2026): everything goes through the `review-public` Edge Function,
// which checks the token. No sign-in, no table access. Media come as signed URLs that last an hour, so the page
// loads again every 50 minutes (and when a file fails to load).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { callFunction } from "../../../lib/pulls/api";
import type { PreviewMedia } from "../identity";
import type { Captions, Formats, LinkCard, Poll } from "../review-formats";
import type { ReviewPlatform } from "../review-rules";
import type { ClientStatus } from "../review-share";

export type PublicComment = {
  id: string;
  post_id: string;
  author_name: string;
  author_kind: "team" | "client";
  body: string;
  slide: number;
  pin_x: number | null;
  pin_y: number | null;
  resolved_at: string | null;
  created_at: string;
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
  /** Round B1: versions with their own media (the others show `media`). */
  own_media?: Partial<Record<ReviewPlatform, PreviewMedia[]>>;
  client_status: ClientStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  changed_after_approval: boolean;
  comments: PublicComment[];
};

export type PublicReview = {
  link: { name: string; expires_at: string };
  client: {
    name: string;
    handles: Partial<Record<ReviewPlatform, string>>;
    logo: string | null;
    website: string | null;
  };
  posts: PublicPost[];
};

/** The link was revoked, has expired or never existed. */
export class LinkEnded extends Error {
  constructor() {
    super("This link has ended.");
  }
}

/** What went wrong, in words the client can act on. */
export class PublicError extends Error {}

const REFRESH_MS = 50 * 60_000;
export const publicKey = (token: string) => ["review_public", token] as const;

/** numeric() comes back as a string from PostgREST; pins are numbers here. */
const tidy = (c: PublicComment): PublicComment => ({
  ...c,
  pin_x: c.pin_x == null ? null : Number(c.pin_x),
  pin_y: c.pin_y == null ? null : Number(c.pin_y),
});

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await callFunction<T>("review-public", body);
  if (res.ok) return res.data;
  const code = (res.data as { error?: string } | null)?.error;
  if (code === "link_ended") throw new LinkEnded();
  if (code === "slow_down")
    throw new PublicError("That’s a lot of comments at once. Wait a minute, then send it again.");
  if (code === "post_not_found")
    throw new PublicError("This post isn’t on the link any more. Reload the page.");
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
        ...(first ? { opened: true, ...(name ? { name } : {}) } : {}),
        ...(preview ? { preview: true } : {}),
      });
      return {
        ...data,
        posts: data.posts.map((p) => ({ ...p, comments: p.comments.map(tidy) })),
      };
    },
    // Signed URLs last an hour: load again before they run out (quietly; the page keeps what it shows).
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,
    retry: (count, error) => !(error instanceof LinkEnded) && count < 1,
  });
}

export type Spot = { slide: number; x: number; y: number } | null;

/** Put a change into the cached page (a new comment, a decision) without loading it again. */
function usePatchPost(token: string) {
  const queryClient = useQueryClient();
  return (postId: string, change: (p: PublicPost) => PublicPost) =>
    queryClient.setQueryData<PublicReview>(publicKey(token), (old) =>
      old ? { ...old, posts: old.posts.map((p) => (p.id === postId ? change(p) : p)) } : old,
    );
}

const pinFields = (spot: Spot) =>
  spot ? { slide: spot.slide, pin_x: spot.x, pin_y: spot.y } : { slide: 0 };

export function useComment(token: string) {
  const patch = usePatchPost(token);
  return useMutation({
    mutationFn: async (v: {
      postId: string;
      name: string;
      body: string;
      spot: Spot;
      website: string;
    }) => {
      const res = await call<{ comment: PublicComment | null }>({
        action: "comment",
        token,
        post_id: v.postId,
        name: v.name,
        body: v.body,
        website: v.website,
        ...pinFields(v.spot),
      });
      return { postId: v.postId, comment: res.comment ? tidy(res.comment) : null };
    },
    onSuccess: ({ postId, comment }) => {
      if (comment) patch(postId, (p) => ({ ...p, comments: [...p.comments, comment] }));
    },
  });
}

export function useDecide(token: string) {
  const patch = usePatchPost(token);
  return useMutation({
    mutationFn: async (v: {
      postId: string;
      name: string;
      decision: "approved" | "changes";
      note: string;
      spot: Spot;
      website: string;
    }) => {
      const res = await call<{
        post: Pick<
          PublicPost,
          "client_status" | "decided_by_name" | "decided_at" | "changed_after_approval"
        > | null;
        comment: PublicComment | null;
      }>({
        action: "decide",
        token,
        post_id: v.postId,
        name: v.name,
        decision: v.decision,
        note: v.note,
        website: v.website,
        ...pinFields(v.spot),
      });
      return { postId: v.postId, ...res };
    },
    onSuccess: ({ postId, post, comment }) =>
      patch(postId, (p) => ({
        ...p,
        ...(post ?? {}),
        comments: comment ? [...p.comments, tidy(comment)] : p.comments,
      })),
  });
}
