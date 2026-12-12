// Review, Part 1 (10 Dec 2026, Figma 22d "Review · add a post", 22e "Review · three preview views"): upload a
// post, see it the way people will on each platform, and add it to a review link. The open post is in the URL
// (?post=id). Desktop: composer left, preview right. Below 1200 px the preview goes under the composer.
// Part 2 (11 Dec): "Copy review link" and its menu (expiry, revoke, new link) in the header, the open post's
// Feedback under the preview (the client's pins, resolve, reply), client status and unread counts in All posts.
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { useClient } from "../../lib/useClient";
import { AllPostsDrawer } from "./AllPostsDrawer";
import { Composer } from "./Composer";
import type { PreviewMedia } from "./identity";
import { IdentityContext, useTeamIdentity } from "./identity";
import {
  type ReviewComment,
  type ReviewPost,
  useMarkRead,
  useMediaUrls,
  useReviewComments,
  useReviewLinks,
  useReviewPosts,
  useReviewReads,
} from "./review-api";
import { ReviewLinkMenu } from "./ReviewLinkMenu";
import { unreadCount } from "./review-share";
import { TeamFeedback } from "./TeamFeedback";
import { domainOf, normalizeUrl } from "./review-formats";
import { etToIso } from "./review-rules";
import { ReviewPreview } from "./ReviewPreview";
import { type ComposerItem, useComposer } from "./use-composer";

const DESCRIPTION = "Upload a post, see it the way people will, then send it to the client.";

