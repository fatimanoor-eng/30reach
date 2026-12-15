// Review page, Part 2 (11 Dec): the open post's Feedback, under the preview. What the client decided (or
// "Changed after approval"), the post's media with the client's pins, the thread (resolve / reopen each
// comment), and a reply from the team.
// Round B2 (14 Dec): the client decides per platform, so it lists each platform's decision; the pins are the ones
// left on the platform the preview shows (on its own media when it has some), and each comment says its platform.
// Round C (15 Dec 2026, Figma 24c notes rail, 23f box drawing): "Notes", grouped by round.
//   - The current round first ("CLIENT · ROUND 2", the platform, "N open"); earlier rounds collapsed with a summary
//     ("INTERNAL · ROUND 1 · Ryan and you · 3 resolved · hidden from client"). A draft's notes are internal.
//   - Each note: its pin's number, author, time, "Box · slide 1", Reply (one level), Resolve, and in a client round
//     the eye "Hide from Doug". Hidden notes and every internal note never reach the client (review-public).
//   - The team leaves notes on the media: click = pin, drag = box, and "New note on this area" beside it. In a
//     client round the client sees it unless "Hide from Doug" is ticked.
//   - The box at the bottom: "Reply to Doug…" in a client round, a note for the team otherwise.
// Round D (15 Dec 2026): the pins and boxes moved onto the phone preview (ReviewPreview). The notes' state lives in
// useTeamNotes (on the Review page), shared by the phone and this rail: picking a note here shows its slide there.
// Polish round (16 Dec 2026): each note is one line until opened (the one picked on the phone opens by itself);
// resolved notes and earlier rounds start folded; "Expand all / Collapse all" in the header. Notes and replies can
// @mention the team (they get an in-app notification).
// 17 Dec 2026: the rail lives in the editor's Notes drawer (NotesDrawer), with a close button in its header. A note
// picked on the phone unfolds its round and the resolved list when needed, and scrolls into view, highlighted.
import { Check, ChevronDown, Eye, EyeOff, RotateCcw, SendHorizontal } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { CloseButton } from "../../components/CloseButton";
import { Bone, Skeleton } from "../../components/Skeleton";
import { MentionField } from "../comments/MentionField";
import { useToast } from "../../components/toast-context";
import type { TeamNotes } from "./use-team-notes";
import {
  type ReviewComment,
  type ReviewPost,
  useHideComment,
  useResolveComment,
} from "./review-api";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";
import { authorLabel, shortAgo, STATUS_LABEL, STATUS_PILL } from "./review-share";
import { hideLabel, placeLine, platformLabel, type RailGroup } from "./round-rules";
import { VERSION_STATUS_DOT, VERSION_STATUS_LABEL } from "./version-rules";

type Group = RailGroup<ReviewComment>;

