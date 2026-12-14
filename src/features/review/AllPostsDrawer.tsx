// "All posts" (22d header button): every review post of this client, newest first. A row opens the post in the
// composer; the bin deletes it (and its files) after our ConfirmDialog. Part 2: each post in review shows the
// client’s answer (To review / Approved / Changes asked) and how many of their comments I haven't seen.
import { MessageCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/EmptyState";
import { PLATFORM_LOGO } from "./PlatformChips";
import { profileLine } from "./profile-rules";
import { type ReviewLink, type ReviewPost, useDeletePost } from "./review-api";
import { etDay, firstLine, goesLiveLabel, REVIEW_PLATFORM_NAME } from "./review-rules";
import { STATUS_LABEL, STATUS_PILL } from "./review-share";

export function AllPostsDrawer({
  open,
  onClose,
  clientId,
  posts,
  unread,
  links,
  urls,
  currentId,
  onOpen,
  onNew,
  onDeleted,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string;
  posts: ReviewPost[];
  /** Client comments I haven't seen, per post. */
  unread: Map<string, number>;
  links: ReviewLink[];
  urls: Map<string, string> | undefined;
  currentId: string;
  onOpen: (post: ReviewPost) => void;
  onNew: () => void;
  onDeleted: (post: ReviewPost) => void;
  onError: (message: string) => void;
}) {
  const remove = useDeletePost(clientId);
  const [deleting, setDeleting] = useState<ReviewPost | null>(null);
  const linkName = (id: string | null) => links.find((l) => l.id === id)?.name ?? null;

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title="All posts"
        description={`${posts.length} ${posts.length === 1 ? "post" : "posts"} for review`}
        footer={
          <Button fullWidth onClick={onNew}>
            New post
          </Button>
        }
      >
        {posts.length === 0 ? (
          <EmptyState
            label="All posts"
            title="No posts yet"
            text="Posts you save or add to a review link show up here."
          />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {posts.map((post) => {
              const cover = post.media[0];
              const url = cover ? urls?.get(cover.path) : undefined;
              const link = linkName(post.review_link_id);
              return (
                <li key={post.id} className="flex items-center gap-3 py-3">
                  <button
                    type="button"
                    onClick={() => onOpen(post)}
                    aria-current={post.id === currentId || undefined}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-control text-left hover:bg-soft"
                  >
                    <span className="size-14 shrink-0 overflow-hidden rounded-control bg-soft">
                      {url &&
                        (cover.type === "video" ? (
                          <video
                            src={`${url}#t=0.1`}
                            muted
                            playsInline
                            preload="metadata"
                            className="size-full object-cover"
                          />
                        ) : (
                          <img src={url} alt="" className="size-full object-cover" />
                        ))}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body-sm font-medium">
                        {post.title?.trim() || firstLine(post.caption)}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted">
                        <span
                          className="flex items-center gap-1"
                          aria-label={post.platforms.map((p) => REVIEW_PLATFORM_NAME[p]).join(", ")}
                        >
                          {post.platforms.map((p) => {
                            const Logo = PLATFORM_LOGO[p];
                            return <Logo key={p} size={12} />;
                          })}
                        </span>
                        <span>
                          {post.kind === "profile"
                            ? profileLine(post.platforms[0])
                            : post.goes_live_at
                              ? goesLiveLabel(post.goes_live_at)
                              : "No date yet"}
                        </span>
                        {link && <span className="truncate">· {link}</span>}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      {post.status === "in_review" ? (
                        <span
                          data-testid="client-status"
                          className={`rounded-full px-2 py-0.5 text-small ${STATUS_PILL[post.client_status]}`}
                        >
                          {STATUS_LABEL[post.client_status]}
                        </span>
                      ) : (
                        <span className="rounded-full bg-soft px-2 py-0.5 text-small text-muted-strong">
                          Draft
                        </span>
                      )}
                      {(unread.get(post.id) ?? 0) > 0 && (
                        <span
                          data-testid="unread"
                          className="inline-flex items-center gap-1 text-small font-medium text-spark-text"
                        >
                          <MessageCircle size={12} aria-hidden="true" />
                          {unread.get(post.id)} new
                          <span className="sr-only">
                            {unread.get(post.id) === 1 ? " comment" : " comments"}
                          </span>
                        </span>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete “${firstLine(post.caption, 40)}”`}
                    onClick={() => setDeleting(post)}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-spark-text"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Drawer>
      <ConfirmDialog
        open={!!deleting}
        onClose={() => !remove.isPending && setDeleting(null)}
        title="Delete this post?"
        description={`“${firstLine(deleting?.caption ?? "", 60)}”${
          deleting?.created_at ? ` from ${etDay(deleting.created_at)}` : ""
        } and its files are deleted for good.`}
        confirmLabel="Delete post"
        busy={remove.isPending}
        onConfirm={() => {
          if (!deleting) return;
          const post = deleting;
          remove.mutate(post, {
            onSuccess: () => {
              setDeleting(null);
              onDeleted(post);
            },
            onError: (e) => {
              setDeleting(null);
              onError(e.message);
            },
          });
        }}
      />
    </>
  );
}