export function ReviewPage() {
  const client = useClient();
  const clientId = client.data?.id;
  const links = useReviewLinks(clientId);
  const posts = useReviewPosts(clientId);
  const comments = useReviewComments(clientId);
  const reads = useReviewReads(!!clientId);
  const markRead = useMarkRead();
  const identity = useTeamIdentity();
  const composer = useComposer(clientId);
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const wanted = params.get("post");
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** Leaving a post with unsaved changes: what to do once they agree. */
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [discarding, setDiscarding] = useState(false);

  const { state, load } = composer;

  // ?post=id opens that post (on arrival, the back button, or from All posts).
  useEffect(() => {
    if (!wanted || !posts.data || wanted === state.postId) return;
    const post = posts.data.find((p) => p.id === wanted);
    if (post) load(post);
    else setParams({}, { replace: true });
  }, [wanted, posts.data, state.postId, load, setParams]);

  const allPosts = useMemo(() => posts.data ?? [], [posts.data]);
  const savedPost = allPosts.find((p) => p.id === state.postId && !state.isNew) ?? null;
  const paths = useMemo(() => {
    const out = [...state.items, ...state.thread.flatMap((p) => p.items)]
      .filter((i) => !i.localUrl)
      .map((i) => i.path);
    for (const p of allPosts) if (p.media[0]) out.push(p.media[0].path);
    for (const m of savedPost?.media ?? []) out.push(m.path);
    return out;
  }, [state.items, state.thread, allPosts, savedPost]);

  const commentRows = comments.data;
  const commentsByPost = useMemo(() => {
    const out = new Map<string, ReviewComment[]>();
    for (const c of commentRows ?? []) out.set(c.post_id, [...(out.get(c.post_id) ?? []), c]);
    return out;
  }, [commentRows]);
  const unread = useMemo(() => {
    const out = new Map<string, number>();
    for (const [postId, list] of commentsByPost) {
      const n = unreadCount(list, reads.data?.get(postId));
      if (n) out.set(postId, n);
    }
    return out;
  }, [commentsByPost, reads.data]);
  // Opening a post (or a new client comment on the open one) marks its comments as seen, for me.
  const openUnread = savedPost ? (unread.get(savedPost.id) ?? 0) : 0;
  const { mutate: markSeen } = markRead;
  useEffect(() => {
    if (savedPost && openUnread > 0 && reads.data) markSeen(savedPost.id);
  }, [savedPost, openUnread, reads.data, markSeen]);
  const urls = useMediaUrls(paths);

  const toPreview = (items: ComposerItem[]): PreviewMedia[] =>
    items
      .filter((i) => !i.error)
      .map((i) => ({
        key: i.key,
        type: i.type,
        url: i.localUrl ?? urls.data?.get(i.path) ?? null,
        width: i.width,
        height: i.height,
        pages: i.pages,
      }));
  const media = toPreview(state.items);
  const others: PreviewMedia[] = state.linkId
    ? allPosts
        .filter((p) => p.review_link_id === state.linkId && p.id !== state.postId && p.media[0])
        .map((p) => ({ ...p.media[0], key: p.id, url: urls.data?.get(p.media[0].path) ?? null }))
    : [];

  const showError = (title: string) => toast.show({ title, pose: "error" });

  /** Run `go` now, or after "Discard changes?" when the open post has unsaved work. */
  const leave = (go: () => void) => {
    if (composer.dirty || composer.uploading) setPending(() => go);
    else go();
  };
  const startNew = () =>
    leave(() => {
      setDrawerOpen(false);
      load(null);
      setParams({}, { replace: false });
    });
  const open = (post: ReviewPost) =>
    leave(() => {
      setDrawerOpen(false);
      load(post);
      setParams({ post: post.id });
    });

  async function save(status: "draft" | "in_review") {
    try {
      const post = await composer.submit(status);
      const link = links.data?.find((l) => l.id === post.review_link_id)?.name;
      toast.show({
        title: status === "in_review" ? `Added to ${link ?? "the review link"}` : "Draft saved",
        pose: "success",
      });
      if (wanted !== post.id) setParams({ post: post.id }, { replace: true });
    } catch (e) {
      showError(e instanceof Error ? e.message : "Couldn’t save the post. Try again.");
    }
  }

  const header = (
    <PageHeader
      title="Review"
      description={DESCRIPTION}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {clientId && links.data && (
            <ReviewLinkMenu clientId={clientId} links={links.data} focusId={state.linkId} />
          )}
          <Button variant="secondary" onClick={() => setDrawerOpen(true)} disabled={!posts.data}>
            All posts
            <span className="font-mono text-small text-muted">{allPosts.length}</span>
            {unread.size > 0 && (
              <span className="sr-only">
                , {[...unread.values()].reduce((a, b) => a + b, 0)} unread comments
              </span>
            )}
            {unread.size > 0 && (
              <span aria-hidden="true" className="size-2 rounded-full bg-spark" />
            )}
          </Button>
        </div>
      }
    />
  );

  if (client.isError || links.isError || posts.isError)
    return (
      <>
        {header}
        <LoadError
          title="Couldn’t load Review"
          onRetry={() => {
            void links.refetch();
            void posts.refetch();
          }}
        />
      </>
    );
  if (!clientId || links.isPending || posts.isPending)
    return (
      <>
        {header}
        <div
          aria-busy="true"
          aria-label="Loading Review"
          className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)]"
        >
          <SkeletonCard className="h-160" />
          <SkeletonCard className="h-160" />
        </div>
      </>
    );

  const savedMedia = (savedPost?.media ?? []).map((m) => ({
    ...m,
    key: m.path,
    url: urls.data?.get(m.path) ?? null,
  }));
  const postComments = savedPost ? (commentsByPost.get(savedPost.id) ?? []) : [];

  return (
    <IdentityContext.Provider value={identity}>
      {header}
      <div className="grid items-stretch gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)]">
        <Composer
          composer={composer}
          clientId={clientId}
          links={links.data ?? []}
          urls={urls.data}
          onSave={(status) => void save(status)}
          onError={(messages) => showError(messages.join(" "))}
        />
        <div className="flex min-w-0 flex-col gap-6">
          <ReviewPreview
            // A new or opened post starts on its first platform's feed, the same way every time.
            key={state.postId}
            platforms={composer.platforms}
            formats={composer.formats}
            caption={state.caption}
            captions={state.captions}
            onCaption={composer.setPlatformCaption}
            media={media}
            others={others}
            goesLiveAt={state.goesLive ? etToIso(state.goesLive) : null}
            poll={state.poll}
            thread={state.thread.map((p) => ({ text: p.text, media: toPreview(p.items) }))}
            link={
              normalizeUrl(state.link.input)
                ? (state.link.card ?? {
                    url: normalizeUrl(state.link.input)!,
                    domain: domainOf(normalizeUrl(state.link.input)!),
                    title: null,
                    image: null,
                  })
                : null
            }
          />
          {savedPost && (savedPost.status === "in_review" || postComments.length > 0) && (
            <TeamFeedback
              key={`feedback-${savedPost.id}`}
              clientId={clientId}
              post={savedPost}
              comments={postComments}
              media={savedMedia}
            />
          )}
        </div>
      </div>

      <AllPostsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        clientId={clientId}
        posts={allPosts}
        unread={unread}
        links={links.data ?? []}
        urls={urls.data}
        currentId={state.postId}
        onOpen={open}
        onNew={startNew}
        onDeleted={(post) => {
          toast.show({ title: "Post deleted", pose: "success" });
          if (post.id === state.postId) {
            load(null);
            setParams({}, { replace: true });
          }
        }}
        onError={showError}
      />

      <ConfirmDialog
        open={!!pending}
        onClose={() => !discarding && setPending(null)}
        title="Discard changes?"
        description={
          composer.hasUnsavedUploads
            ? "This post isn’t saved. Its caption and uploaded files will be removed."
            : "The changes you made since the last save will be lost."
        }
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        busy={discarding}
        onConfirm={() => {
          const go = pending;
          setDiscarding(true);
          void composer
            .discard()
            .catch(() => undefined)
            .finally(() => {
              setDiscarding(false);
              setPending(null);
              go?.();
            });
        }}
      />
    </IdentityContext.Provider>
  );
}