export function TeamFeedback({
  clientId,
  post,
  notes,
  roundsLoading = false,
  withClient,
  reviewer,
  onClose,
}: {
  clientId: string;
  post: ReviewPost;
  /** The notes' state, shared with the phone (useTeamNotes). */
  notes: TeamNotes;
  /** The rounds are still loading: the notes wait, so none shows as a draft's for a moment. */
  roundsLoading?: boolean;
  /** The current round is the client's. */
  withClient: boolean;
  /** "Doug" (the link's reviewer), for "Reply to Doug…" and "Hide from Doug". */
  reviewer: string | null;
  /** In the Notes drawer: its close button. */
  onClose?: () => void;
}) {
  const toast = useToast();
  const resolve = useResolveComment(clientId);
  const hide = useHideComment(clientId);
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  /** Polish round: the notes opened (one line otherwise), and the groups showing their resolved notes. */
  const [openNotes, setOpenNotes] = useState<ReadonlySet<string>>(new Set());
  const [resolvedShown, setResolvedShown] = useState<ReadonlySet<string>>(new Set());
  const fail = (e: Error) => toast.show({ title: e.message, pose: "error" });
  const { groups, active, save } = notes;
  const platform = notes.platform;
  const open = groups.reduce((n, g) => n + g.open, 0);
  const isExpanded = (g: Group) =>
    g.current || !g.round || groups.length === 1 || opened.has(g.round.id);
  const groupKey = (g: Group) => g.round?.id ?? "draft";
  const allNotes = groups.flatMap((g) => g.notes.map((n) => n.note.id));
  const anyOpen =
    openNotes.size > 0 ||
    resolvedShown.size > 0 ||
    groups.some((g) => g.round && !g.current && groups.length > 1 && opened.has(g.round.id));
  const toggleAll = () => {
    if (anyOpen) {
      setOpenNotes(new Set());
      setResolvedShown(new Set());
      setOpened(new Set());
    } else {
      setOpenNotes(new Set(allNotes));
      setResolvedShown(new Set(groups.map(groupKey)));
      setOpened(new Set(groups.flatMap((g) => (g.round ? [g.round.id] : []))));
    }
  };
  const toggleNote = (id: string) =>
    setOpenNotes((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // The note picked on the phone opens, so its words and buttons show; its round and the resolved list too.
  const [lastActive, setLastActive] = useState<string | null>(null);
  if (active !== lastActive) {
    setLastActive(active);
    if (active && !openNotes.has(active)) setOpenNotes((s) => new Set(s).add(active));
    const g = active ? groups.find((x) => x.notes.some((n) => n.note.id === active)) : null;
    const entry = g?.notes.find((n) => n.note.id === active);
    if (g?.round && !isExpanded(g)) setOpened((s) => new Set(s).add(g.round!.id));
    if (g && entry?.note.resolved_at && !resolvedShown.has(groupKey(g)))
      setResolvedShown((s) => new Set(s).add(groupKey(g)));
  }

  return (
    <section
      aria-labelledby="team-feedback"
      className={`flex flex-col gap-4 bg-surface ${
        onClose
          ? "min-h-full px-4 pt-3 md:px-5 md:pt-4"
          : "rounded-card border border-line p-4 md:p-5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="team-feedback" className="text-card">
          Notes
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {allNotes.length > 0 && !roundsLoading && (
            <button
              type="button"
              onClick={toggleAll}
              className="-my-1 inline-flex min-h-11 items-center px-1.5 text-small font-medium text-muted-strong hover:text-ink md:min-h-8"
            >
              {anyOpen ? "Collapse all" : "Expand all"}
            </button>
          )}
          {open > 0 && (
            <span
              data-testid="open-notes"
              className="rounded-full bg-spark-tint px-2 py-0.5 text-small text-spark-text"
            >
              {open} open
            </span>
          )}
          {post.status === "in_review" && post.sent_at && (
            <span
              data-testid="client-status"
              className={`rounded-full px-2.5 py-0.5 text-small ${STATUS_PILL[post.client_status]}`}
            >
              {STATUS_LABEL[post.client_status]}
            </span>
          )}
          {onClose && <CloseButton onClick={onClose} className="-mr-2" />}
        </div>
      </div>
      {post.sent_at && <Decisions post={post} />}

      {roundsLoading ? (
        <Skeleton label="Loading notes" className="flex flex-col gap-2.5">
          <Bone className="h-4 w-32" />
          <Bone className="h-16" />
        </Skeleton>
      ) : (
        groups.length === 0 && <p className="text-small text-muted">No notes yet.</p>
      )}
      {!roundsLoading &&
        groups.map((g) =>
          isExpanded(g) ? (
            <RoundGroup
              key={g.round?.id ?? "draft"}
              group={g}
              platform={platform}
              collapsible={!g.current && !!g.round && groups.length > 1}
              onCollapse={() =>
                setOpened((s) => {
                  const next = new Set(s);
                  if (g.round) next.delete(g.round.id);
                  return next;
                })
              }
              reviewer={reviewer}
              active={active}
              busy={notes.busy}
              openNotes={openNotes}
              onToggleNote={toggleNote}
              showResolved={resolvedShown.has(groupKey(g))}
              onShowResolved={(show) =>
                setResolvedShown((s) => {
                  const next = new Set(s);
                  if (show) next.add(groupKey(g));
                  else next.delete(groupKey(g));
                  return next;
                })
              }
              onPick={notes.pick}
              onResolve={(c, resolved) => resolve.mutate({ id: c.id, resolved }, { onError: fail })}
              onHide={(c, hidden) => hide.mutate({ id: c.id, hidden }, { onError: fail })}
              onReply={(c, body, picked, done) =>
                save(
                  body,
                  { parent_id: c.id, platform: c.platform, view: c.view, mentions: picked },
                  done,
                )
              }
            />
          ) : (
            <button
              key={g.round?.id}
              type="button"
              aria-expanded={false}
              onClick={() => setOpened((s) => new Set(s).add(g.round?.id ?? ""))}
              className="flex min-h-11 items-start justify-between gap-2 rounded-control border border-line px-3 py-2.5 text-left hover:bg-soft"
            >
              <span className="min-w-0">
                <span className="block font-mono text-small text-muted-strong uppercase">
                  {g.heading}
                </span>
                <span className="block text-small text-muted-strong">{g.summary}</span>
              </span>
              <ChevronDown size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
            </button>
          ),
        )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(text, { mentions }, () => setText(""));
        }}
        className={`relative mt-auto flex items-end gap-1 rounded-control border border-line bg-surface pl-3.5 focus-within:border-ink ${
          onClose ? "sticky bottom-4 mb-4 shadow-sm md:bottom-5 md:mb-5" : ""
        }`}
      >
        <label htmlFor="team-reply" className="sr-only">
          {withClient ? `Reply to ${reviewer ?? "the client"}` : "Add a note for the team"}
        </label>
        <MentionField
          id="team-reply"
          rows={1}
          value={text}
          onChange={(t, m) => {
            setText(t);
            setMentions(m);
          }}
          onEnter={() => save(text, { mentions }, () => setText(""))}
          placeholder={
            withClient
              ? `Reply to ${reviewer ?? "the client"}… (@ to mention the team)`
              : "Add a note for the team… (@ to mention)"
          }
          className="[field-sizing:content] max-h-40 min-h-11 flex-1 resize-none bg-transparent py-3 text-body-sm outline-none placeholder:text-muted"
        />
        <button
          type="submit"
          disabled={!text.trim() || notes.busy}
          aria-label="Send note"
          className="inline-flex size-11 shrink-0 items-center justify-center text-muted hover:text-ink disabled:opacity-40"
        >
          <SendHorizontal size={16} aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}

/** What the client decided, per platform (Round B2). */
function Decisions({ post }: { post: ReviewPost }) {
  if (post.versions.length > 1)
    return (
      <ul aria-label="Decisions" className="flex flex-col gap-1.5">
        {post.versions.map((v) => (
          <li
            key={v.platform}
            data-testid="version-decision"
            className="flex flex-wrap items-center gap-x-2 text-small"
          >
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${VERSION_STATUS_DOT[v.status]}`}
            />
            <span className="font-medium">{REVIEW_PLATFORM_NAME[v.platform]}</span>
            <span className="text-muted-strong">
              {v.changed_after_approval && v.status === "to_review"
                ? "Changed after approval, to review again"
                : v.status !== "to_review" && v.decided_by_name
                  ? `${VERSION_STATUS_LABEL[v.status]} by ${v.decided_by_name}${v.decided_at ? ` · ${shortAgo(v.decided_at)}` : ""}`
                  : VERSION_STATUS_LABEL[v.status]}
            </span>
          </li>
        ))}
      </ul>
    );
  if (post.changed_after_approval && post.client_status === "waiting")
    return (
      <p className="rounded-control bg-tint-you px-3 py-2 text-small text-ink">
        Changed after approval. The client sees it as to review again.
      </p>
    );
  if (post.client_status !== "waiting" && post.decided_by_name)
    return (
      <p className="text-small text-muted-strong">
        {post.client_status === "approved" ? "Approved" : "Changes asked"} by {post.decided_by_name}
        {post.decided_at ? ` · ${shortAgo(post.decided_at)}` : ""}
      </p>
    );
  return null;
}

