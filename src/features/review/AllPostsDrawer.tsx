// "All posts" (22d header button): every review post of this client, newest first. A row opens the post in the
// composer; the bin deletes it (and its files) after our ConfirmDialog.
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/EmptyState";
import { PLATFORM_LOGO } from "./PlatformChips";
import { type ReviewLink, type ReviewPost, useDeletePost } from "./review-api";
import { etDay, firstLine, goesLiveLabel, REVIEW_PLATFORM_NAME } from "./review-rules";

export function AllPostsDrawer({
  open,
  onClose,
  clientId,
  posts,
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
                        {firstLine(post.caption)}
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
                          {post.goes_live_at ? goesLiveLabel(post.goes_live_at) : "No date yet"}
                        </span>
                        {link && <span className="truncate">· {link}</span>}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-small ${
                        post.status === "in_review"
                          ? "bg-status-approved text-fresh"
                          : "bg-soft text-muted-strong"
                      }`}
                    >
                      {post.status === "in_review" ? "In review" : "Draft"}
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
