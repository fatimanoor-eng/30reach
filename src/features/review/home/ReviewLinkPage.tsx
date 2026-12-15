// Review v2, Round A (Figma 24b "One link = one batch. Copy link and settings live here; posts are cards with
// status and notes; add or paste a new one.", 14 Dec 2026). /review/:linkId. Also /review/drafts: the same cards
// for posts that aren't in a link yet.
// Round C (15 Dec 2026, 24b / 24d): the round pill beside "Open until". In Round 1 (internal) the header's main button
// is "Send to client" (the 24d dialog) and the cards say "Ready" or how many internal notes are open; "Not sent to
// Doug yet" stands where the client's progress goes. With the client: "Copy link", "Send again" in the settings, and
// posts added since the last send are "Not sent yet", with "Send update" to send them on the same link.
// Sizes (agreed 14 Dec): 5 columns from 1360 px (85rem: in rem, so it sorts after xl's 75rem) (4 posts + Add post, as in 24b), 4 from 1280, 3 from 1024, 2 from
// 640, 1 below; on phones the header's
// Preview and Copy buttons are icon buttons.
import { Copy, Eye, Send } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { PageHeader } from "../../../app/PageHeader";
import { BackLink } from "../../../components/BackLink";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { BlipIdle } from "../../../components/blip/BlipPoses";
import { EmptyState } from "../../../components/EmptyState";
import { LoadError } from "../../../components/LoadError";
import { SkeletonCard } from "../../../components/Skeleton";
import { useToast } from "../../../components/toast-context";
import { useClientPath } from "../../../lib/useClient";
import { type ReviewPost, reviewUrl, useSendUpdate } from "../review-api";
import { RoundPill } from "../RoundPill";
import { currentRound, internalState, notSentYet } from "../round-rules";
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
import { DeletePostDialog } from "../DeletePostDialog";
import { LinkPostCard, type RoundState } from "./LinkPostCard";
import { LinkSettingsMenu } from "./LinkSettingsMenu";
import { LinkNameEdit } from "./LinkNameEdit";
import { DeleteLinkDialog } from "./DeleteLinkDialog";
import { Chip, LinkStatusPill, ProgressBar } from "./parts";
import { useCopyLink } from "./copy-link";
import { stashFiles, usePasteFiles } from "./paste";
import { SendDialog } from "./SendDialog";
import { useReviewHome } from "./use-review-home";

const GRID =
  "grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-5 lg:grid-cols-3 xl:grid-cols-4 min-[85rem]:grid-cols-5";
const FOOTNOTE =
  "Editing an approved post sends it back to the client to review again. You’ll be asked first.";