/** "3 New note on this area" (23f): the note for the pin or box just placed (under the phone, Round D). */
export function NewNote({
  n,
  box,
  reviewer,
  busy,
  onCancel,
  onAdd,
}: {
  n: number;
  box: boolean;
  /** Set in a client round: the note goes to them unless hidden. */
  reviewer: string | null;
  busy: boolean;
  onCancel: () => void;
  onAdd: (body: string, hidden: boolean, mentions: string[]) => void;
}) {
  const [body, setBody] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [hidden, setHidden] = useState(false);
  const id = useId();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onAdd(body, hidden, mentions);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-2.5 rounded-card border border-line bg-surface p-3 shadow-lg"
    >
      <p id={`${id}-title`} className="flex items-center gap-2 text-small font-medium">
        <span
          aria-hidden="true"
          className="inline-flex size-5 items-center justify-center rounded-full bg-flash text-small"
        >
          {n}
        </span>
        {box ? "New note on this area" : "New note here"}
      </p>
      <label htmlFor={`${id}-body`} className="sr-only">
        New note
      </label>
      <div className="relative flex">
        <MentionField
          id={`${id}-body`}
          // The card opens on a click or drag: the note is next.
          autoFocus
          rows={2}
          value={body}
          onChange={(t, m) => {
            setBody(t);
            setMentions(m);
          }}
          onEnter={() => onAdd(body, hidden, mentions)}
          placeholder="@ to mention the team"
          className="[field-sizing:content] max-h-40 min-h-11 w-full resize-none rounded-control border border-line bg-surface px-3 py-2.5 text-body-sm outline-none placeholder:text-muted focus:border-ink"
        />
      </div>
      {reviewer !== null && (
        <label className="flex min-h-11 items-center gap-2 text-small text-muted-strong md:min-h-8">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => setHidden(e.target.checked)}
            className="size-4 accent-ink"
          />
          {hideLabel(false, reviewer)}
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!body.trim() || busy}>
          Add note
        </Button>
      </div>
    </form>
  );
}

