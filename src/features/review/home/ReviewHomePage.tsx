// Review v2, Round A (Figma 24a "Team side. Review opens on the links: who needs you, progress per link, Copy link
// right on the row.", 14 Dec 2026). /review: the needs-you banner, tabs All / Needs you / Ended, search, the
// links table and the drafts row.
// Sizes (only 1440 is designed; agreed 14 Dec): from 1280 px the full table with column headings; 768–1279 "Last
// from client" moves under the link's name and the status pill under the progress; below 768 each link is a card.
// Round C (15 Dec 2026): a link not sent yet says so, and its button is "Send to client" (24d) instead of Copy link.
// Polish round (16 Dec 2026): each row's ⋯ menu deletes the link with its posts (our confirm says how many).
import { ChevronRight, Copy, MessageSquare, Plus, Search, Send } from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { PageHeader } from "../../../app/PageHeader";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { EmptyState } from "../../../components/EmptyState";
import { MoreMenu } from "../../../components/MoreMenu";
import { useToast } from "../../../components/toast-context";
import { LoadError } from "../../../components/LoadError";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { SkeletonRows } from "../../../components/Skeleton";
import { useClientPath } from "../../../lib/useClient";
import { NewLinkDialog } from "../NewLinkDialog";
import type { ReviewLink, ReviewPost } from "../review-api";
import {
  agoLabel,
  bannerFor,
  changesChip,
  datesLine,
  draftsLine,
  inTab,
  lastFromClientLabel,
  type LinkRow,
  matches,
  needsYou,
  notesChip,
  sortRows,
  statusLabel,
  type Tab,
  tabCounts,
  unlinked,
} from "./link-summary";
import { Chip, Cover, LinkStatusPill, ProgressBar } from "./parts";
import { useCopyLink } from "./copy-link";
import { SendDialog } from "./SendDialog";
import { DeleteLinkDialog } from "./DeleteLinkDialog";
import { currentRound } from "../round-rules";
import { useReviewHome } from "./use-review-home";

const DESCRIPTION =
  "Send posts to the client in batches. They approve or comment, no login needed.";
const TABS: Tab[] = ["all", "needs", "ended"];
const TAB_NAME: Record<Tab, string> = { all: "All", needs: "Needs you", ended: "Ended" };

type Row = LinkRow<ReviewLink, ReviewPost>;

