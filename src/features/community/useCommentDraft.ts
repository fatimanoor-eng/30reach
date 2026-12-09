import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AiError, type CommentMode, draftComment } from "../../lib/ai/ai-api";
import { useRememberDraft } from "./community-api";
import type { CommunityPost } from "./community-feed";

/**
 * Blip's draft for the open post (19e, 21a "Click a post: Blip drafts a comment"):
 * - a saved draft (community_posts.draft) shows at once, no Groq call;
 * - a NEW post without one is drafted when it's opened; Commented / Skipped posts wait for "Draft a comment";
 * - Shorter / Warmer / Add a question / Rewrite change the text as it is now, edits included;
 * - the person can edit the text; what's copied is what they see.
 * `active`: the post is open now (a closing sheet keeps showing its text but never starts a draft).
 */
export function useCommentDraft(post: CommunityPost | null, active = true) {
  const remember = useRememberDraft();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const id = post?.id ?? null;

  const first = useQuery({
    queryKey: ["comment-draft", id],
    enabled: active && !!post && !post.draft && post.status === "new",
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
    queryFn: async () => {
      const { draft } = await draftComment(id!);
      remember(id!, draft);
      return draft;
    },
  });

  const change = useMutation({
    mutationFn: ({
      postId,
      mode,
      current,
    }: {
      postId: string;
      mode: CommentMode;
      current: string;
    }) => draftComment(postId, mode, current),
    onSuccess: ({ draft }, { postId }) => {
      remember(postId, draft);
      setEdits((e) => {
        const rest = { ...e };
        delete rest[postId];
        return rest;
      });
    },
  });

  const saved = post?.draft?.text ?? first.data?.text ?? "";
  const text = id ? (edits[id] ?? saved) : "";
  const busy = first.isFetching || (change.isPending && change.variables?.postId === id);
  const failed =
    (change.isError && change.variables?.postId === id ? change.error : null) ??
    (!post?.draft && first.isError ? first.error : null);

  return {
    text,
    busy,
    /** Blip's words for what went wrong (rate limit with its wait, or "something went wrong"). */
    error: failed
      ? failed instanceof AiError
        ? failed.message
        : new AiError("failed").message
      : null,
    /** A post that has never had a draft and isn't being drafted (Commented / Skipped, or a failure). */
    empty: !text && !busy,
    setText: (t: string) => id && setEdits((e) => ({ ...e, [id]: t })),
    run: (mode: CommentMode) => {
      if (!id) return;
      change.reset();
      if (mode === "draft" && !post?.draft && first.isError) return void first.refetch();
      change.mutate({ postId: id, mode, current: text });
    },
  };
}
