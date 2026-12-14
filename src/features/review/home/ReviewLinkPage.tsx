// Review v2, Round A (Figma 24b "One link = one batch. Copy link and settings live here; posts are cards with
// status and notes; add or paste a new one.", 14 Dec 2026). /review/:linkId. Also /review/drafts: the same cards
// for posts that aren't in a link yet.
// Not yet (Round C): the "Round 2 · With the client" pill and Send to client.
// Sizes (agreed 14 Dec): 5 columns from 1360 px (4 posts + Add post, as in 24b), 4 from 1280, 3 from 1024, 2 from
// 640, 1 below; on phones the header's
// Preview and Copy buttons are icon buttons.
import { Copy, Eye } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import { PageHeader } from "../../../app/PageHeader";
import { BackLink } from "../../../components/BackLink";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { EmptyState } from "../../../components/EmptyState";
import { LoadError } from "../../../components/LoadError";
import { SkeletonCard } from "../../../components/Skeleton";
import { useClientPath } from "../../../lib/useClient";
import { reviewUrl } from "../review-api";
import { AddPostTile } from "./AddPostTile";
import {
  byGoLive,
  changesChip,
  datesLine,
  newestClientNote,
  notesChip,
  openedLine,
  statusLabel,
  unlinked,
  unseenNotesOn,
  waitingChip,
} from "./link-summary";
import { LinkPostCard } from "./LinkPostCard";
import { LinkSettingsMenu } from "./LinkSettingsMenu";
import { Chip, LinkStatusPill, ProgressBar } from "./parts";
import { useCopyLink } from "./copy-link";
import { stashFiles, usePasteFiles } from "./paste";
import { useReviewHome } from "./use-review-home";

const GRID =
  "grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-5 lg:grid-cols-3 xl:grid-cols-4 min-[1360px]:grid-cols-5";
const FOOTNOTE =
  "Editing an approved post sends it back to the client to review again. You’ll be asked first.";

export function ReviewLinkPage({ drafts = false }: { drafts?: boolean }) {
  const { linkId = "" } = useParams();
  const data = useReviewHome();
  const path = useClientPath();
  const navigate = useNavigate();
  const copy = useCopyLink();

  const row = drafts ? null : (data.rows.find((r) => r.link.id === linkId) ?? null);
  const link = row?.link ?? null;
  const base = drafts ? "/review/drafts" : `/review/${linkId}`;
  const posts = drafts ? unlinked(data.posts.data ?? []).sort(byGoLive) : (row?.posts ?? []);

  /** A new post in this link (or a draft), with these files already uploading (the editor checks them). */
  const newPost = (files: File[] = []) =>
    navigate(
      path(`${base}/new`),
      files.length ? { state: { files: stashFiles(files) } } : undefined,
    );
  const ready = drafts || !!link;
  usePasteFiles((files) => newPost(files), ready && !data.isPending);

  const back = <BackLink fallback={{ label: "Review", to: path("/review") }} className="mb-2" />;

  if (data.isError)
    return (
      <>
        {back}
        <PageHeader title={drafts ? "Drafts" : "Review link"} crumbs={["Review"]} />
        <LoadError title="Couldn’t load this link" onRetry={data.retry} />
      </>
    );
  if (data.isPending)
    return (
      <>
        {back}
        <div aria-busy="true" aria-label="Loading the link" className={GRID}>
          {[0, 1, 2, 3].map((i) => (
            <SkeletonCard key={i} className="h-80" />
          ))}
        </div>
      </>
    );
  if (!drafts && !link)
    return (
      <>
        {back}
        <PageHeader title="Review link" crumbs={["Review"]} />
        <Card>
          <EmptyState
            label="Review"
            title="This link isn’t here"
            text="It may have been deleted, or it belongs to another client."
            actions={
              <Link
                to={path("/review")}
                className="inline-flex min-h-11 items-center px-3 text-body-sm underline md:min-h-10"
              >
                All review links
              </Link>
            }
          />
        </Card>
      </>
    );

  const p = row?.progress;
  const comments = data.comments;
  const ended = !!row?.ended;

  return (
    <>
      {back}
      <PageHeader
        title={link ? link.name : "Drafts"}
        crumbs={["Review", link ? link.name : "Drafts"]}
        titleTrailing={
          link ? <LinkStatusPill label={statusLabel(link)} ended={ended} /> : undefined
        }
        subline={
          <p className="text-body text-muted">
            {link
              ? `${datesLine(posts)} · ${openedLine(link)}`
              : "Posts that aren’t in a link yet. Open one to add it to a link."}
          </p>
        }
        actions={
          link && data.clientId ? (
            <>
              <LinkSettingsMenu clientId={data.clientId} link={link} />
              <a
                href={ended ? undefined : `${reviewUrl(link.share_token)}?preview=1`}
                target="_blank"
                rel="noreferrer"
                aria-disabled={ended || undefined}
                aria-label="Preview as client"
                className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-control border border-line bg-surface px-3 text-body-sm font-medium md:min-h-10 md:px-4 ${
                  ended ? "pointer-events-none opacity-40" : "hover:bg-soft"
                }`}
              >
                <Eye size={16} aria-hidden="true" className="md:hidden" />
                <span className="hidden md:inline">Preview as client</span>
              </a>
              <Button
                icon={<Copy size={16} aria-hidden="true" />}
                disabled={ended}
                onClick={() => void copy(link)}
                aria-label="Copy link"
              >
                <span className="hidden md:inline">Copy link</span>
              </Button>
            </>
          ) : undefined
        }
      />

      {p && p.total > 0 && row && (
        <div className="mb-5 flex flex-col gap-3 rounded-card border border-line bg-surface p-4 md:mb-6 md:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-body font-medium">{p.label}</p>
            <ProgressBar progress={p} className="mt-2 w-full lg:w-70" />
          </div>
          <div className="flex flex-wrap gap-2">
            {p.approved > 0 && <Chip tone="approved">{`${p.approved} approved`}</Chip>}
            {p.changes > 0 && <Chip tone="changes">{changesChip(p.changes)}</Chip>}
            {p.waiting > 0 && <Chip tone="waiting">{waitingChip(p.waiting)}</Chip>}
            {row.unseen.notes > 0 && <Chip tone="notes">{notesChip(row.unseen.notes)}</Chip>}
          </div>
        </div>
      )}

      <div className={GRID} data-testid="link-posts">
        {posts.map((post) => (
          <LinkPostCard
            key={post.id}
            post={post}
            url={post.media[0] ? data.urls?.get(post.media[0].path) : undefined}
            to={path(`${base}/${post.id}`)}
            unseenNotes={unseenNotesOn(post.id, comments, data.reads)}
            notes={
              comments.filter((c) => c.post_id === post.id && c.author_kind === "client").length
            }
            newestNote={newestClientNote(post.id, comments)}
          />
        ))}
        <AddPostTile
          // A profile setup item: /new?kind=profile (no files).
          onNew={(kind) =>
            kind === "profile" ? navigate(path(`${base}/new?kind=profile`)) : newPost()
          }
          onFiles={newPost}
          className={posts.length ? "" : "min-h-60"}
        />
      </div>

      {link && posts.length > 0 && <p className="mt-6 text-small text-muted">{FOOTNOTE}</p>}
    </>
  );
}