export function ReviewHomePage() {
  const data = useReviewHome();
  const path = useClientPath();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (TABS as string[]).includes(params.get("tab") ?? "")
    ? (params.get("tab") as Tab)
    : "all";
  const [query, setQuery] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  /** Round C: the link whose "Send to client" was pressed. */
  const [sendFor, setSendFor] = useState<Row | null>(null);
  /** Polish round: the link whose Delete was picked. */
  const [deleteFor, setDeleteFor] = useState<ReviewLink | null>(null);
  const toast = useToast();
  const postIdsOf = (link: ReviewLink | null) =>
    link
      ? (data.posts.data ?? []).filter((p) => p.review_link_id === link.id).map((p) => p.id)
      : [];
  const searchId = useId();
  /** Round C: a link before its first send (Round 1, internal). */
  const internal = (row: Row) => currentRound(row.link, data.rounds)?.kind !== "client";

  const counts = tabCounts(data.rows);
  const banner = bannerFor(data.rows);
  const shown = useMemo(
    () => sortRows(data.rows.filter((r) => inTab(r, tab) && matches(r, query))),
    [data.rows, tab, query],
  );
  const drafts = unlinked(data.posts.data ?? []);

  const header = (
    <PageHeader
      title="Review"
      description={DESCRIPTION}
      actions={
        <Button
          icon={<Plus size={16} aria-hidden="true" />}
          onClick={() => setNewOpen(true)}
          disabled={!data.clientId}
        >
          New link
        </Button>
      }
    />
  );

  if (data.isError)
    return (
      <>
        {header}
        <LoadError title="Couldn’t load Review" onRetry={data.retry} />
      </>
    );

  return (
    <>
      {header}
      {data.isPending ? (
        <div
          aria-busy="true"
          aria-label="Loading review links"
          className="rounded-card border border-line bg-surface p-4"
        >
          <SkeletonRows count={4} lead="thumb" />
        </div>
      ) : data.rows.length === 0 ? (
        <Card>
          <EmptyState
            label="Review"
            title="No review links yet"
            text="A link is one batch of posts for the client, like a week. Make one, then add posts to it."
            actions={
              <>
                <Button
                  icon={<Plus size={16} aria-hidden="true" />}
                  onClick={() => setNewOpen(true)}
                >
                  New link
                </Button>
                {drafts.length > 0 && (
                  <Link
                    to={path("/review/drafts")}
                    className="inline-flex min-h-11 items-center px-3 text-body-sm underline md:min-h-10"
                  >
                    {draftsLine(drafts.length)}
                  </Link>
                )}
              </>
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-4 md:gap-5">
          {banner && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4 md:gap-4 md:px-5"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-spark-tint text-spark-text">
                <MessageSquare size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-body-sm font-medium">{banner.text}</p>
                <p className="text-small text-muted">{agoLabel(banner.at)}</p>
              </div>
              <Button
                variant="secondary"
                onClick={() => navigate(path(`/review/${banner.row.link.id}`))}
              >
                Open {banner.row.link.name}
              </Button>
            </div>
          )}

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <SegmentedControl
              label="Show links"
              value={tab}
              onChange={(t) => setParams(t === "all" ? {} : { tab: t }, { replace: true })}
              options={TABS.map((t) => ({
                value: t,
                label: (
                  <>
                    {TAB_NAME[t]}{" "}
                    <span className="ml-1 font-mono text-small text-muted">{counts[t]}</span>
                  </>
                ),
              }))}
            />
            <div className="relative md:w-72">
              <label htmlFor={searchId} className="sr-only">
                Search links or posts
              </label>
              <Search
                size={16}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
              />
              <input
                id={searchId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search links or posts"
                className="min-h-11 w-full rounded-control border border-line bg-surface pr-3 pl-9 text-body-sm outline-none placeholder:text-muted focus:border-ink md:min-h-10"
              />
            </div>
          </div>

          {shown.length === 0 ? (
            <Card className="px-4 py-10 text-center text-body-sm text-muted">
              {query.trim()
                ? `No links or posts match “${query.trim()}”.`
                : tab === "needs"
                  ? "Nothing needs you. New client notes and change requests show up here."
                  : tab === "ended"
                    ? "No ended links."
                    : "No open links. Make a new one, or look in Ended."}
            </Card>
          ) : (
            <div className="overflow-hidden rounded-card border border-line bg-surface">
              <div
                aria-hidden="true"
                className="hidden border-b border-line px-5 py-3 ui-label text-muted xl:grid xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto] xl:gap-4"
              >
                <span>Link</span>
                <span>Client progress</span>
                <span>Last from client</span>
                <span>Link status</span>
                <span className="sr-only">Actions</span>
              </div>
              <ul aria-label="Review links" className="divide-y divide-line">
                {shown.map((row) => (
                  <LinkRowItem
                    key={row.link.id}
                    row={row}
                    urls={data.urls}
                    to={path(`/review/${row.link.id}`)}
                    internal={internal(row)}
                    onSend={() => setSendFor(row)}
                    onDelete={() => setDeleteFor(row.link)}
                  />
                ))}
              </ul>
            </div>
          )}

          {drafts.length > 0 && (
            <Link
              to={path("/review/drafts")}
              className="flex min-h-14 items-center gap-2 rounded-card border border-dashed border-line-dash px-4 py-3 hover:bg-surface md:px-5"
            >
              <span className="text-body-sm font-medium">{draftsLine(drafts.length)}</span>
              <span className="hidden text-small text-muted sm:inline">
                Open them to add to a link
              </span>
              <ChevronRight size={16} aria-hidden="true" className="ml-auto text-muted" />
            </Link>
          )}
        </div>
      )}

      {data.clientId && sendFor && (
        <SendDialog
          open
          onClose={() => setSendFor(null)}
          clientId={data.clientId}
          link={sendFor.link}
          posts={sendFor.posts}
          notes={data.comments.filter((c) => sendFor.posts.some((x) => x.id === c.post_id))}
          rounds={data.rounds.filter((r) => r.link_id === sendFor.link.id)}
          again={false}
        />
      )}

      <DeleteLinkDialog
        link={deleteFor}
        postIds={postIdsOf(deleteFor)}
        sent={currentRound(deleteFor, data.rounds)?.kind === "client"}
        clientId={data.clientId}
        onClose={() => setDeleteFor(null)}
        onDeleted={(link) => {
          setDeleteFor(null);
          toast.show({ title: `Deleted “${link.name}”`, pose: "success" });
        }}
      />

      {data.clientId && (
        <NewLinkDialog
          open={newOpen}
          clientId={data.clientId}
          onClose={() => setNewOpen(false)}
          onCreated={(link) => {
            setNewOpen(false);
            navigate(path(`/review/${link.id}`));
          }}
        />
      )}
    </>
  );
}

function LinkRowItem({
  row,
  urls,
  to,
  internal,
  onSend,
  onDelete,
}: {
  row: Row;
  urls: Map<string, string> | undefined;
  to: string;
  /** Round C: not sent yet, so the row's button is "Send to client". */
  internal: boolean;
  onSend: () => void;
  /** Polish round: the ⋯ menu's Delete. */
  onDelete: () => void;
}) {
  const copy = useCopyLink();
  const { link, posts, progress: p, unseen } = row;
  const needs = needsYou(unseen);
  const last = lastFromClientLabel(row.last);
  const lastMuted = row.last.kind !== "acted";
  const covers = posts.filter((x) => x.media[0]).slice(0, 4);

  const thumbs = (
    <span aria-hidden="true" className="flex shrink-0 pl-2">
      {covers.length ? (
        covers.map((x) => (
          <Cover
            key={x.id}
            media={x.media[0]}
            url={urls?.get(x.media[0].path)}
            className="-ml-2 h-10 w-7 rounded-[4px] ring-2 ring-surface"
          />
        ))
      ) : (
        <span className="-ml-2 block h-10 w-7 rounded-[4px] bg-soft" />
      )}
    </span>
  );
  const chips = (
    <>
      {p.changes > 0 && <Chip tone="changes">{changesChip(p.changes)}</Chip>}
      {unseen.notes > 0 && <Chip tone="notes">{notesChip(unseen.notes)}</Chip>}
    </>
  );
  const progressCell = (
    <div className="min-w-0">
      <ProgressBar progress={p} className="w-full max-w-50" />
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`text-small ${p.total && p.approved === p.total ? "text-fresh" : ""}`}>
          {p.label || (internal && posts.length ? "Not sent yet" : "Nothing in review yet")}
        </span>
        {chips}
      </div>
      {/* Tablet: the status pill sits here, so the name and dates get the room. */}
      <span className="mt-2 hidden md:block xl:hidden">
        <LinkStatusPill label={statusLabel(link)} ended={row.ended} />
      </span>
    </div>
  );
  const copyButton = internal ? (
    <Button
      variant="secondary"
      className="relative z-10 shrink-0"
      icon={<Send size={14} aria-hidden="true" />}
      disabled={row.ended || !posts.length}
      onClick={onSend}
      aria-label={`Send ${link.name} to client`}
    >
      Send to client
    </Button>
  ) : (
    <Button
      variant="secondary"
      className="relative z-10 shrink-0"
      icon={<Copy size={14} aria-hidden="true" />}
      disabled={row.ended}
      onClick={() => void copy(link)}
      aria-label={`Copy link for ${link.name}`}
    >
      Copy link
    </Button>
  );

  // Above the row's link layer (its ::after covers the row), so it doesn't open the link.
  const more = (
    <div className="relative z-10">
      <MoreMenu
        label={`More for “${link.name}”`}
        items={[{ label: "Delete link", danger: true, onSelect: onDelete }]}
      />
    </div>
  );

  return (
    <li className={`relative ${needs ? "bg-spark-tint/40" : ""} hover:bg-soft/50`}>
      {/* Phone: a card. */}
      <div className="flex flex-col gap-3 p-4 md:hidden">
        <div className="flex items-center gap-3">
          {thumbs}
          <NameCell row={row} to={to} needs={needs} />
          <span className="-my-2 ml-auto flex shrink-0 items-center gap-1">
            {more}
            <ChevronRight size={16} aria-hidden="true" className="text-muted" />
          </span>
        </div>
        {progressCell}
        <div className="flex flex-wrap items-center gap-2 text-small">
          <span className={lastMuted ? "text-muted" : ""}>{last}</span>
          <span className="ml-auto">
            <LinkStatusPill label={statusLabel(link)} ended={row.ended} />
          </span>
        </div>
        {!row.ended && <div className="flex">{copyButton}</div>}
      </div>

      {/* Tablet and up: a table row. */}
      <div className="hidden items-center gap-4 px-5 py-4 md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto]">
        <div className="flex min-w-0 items-center gap-3">
          {thumbs}
          <NameCell
            row={row}
            to={to}
            needs={needs}
            last={<span className={`xl:hidden ${lastMuted ? "text-muted" : ""}`}>{last}</span>}
          />
        </div>
        {progressCell}
        <span className={`hidden text-body-sm xl:block ${lastMuted ? "text-muted" : ""}`}>
          {last}
        </span>
        <span className="hidden xl:block">
          <LinkStatusPill label={statusLabel(link)} ended={row.ended} />
        </span>
        <div className="flex items-center justify-end gap-2">
          {!row.ended && copyButton}
          {more}
          <ChevronRight size={16} aria-hidden="true" className="text-muted" />
        </div>
      </div>
    </li>
  );
}

/** The link's name (the row's link: its ::after covers the row), the red dot, the dates line. */
function NameCell({
  row,
  to,
  needs,
  last,
}: {
  row: Row;
  to: string;
  needs: boolean;
  last?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <Link
        to={to}
        className="flex min-h-11 items-center gap-2 text-body font-medium after:absolute after:inset-0 after:content-[''] md:min-h-0"
      >
        <span className="truncate">{row.link.name}</span>
        {needs && (
          <span className="size-2 shrink-0 rounded-full bg-spark">
            <span className="sr-only">, needs you</span>
          </span>
        )}
      </Link>
      <p className="mt-0.5 truncate text-small text-muted">{datesLine(row.posts)}</p>
      {last && <p className="mt-0.5 truncate text-small">{last}</p>}
    </div>
  );
}
