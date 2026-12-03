// Review flow (3 Dec 2026; no Figma frame yet: Figma catch-up, built like the Idea board's tabs and the Chats
// list). /studio/posts: every Studio post of this client, filtered: Waiting for me · In review · Approved ·
// Posted · Drafts, with counts. "Waiting for me" first when it has posts.
import { Link, useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { editedAgo } from "../calendar/card-time";
import { EmptyState } from "../../components/EmptyState";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useAuth } from "../../lib/auth/auth-context";
import { useClient, useClientPath } from "../../lib/useClient";
import { filters, inFilter, isFilter, type PostsFilter } from "./posts-logic";
import { useClientPosts, useClientReviews } from "./review-api";
import { statusLine } from "./review-logic";
import { StatusPillView } from "./StudioReview";
import { useNames } from "./use-review";
import { VisualThumb } from "./VisualThumb";

const EMPTY: Record<PostsFilter, { title: string; text: string }> = {
  waiting: {
    title: "Nothing waiting for you",
    text: "Posts sent to you, and yours that come back with changes, show here.",
  },
  in_review: {
    title: "No posts in review",
    text: "Send one for review from the post or the chat.",
  },
  approved: { title: "No approved posts yet", text: "Approved posts show here, ready to post." },
  posted: { title: "Nothing posted yet", text: "Posts marked as posted show here." },
  drafts: {
    title: "No drafts",
    text: "Start a post in Studio: describe it and Blip makes options.",
  },
};

export function PostsPage() {
  const client = useClient();
  const clientId = client.data?.id;
  const path = useClientPath();
  const { user } = useAuth();
  const me = user?.id ?? "";
  const posts = useClientPosts(clientId);
  const reviews = useClientReviews(clientId);
  const names = useNames();
  const [params, setParams] = useSearchParams();
  const short = client.data?.short_name?.trim() || client.data?.name || "";

  const header = (
    <PageHeader
      title="Posts"
      crumbs={["Studio", "Posts"]}
      description={short ? `Everything made for ${short} in Studio, and where it is.` : undefined}
    />
  );
  if (posts.isError)
    return (
      <>
        {header}
        <LoadError title="Couldn’t load the posts" onRetry={() => void posts.refetch()} />
      </>
    );
  if (posts.isPending || reviews.isPending)
    return (
      <>
        {header}
        <div aria-busy="true" aria-label="Loading the posts" className="flex flex-col gap-2">
          <SkeletonCard className="h-20" />
          <SkeletonCard className="h-20" />
          <SkeletonCard className="h-20" />
        </div>
      </>
    );

  const rows = posts.data;
  const list = reviews.data ?? [];
  const { list: pills, first } = filters(rows, list, me);
  const asked = params.get("filter");
  const tab: PostsFilter = isFilter(asked) ? asked : first;
  const shown = rows.filter((r) => inFilter(tab, r, list, me));

  return (
    <>
      {header}
      <div
        role="group"
        aria-label="Show"
        className="-mx-4 mb-4 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0"
      >
        {pills.map((f) => {
          const on = f.id === tab;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setParams(
                  (p) => {
                    p.set("filter", f.id);
                    return p;
                  },
                  { replace: true },
                )
              }
              className="group inline-flex min-h-11 shrink-0 items-center md:min-h-7"
            >
              <span
                className={`inline-flex h-7 items-center rounded-full px-2.5 text-small font-medium whitespace-nowrap md:h-5.5 md:font-mono md:text-label md:font-normal ${
                  on
                    ? "bg-ink text-white"
                    : "border border-line bg-surface text-ink group-hover:bg-soft md:border-0"
                }`}
              >
                {f.label} · {f.count}
              </span>
            </button>
          );
        })}
      </div>
      {shown.length ? (
        <ul
          aria-label={pills.find((f) => f.id === tab)?.label}
          className="rounded-card border border-line bg-surface px-4"
        >
          {shown.map((r) => {
            const mine = list.filter((x) => x.visual_id === r.id);
            const line = statusLine(r.status, {
              reviews: mine,
              names,
              approvedBy: r.approved_by,
              approvedAt: r.approved_at,
              changesBy: r.changes_by,
            });
            return (
              <li key={r.id} className="border-t border-line first:border-t-0">
                <Link
                  to={path(`/studio/${r.id}`)}
                  className="flex min-h-18 items-center gap-3 py-3 hover:bg-soft md:gap-4"
                >
                  <VisualThumb spec={r.spec} className="w-12 shrink-0 overflow-hidden rounded-md" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1 md:flex-row md:items-center md:gap-4">
                    <span className="min-w-0 truncate text-body md:flex-1">
                      {r.title || "Untitled post"}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusPillView status={r.status} line={line} />
                      <span className="mono-label text-muted">{editedAgo(r.updated_at)}</span>
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState label="Posts" title={EMPTY[tab].title} text={EMPTY[tab].text} />
      )}
    </>
  );
}