export function ReviewLinkPage({ drafts = false }: { drafts?: boolean }) {
  const { linkId = "" } = useParams();
  const data = useReviewHome();
  const path = useClientPath();
  const navigate = useNavigate();
  const copy = useCopyLink();
  const toast = useToast();
  const sendUpdate = useSendUpdate(data.clientId);
  const [sending, setSending] = useState<"first" | "again" | null>(null);
  const [deleting, setDeleting] = useState<ReviewPost | null>(null);
  /** Polish round: Link settings › Delete link. */
  const [deletingLink, setDeletingLink] = useState(false);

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
  const rounds = link ? data.rounds.filter((r) => r.link_id === link.id) : [];
  const round = currentRound(link, rounds);
  // Before the first send (and for a link from before rounds), the team is on its own.
  const internal = !!link && round?.kind !== "client";
  const ids = new Set(posts.map((x) => x.id));
  const linkNotes = comments.filter((c) => ids.has(c.post_id));
  const unsent = posts.filter((x) => notSentYet(x, round));
  const inReview = posts.some((x) => x.status === "in_review");
  const reviewer = link?.reviewer_name ?? null;
  const roundState = (post: (typeof posts)[number]): RoundState | null => {
    if (!link || post.status !== "in_review") return null;
    if (internal) {
      const s = internalState(post, linkNotes, rounds);
      if (s === "open_notes")
        return {
          state: "open_notes",
          open: linkNotes.filter(
            (n) =>
              n.post_id === post.id &&
              !n.parent_id &&
              !n.resolved_at &&
              rounds.find((r) => r.id === n.round_id)?.kind !== "client",
          ).length,
        };
      return s === "ready" ? { state: "ready" } : null;
    }
    return notSentYet(post, round) ? { state: "not_sent" } : null;
  };

  return (
    <>
      {back}
      <PageHeader
        title={link ? link.name : "Drafts"}
        titleContent={
          link && data.clientId ? <LinkNameEdit clientId={data.clientId} link={link} /> : undefined
        }
        crumbs={["Review", link ? link.name : "Drafts"]}
        titleTrailing={
          link ? (
            <span className="flex flex-wrap items-center gap-2">
              <LinkStatusPill label={statusLabel(link)} ended={ended} />
              {round && <RoundPill round={round} reviewer={link.reviewer_name} />}
            </span>
          ) : undefined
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
              <LinkSettingsMenu
                clientId={data.clientId}
                link={link}
                sendAgain={
                  round?.kind === "client"
                    ? { next: round.number + 1, onClick: () => setSending("again") }
                    : null
                }
                onDelete={() => setDeletingLink(true)}
              />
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
              {internal ? (
                <Button
                  icon={<Send size={16} aria-hidden="true" />}
                  // Overnight 1.4: nothing in review, nothing to send (the strip below says what to do).
                  disabled={ended || !inReview}
                  aria-describedby={inReview ? undefined : "not-sent-hint"}
                  onClick={() => setSending("first")}
                  aria-label="Send to client"
                >
                  <span className="hidden md:inline">Send to client</span>
                </Button>
              ) : (
                <Button
                  icon={<Copy size={16} aria-hidden="true" />}
                  disabled={ended}
                  onClick={() => void copy(link)}
                  aria-label="Copy link"
                >
                  <span className="hidden md:inline">Copy link</span>
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {link && internal && (
        <div
          data-testid="not-sent"
          className="mb-5 rounded-card border border-line bg-surface p-4 md:mb-6 md:px-5"
        >
          {inReview ? (
            <p className="text-body font-medium">{`Not sent to ${reviewer ?? "the client"} yet`}</p>
          ) : (
            <div className="flex items-center gap-3">
              <BlipIdle still className="h-auto w-9 shrink-0" />
              <div className="min-w-0">
                <p className="text-body font-medium">Nothing to send yet</p>
                <p id="not-sent-hint" className="text-body-sm text-muted">
                  {posts.length
                    ? "Add a post to the review link (drafts stay with the team), then preview it as the client and send."
                    : `Add this week’s posts. When they’re ready, preview them as ${reviewer ?? "the client"} and send the link.`}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {link && !internal && unsent.length > 0 && (
        <div
          data-testid="send-update"
          className="mb-5 flex flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between md:mb-6 md:px-5"
        >
          <p className="text-body">
            <span className="font-medium">
              {unsent.length === 1 ? "1 post isn’t" : `${unsent.length} posts aren’t`} sent to{" "}
              {reviewer ?? "the client"} yet.
            </span>{" "}
            <span className="text-muted">They see it on the same link once you send it.</span>
          </p>
          <Button
            variant="secondary"
            icon={<Send size={16} aria-hidden="true" />}
            disabled={ended || sendUpdate.isPending}
            onClick={() =>
              sendUpdate.mutate(link.id, {
                onSuccess: (n) =>
                  toast.show({
                    title: `Sent ${n === 1 ? "1 post" : `${n} posts`} to ${reviewer ?? "the client"}`,
                    pose: "success",
                  }),
                onError: (e) => toast.show({ title: e.message, pose: "error" }),
              })
            }
          >
            {sendUpdate.isPending ? "Sending…" : "Send update"}
          </Button>
        </div>
      )}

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
            round={roundState(post)}
            onDelete={() => setDeleting(post)}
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

      <DeletePostDialog
        post={deleting}
        clientId={data.clientId}
        onClose={() => setDeleting(null)}
        onDeleted={(post) => {
          setDeleting(null);
          toast.show({
            title: post.kind === "profile" ? "Profile setup deleted" : "Post deleted",
            pose: "success",
          });
        }}
      />

      <DeleteLinkDialog
        link={deletingLink ? link : null}
        postIds={
          link
            ? (data.posts.data ?? []).filter((x) => x.review_link_id === link.id).map((x) => x.id)
            : []
        }
        sent={round?.kind === "client"}
        clientId={data.clientId}
        onClose={() => setDeletingLink(false)}
        onDeleted={(gone) => {
          setDeletingLink(false);
          toast.show({ title: `Deleted “${gone.name}”`, pose: "success" });
          navigate(path("/review"), { replace: true });
        }}
      />

      {link && data.clientId && sending && (
        <SendDialog
          open
          onClose={() => setSending(null)}
          clientId={data.clientId}
          link={link}
          posts={posts}
          notes={linkNotes}
          rounds={rounds}
          again={sending === "again"}
        />
      )}
    </>
  );
}
