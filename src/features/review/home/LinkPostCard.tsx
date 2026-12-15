// A post on a link's page (Figma 24b, 14 Dec 2026): cover, status pill, note count, title, date, platforms, and on
// "Changes asked" the client's newest note. The whole card opens the post.
// Round C (24d): before the link is sent the pill says "Ready" (no unresolved internal note) or how many internal
// notes are still open; in a client round a post added since the last send is "Not sent yet".
// Overnight 1.2 (15 Dec): a ⋯ menu beside the title with Delete (above the card's link, so it doesn't open the post).
import { MessageSquare } from "lucide-react";
import { Link } from "react-router";
import { MoreMenu } from "../../../components/MoreMenu";
import { deleteLabel } from "../delete-rules";
import { PLATFORM_LOGO } from "../PlatformChips";
import { profileLine } from "../profile-rules";
import type { ReviewPost } from "../review-api";
import { REVIEW_PLATFORM_NAME } from "../review-rules";
import { type ClientStatus, weekdayDay } from "../review-share";
import { cardTitle, type SummaryComment } from "./link-summary";
import { Cover } from "./parts";

type CardStatus = ClientStatus | "draft" | "ready" | "open_notes" | "not_sent";
/** Before the link is sent (internal round), and posts added since the last send. */
export type RoundState = { state: "ready" | "not_sent" } | { state: "open_notes"; open: number };
const LABEL: Record<Exclude<CardStatus, "open_notes">, string> = {
  approved: "Approved",
  changes: "Changes asked",
  waiting: "To review",
  draft: "Draft",
  ready: "Ready",
  not_sent: "Not sent yet",
};
const DOT: Record<CardStatus, string> = {
  approved: "bg-fresh",
  changes: "bg-spark-text",
  waiting: "bg-muted-strong",
  draft: "bg-line-strong",
  ready: "bg-fresh",
  open_notes: "bg-spark",
  not_sent: "bg-line-strong",
};

export function LinkPostCard({
  post,
  url,
  to,
  unseenNotes,
  notes,
  newestNote,
  round = null,
  onDelete,
}: {
  post: ReviewPost;
  url: string | undefined;
  to: string;
  /** Client notes I haven't seen. */
  unseenNotes: number;
  /** All client notes. */
  notes: number;
  newestNote: SummaryComment | null;
  /** Round C: the post's state while the link is internal, or "not sent yet" in a client round. */
  round?: RoundState | null;
  /** Overnight 1.2: the ⋯ menu's Delete (no menu without it). */
  onDelete?: () => void;
}) {
  const status: CardStatus =
    post.status !== "in_review" ? "draft" : round ? round.state : post.client_status;
  const label =
    round?.state === "open_notes"
      ? `${round.open} open ${round.open === 1 ? "note" : "notes"}`
      : LABEL[status as Exclude<CardStatus, "open_notes">];
  const changes = status === "changes";
  const count = unseenNotes || notes;
  return (
    <article
      className={`relative flex flex-col overflow-hidden rounded-card border bg-surface ${
        changes ? "border-spark-text" : "border-line"
      }`}
    >
      <div className="relative">
        <Cover
          media={post.media[0]}
          url={url}
          text={post.caption}
          page
          className="aspect-[4/5] w-full"
        />
        <span
          data-testid="card-status"
          className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-surface px-2 py-0.5 text-small"
        >
          <span aria-hidden="true" className={`size-1.5 rounded-full ${DOT[status]}`} />
          {label}
        </span>
        {count > 0 && (
          <span
            className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-small ${
              unseenNotes ? "bg-spark-text text-white" : "bg-surface text-ink"
            }`}
          >
            <MessageSquare size={12} aria-hidden="true" />
            {count}
            <span className="sr-only">
              {unseenNotes
                ? ` new ${count === 1 ? "note" : "notes"}`
                : ` ${count === 1 ? "note" : "notes"}`}
            </span>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3.5">
        <div className="flex items-start justify-between gap-1">
          <h3 className="min-w-0 text-body-sm font-medium">
            {/* The whole card is the link (::after); 44 px tall on phones for the tap-target check. */}
            <Link
              to={to}
              className="line-clamp-2 min-h-11 after:absolute after:inset-0 after:content-[''] md:min-h-0"
            >
              {cardTitle(post)}
            </Link>
          </h3>
          {onDelete && (
            // Above the card's link layer; pulled into the padding so it doesn't push the title.
            <div className="relative z-10 -mt-2 -mr-2 md:-mt-1.5 md:-mr-1.5">
              <MoreMenu
                label={`More for “${cardTitle(post)}”`}
                items={[{ label: deleteLabel(post), danger: true, onSelect: onDelete }]}
              />
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 text-small text-muted">
          <span>
            {post.kind === "profile"
              ? profileLine(post.platforms[0])
              : post.goes_live_at
                ? weekdayDay(post.goes_live_at)
                : "No date yet"}
          </span>
          <span
            className="flex items-center gap-1.5 text-ink"
            role="img"
            aria-label={post.platforms.map((p) => REVIEW_PLATFORM_NAME[p]).join(", ")}
          >
            {post.platforms.map((p) => {
              const Logo = PLATFORM_LOGO[p];
              return <Logo key={p} size={13} />;
            })}
          </span>
        </div>
        {changes && newestNote && (
          <p className="mt-1.5 line-clamp-3 rounded-control bg-spark-tint px-2.5 py-2 text-small text-spark-text">
            {newestNote.author_name}: “{newestNote.body}”
          </p>
        )}
      </div>
    </article>
  );
}