function RoundGroup({
  group,
  platform,
  collapsible,
  onCollapse,
  reviewer,
  active,
  busy,
  openNotes: opened,
  onToggleNote,
  showResolved,
  onShowResolved,
  onPick,
  onResolve,
  onHide,
  onReply,
}: {
  group: Group;
  platform: ReviewPlatform | null;
  collapsible: boolean;
  onCollapse: () => void;
  reviewer: string | null;
  active: string | null;
  busy: boolean;
  /** The notes showing in full (one line otherwise). */
  openNotes: ReadonlySet<string>;
  onToggleNote: (id: string) => void;
  /** Resolved notes start folded. */
  showResolved: boolean;
  onShowResolved: (show: boolean) => void;
  onPick: (c: ReviewComment) => void;
  onResolve: (c: ReviewComment, resolved: boolean) => void;
  onHide: (c: ReviewComment, hidden: boolean) => void;
  onReply: (c: ReviewComment, body: string, mentions: string[], done: () => void) => void;
}) {
  // "20 min" stays right while the page is open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const toClient = group.round?.kind === "client";
  const openNotes = group.notes.filter((n) => !n.note.resolved_at);
  const resolved = group.notes.filter((n) => n.note.resolved_at);
  const item = (n: Group["notes"][number]) => (
    <NoteItem
      key={n.note.id}
      entry={n}
      toClient={toClient}
      reviewer={reviewer}
      active={active === n.note.id}
      open={opened.has(n.note.id)}
      onToggle={() => onToggleNote(n.note.id)}
      busy={busy}
      now={now}
      onPick={onPick}
      onResolve={onResolve}
      onHide={onHide}
      onReply={onReply}
    />
  );
  const heading = (
    <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
      <span className="font-mono text-small text-muted-strong uppercase">{group.heading}</span>
      <span className="text-small text-muted">{platformLabel(platform)}</span>
    </span>
  );
  return (
    <div className="flex flex-col gap-2.5" data-testid="note-group">
      {collapsible ? (
        <button
          type="button"
          aria-expanded
          onClick={onCollapse}
          className="flex min-h-11 items-center gap-2 text-left md:min-h-8"
        >
          {heading}
          <ChevronDown size={14} aria-hidden="true" className="rotate-180 text-muted" />
        </button>
      ) : (
        <p className="flex items-center">{heading}</p>
      )}
      {!toClient && group.notes.length > 0 && (
        <p className="text-small text-muted">Only the team sees these notes.</p>
      )}
      {openNotes.length > 0 && (
        <ul aria-label={`${group.heading} notes`} className="flex flex-col gap-2">
          {openNotes.map(item)}
        </ul>
      )}
      {openNotes.length === 0 && !resolved.length && (
        <p className="text-small text-muted">No notes in this round yet.</p>
      )}
      {resolved.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showResolved}
            onClick={() => onShowResolved(!showResolved)}
            className="inline-flex min-h-11 items-center gap-1.5 text-small font-medium text-muted hover:text-ink md:min-h-8"
          >
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={`transition-transform motion-reduce:transition-none ${showResolved ? "rotate-180" : ""}`}
            />
            Resolved ({resolved.length})
          </button>
          {showResolved && (
            <ul aria-label="Resolved notes" className="mt-2 flex flex-col gap-2 opacity-70">
              {resolved.map(item)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function NoteItem({
  entry: { note: c, number, replies },
  toClient,
  reviewer,
  active,
  open,
  onToggle,
  busy,
  now,
  onPick,
  onResolve,
  onHide,
  onReply,
}: {
  entry: Group["notes"][number];
  toClient: boolean;
  reviewer: string | null;
  active: boolean;
  /** Showing in full: its words, replies and buttons. Otherwise one line. */
  open: boolean;
  onToggle: () => void;
  busy: boolean;
  now: number;
  onPick: (c: ReviewComment) => void;
  onResolve: (c: ReviewComment, resolved: boolean) => void;
  onHide: (c: ReviewComment, hidden: boolean) => void;
  onReply: (c: ReviewComment, body: string, mentions: string[], done: () => void) => void;
}) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const id = useId();
  const hidden = c.hidden_from_client;
  // Picked on the phone: into view in the drawer (once it has its full height).
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!active) return;
    const f = requestAnimationFrame(() =>
      row.current?.scrollIntoView({
        block: "center",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      }),
    );
    return () => cancelAnimationFrame(f);
  }, [active]);
  const sendReply = () =>
    onReply(c, text, mentions, () => {
      setText("");
      setReplying(false);
    });
  const action =
    "-my-1 inline-flex min-h-11 items-center gap-1 px-1.5 text-small font-medium text-ink hover:underline md:min-h-8";
  return (
    <li
      ref={row}
      data-testid="comment"
      data-active={active || undefined}
      className={`scroll-my-24 rounded-control bg-soft/60 p-3 ${active ? "ring-2 ring-ink" : ""}`}
    >
      <p className="flex flex-wrap items-center gap-x-2 text-small">
        {number != null && (
          <button
            type="button"
            onClick={() => onPick(c)}
            aria-label={`Show ${c.box_w != null ? "box" : "pin"} ${number}`}
            className="-my-3 -ml-3 inline-flex min-h-11 min-w-11 items-center justify-center md:-my-1 md:-ml-1 md:min-h-6 md:min-w-6"
          >
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-flash text-small text-ink">
              {number}
            </span>
          </button>
        )}
        <span className="font-medium">{authorLabel(c)}</span>
        <span className="text-muted">{shortAgo(c.created_at, now)}</span>
        {hidden && (
          <span className="inline-flex items-center gap-1 text-muted">
            <EyeOff size={12} aria-hidden="true" />
            {hideLabel(true, reviewer)}
          </span>
        )}
        <button
          type="button"
          data-testid="note-toggle"
          aria-expanded={open}
          aria-controls={`${id}-full`}
          aria-label={open ? "Fold this note" : "Open this note"}
          onClick={onToggle}
          className="-my-3 -mr-3 ml-auto inline-flex size-11 items-center justify-center text-muted hover:text-ink md:-my-1 md:-mr-1.5 md:size-8"
        >
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </button>
      </p>
      {!open ? (
        <button
          type="button"
          data-testid="note-line"
          onClick={onToggle}
          className="mt-0.5 flex min-h-11 w-full items-center gap-2 text-left text-body-sm md:min-h-8"
        >
          <span className="min-w-0 flex-1 truncate">{c.body}</span>
          {replies.length > 0 && (
            <span className="shrink-0 text-small text-muted">
              {replies.length === 1 ? "1 reply" : `${replies.length} replies`}
            </span>
          )}
        </button>
      ) : (
        <div id={`${id}-full`}>
          <p className="mt-1 text-body-sm break-words whitespace-pre-line">{c.body}</p>
          {replies.length > 0 && (
            <ul
              aria-label="Replies"
              className="mt-2 flex flex-col gap-2 border-l-2 border-line pl-3"
            >
              {replies.map((r) => (
                <li key={r.id} data-testid="reply">
                  <p className="flex flex-wrap items-center gap-x-2 text-small">
                    <span className="font-medium">{authorLabel(r)}</span>
                    <span className="text-muted">{shortAgo(r.created_at, now)}</span>
                  </p>
                  <p className="text-body-sm break-words whitespace-pre-line">{r.body}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2">
            <span className="text-small text-muted-strong">{placeLine(c)}</span>
            <span className="-mr-1.5 flex items-center">
              <button type="button" className={action} onClick={() => setReplying((v) => !v)}>
                Reply
              </button>
              <button type="button" className={action} onClick={() => onResolve(c, !c.resolved_at)}>
                {c.resolved_at ? (
                  <RotateCcw size={13} aria-hidden="true" />
                ) : (
                  <Check size={13} aria-hidden="true" />
                )}
                {c.resolved_at ? "Reopen" : "Resolve"}
              </button>
              {toClient && (
                <button
                  type="button"
                  aria-pressed={hidden}
                  aria-label={hideLabel(false, reviewer)}
                  title={hideLabel(hidden, reviewer)}
                  onClick={() => onHide(c, !hidden)}
                  className="-my-1 inline-flex size-11 items-center justify-center text-muted hover:text-ink md:size-8"
                >
                  {hidden ? (
                    <EyeOff size={15} aria-hidden="true" />
                  ) : (
                    <Eye size={15} aria-hidden="true" />
                  )}
                </button>
              )}
            </span>
          </div>
          {replying && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendReply();
              }}
              className="mt-2 flex flex-col gap-2"
            >
              <label htmlFor={`${id}-reply`} className="sr-only">
                {`Reply to ${c.author_name}`}
              </label>
              <div className="relative flex">
                <MentionField
                  id={`${id}-reply`}
                  autoFocus
                  rows={2}
                  value={text}
                  onChange={(t, m) => {
                    setText(t);
                    setMentions(m);
                  }}
                  onEnter={sendReply}
                  placeholder={`Reply to ${c.author_name.split(" ")[0]}… (@ to mention)`}
                  className="[field-sizing:content] max-h-40 min-h-11 w-full resize-none rounded-control border border-line bg-surface px-3 py-2.5 text-body-sm outline-none placeholder:text-muted focus:border-ink"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setReplying(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!text.trim() || busy}>
                  Reply
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </li>
  );
}
