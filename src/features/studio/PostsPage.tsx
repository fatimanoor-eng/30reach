// Review flow (3 Dec 2026; no Figma frame yet: Figma catch-up, built like the Idea board's tabs and the Chats
// list). /studio/posts: every Studio post of this client, filtered: Waiting for me · In review · Approved ·
// Posted · Drafts, with counts. "Waiting for me" first when it has posts. 4 Dec: each row's ⋯ menu deletes
// (the author; drafts, changes requested, in review, approved) or archives (posted); Archived filter last.
// Select mode: checkboxes, Select all (this filter), then Delete / Archive for all of them, same rules.
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ListChecks } from "lucide-react";
import { Fragment, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { backState } from "../../lib/back-nav";
import { PageHeader } from "../../app/PageHeader";
import { editedAgo } from "../calendar/card-time";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EmptyState } from "../../components/EmptyState";
import { ModalPresence } from "../../components/ModalPresence";
import { MoreMenu, type MoreMenuItem } from "../../components/MoreMenu";
import { useToast } from "../../components/toast-context";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useAuth } from "../../lib/auth/auth-context";
import { useClient, useClientPath } from "../../lib/useClient";
import {
  bulkAction,
  bulkConfirm,
  bulkPlan,
  filters,
  inFilter,
  isFilter,
  type PostsFilter,
  groupVersions,
} from "./posts-logic";
import { archiveVisual, deleteVisual, useClientPosts, useClientReviews } from "./review-api";
import type { VisualRow } from "./studio-api";
import { statusLine } from "./review-logic";
import { StatusPillView } from "./StudioReview";
import { useNames } from "./use-review";
import { VisualThumb } from "./VisualThumb";
import { PlatformVersionsDialog } from "./PlatformVersionsDialog";
import { targetFor, targetOf } from "./versions-logic";
import { hasSlides } from "./visual-spec";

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
  archived: { title: "Nothing archived", text: "Archived posted posts show here." },
};

export function PostsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  // 4 Dec: Delete (the author; not posted) and Archive (posted). One confirm at a time.
  const [confirm, setConfirm] = useState<{ row: VisualRow; kind: "delete" | "archive" } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  // Select mode (4 Dec): several posts at once, the same rules as one.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  // S6: versions for other platforms: "3 versions" opens them under the original; ⋯ Make versions.
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [versionsFor, setVersionsFor] = useState<VisualRow | null>(null);
  const client = useClient();
  const clientId = client.data?.id;
  const path = useClientPath();
  const location = useLocation();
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
  const makeVersionsItem = (r: VisualRow): MoreMenuItem => ({
    label: "Make versions…",
    onSelect: () => setVersionsFor(rows.find((x) => x.id === r.parent_id) ?? r),
  });
  const actionsFor = (r: VisualRow): MoreMenuItem[] => [makeVersionsItem(r), ...moreFor(r)];
  const moreFor = (r: VisualRow): MoreMenuItem[] =>
    r.status === "posted"
      ? [
          r.archived_at
            ? { label: "Unarchive", onSelect: () => void archive(r, false) }
            : { label: "Archive", onSelect: () => setConfirm({ row: r, kind: "archive" }) },
        ]
      : r.created_by === me
        ? [
            {
              label: "Delete",
              danger: true,
              onSelect: () => setConfirm({ row: r, kind: "delete" }),
            },
          ]
        : [];
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["visuals"] });
    void queryClient.invalidateQueries({ queryKey: ["visual_reviews"] });
  };
  async function archive(r: VisualRow, archived: boolean) {
    setBusy(true);
    try {
      await archiveVisual(r.id, archived);
      refresh();
      setConfirm(null);
      toast.show({ title: archived ? "Archived" : "Back in Posted", pose: "success" });
    } catch {
      toast.show({ title: "Couldn’t change it. Try again.", pose: "error" });
    } finally {
      setBusy(false);
    }
  }
  async function remove(r: VisualRow) {
    setBusy(true);
    try {
      const told = await deleteVisual(r.id);
      refresh();
      setConfirm(null);
      toast.show({
        title: "Post deleted",
        ...(told
          ? { detail: `Review cancelled · ${told === 1 ? "1 person" : `${told} people`} told` }
          : {}),
        pose: "success",
      });
    } catch {
      toast.show({ title: "Couldn’t delete the post. Try again.", pose: "error" });
    } finally {
      setBusy(false);
    }
  }
  const reviewing = (r: VisualRow) => r.status === "in_review" || r.status === "approved";
  const list = reviews.data ?? [];
  const { list: pills, first } = filters(rows, list, me);
  const asked = params.get("filter");
  const tab: PostsFilter = isFilter(asked) ? asked : first;
  const shown = rows.filter((r) => inFilter(tab, r, list, me));
  const selectable = shown.filter((r) => bulkAction(r, me));
  const chosen = rows.filter((r) => picked.has(r.id) && bulkAction(r, me));
  const plan = bulkPlan(chosen, me);
  const summary = bulkConfirm(plan);
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  async function runBulk() {
    setBusy(true);
    let deleted = 0;
    let archived = 0;
    let told = 0;
    let failed = 0;
    for (const r of plan.del) {
      try {
        told += await deleteVisual(r.id);
        deleted++;
      } catch {
        failed++;
      }
    }
    for (const r of plan.arch) {
      try {
        await archiveVisual(r.id, true);
        archived++;
      } catch {
        failed++;
      }
    }
    refresh();
    setBusy(false);
    setBulkOpen(false);
    stopSelecting();
    const done = [
      deleted ? `Deleted ${deleted}` : "",
      archived ? `${deleted ? "archived" : "Archived"} ${archived}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const detail = [
      told ? `Review cancelled · ${told === 1 ? "1 person" : `${told} people`} told` : "",
      failed ? `${failed} couldn’t be changed. Try again.` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    toast.show({
      title: done || "Nothing was changed",
      ...(detail ? { detail } : {}),
      pose: failed && !deleted && !archived ? "error" : "success",
    });
  }

  /** One post's row: thumbnail, title, status; a version says its platform; an original opens its versions. */
  function rowItem(
    r: VisualRow,
    o: { nested?: boolean; versions?: number; open?: boolean; onToggle?: () => void } = {},
  ) {
    const mine = list.filter((x) => x.visual_id === r.id);
    const line = statusLine(r.status, {
      reviews: mine,
      names,
      approvedBy: r.approved_by,
      approvedAt: r.approved_at,
      changesBy: r.changes_by,
    });
    const t = r.parent_id ? targetOf(r) : null;
    const versionOf = r.parent_id
      ? `${t ? targetFor(t, hasSlides(r.format)).label : "Platform"} version`
      : null;
    return (
      <li
        key={r.id}
        className={`flex items-center gap-1 border-t border-line first:border-t-0 ${o.nested ? "pl-6 md:pl-10" : ""}`}
      >
        {selecting && (
          <span className="inline-flex size-11 shrink-0 items-center justify-center">
            {bulkAction(r, me) ? (
              <Checkbox
                checked={picked.has(r.id)}
                onChange={() => toggle(r.id)}
                aria-label={`Select ${r.title || "Untitled post"}`}
                size="lg"
              />
            ) : null}
          </span>
        )}
        <Link
          to={path(`/studio/${r.id}`)}
          state={backState(location)}
          className="flex min-h-18 min-w-0 flex-1 items-center gap-3 py-3 hover:bg-soft md:gap-4"
        >
          <VisualThumb
            spec={r.spec}
            className={`${o.nested ? "w-10" : "w-12"} shrink-0 overflow-hidden rounded-md`}
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1 md:flex-row md:items-center md:gap-4">
            <span className="min-w-0 md:flex-1">
              <span className="block truncate text-body">{r.title || "Untitled post"}</span>
              {versionOf && <span className="block ui-label text-muted">{versionOf}</span>}
            </span>
            <span className="flex flex-wrap items-center gap-2">
              <StatusPillView status={r.status} line={line} />
              <span className="mono-label text-muted">{editedAgo(r.updated_at)}</span>
            </span>
          </span>
        </Link>
        {!!o.versions && (
          <button
            type="button"
            aria-expanded={o.open}
            onClick={o.onToggle}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-control px-2 text-small text-muted hover:bg-soft hover:text-ink"
          >
            {o.versions} {o.versions === 1 ? "version" : "versions"}
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={`transition-transform ${o.open ? "rotate-180" : ""}`}
            />
          </button>
        )}
        {!selecting && (
          <MoreMenu label={`Actions for ${r.title || "Untitled post"}`} items={actionsFor(r)} />
        )}
      </li>
    );
  }

  return (
    <>
      <PageHeader
        title="Posts"
        crumbs={["Studio", "Posts"]}
        description={short ? `Everything made for ${short} in Studio, and where it is.` : undefined}
        actions={
          rows.some((r) => bulkAction(r, me)) && !selecting ? (
            <Button
              variant="secondary"
              icon={<ListChecks size={16} aria-hidden="true" />}
              onClick={() => setSelecting(true)}
            >
              Select
            </Button>
          ) : undefined
        }
      />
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
                className={`inline-flex h-7 items-center rounded-full px-2.5 text-small font-medium whitespace-nowrap md:h-5.5 md:font-normal ${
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
          {groupVersions(shown).map(({ row, versions }) => {
            const open = openGroups.has(row.id);
            return (
              <Fragment key={row.id}>
                {rowItem(row, {
                  versions: versions.length,
                  open,
                  onToggle: () =>
                    setOpenGroups((s) => {
                      const next = new Set(s);
                      if (open) next.delete(row.id);
                      else next.add(row.id);
                      return next;
                    }),
                })}
                {open && versions.map((v) => rowItem(v, { nested: true }))}
              </Fragment>
            );
          })}
        </ul>
      ) : (
        <EmptyState label="Posts" title={EMPTY[tab].title} text={EMPTY[tab].text} />
      )}
      {selecting && (
        <div className="sticky bottom-24 z-30 mt-4 md:bottom-4">
          <div
            role="toolbar"
            aria-label="Selected posts"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-line bg-surface px-4 py-3 shadow-lg"
          >
            <p className="text-body-sm font-medium" aria-live="polite">
              {chosen.length === 0
                ? "Select posts"
                : chosen.length === 1
                  ? "1 selected"
                  : `${chosen.length} selected`}
            </p>
            {selectable.some((r) => !picked.has(r.id)) && (
              <button
                type="button"
                onClick={() => setPicked((s) => new Set([...s, ...selectable.map((r) => r.id)]))}
                className="min-h-11 text-small font-medium text-blue hover:underline md:min-h-0"
              >
                Select all ({selectable.length})
              </button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <Button variant="secondary" onClick={stopSelecting}>
                Cancel
              </Button>
              <Button
                variant={plan.del.length ? "danger" : "primary"}
                disabled={chosen.length === 0}
                onClick={() => setBulkOpen(true)}
              >
                {summary.action}
              </Button>
            </div>
          </div>
        </div>
      )}
      <ModalPresence open={!!versionsFor}>
        {versionsFor && (
          <PlatformVersionsDialog
            open={!!versionsFor}
            onClose={() => setVersionsFor(null)}
            original={versionsFor}
            made={rows.filter((x) => x.parent_id === versionsFor.id)}
            onMade={() => setOpenGroups((s) => new Set([...s, versionsFor.id]))}
          />
        )}
      </ModalPresence>
      <ModalPresence open={bulkOpen}>
        <ConfirmDialog
          open={bulkOpen}
          onClose={() => !busy && setBulkOpen(false)}
          title={summary.title}
          description={summary.description}
          confirmLabel={busy ? "Working…" : summary.action}
          busy={busy}
          onConfirm={() => void runBulk()}
        />
      </ModalPresence>
      <ModalPresence open={!!confirm}>
        <ConfirmDialog
          open={!!confirm}
          onClose={() => !busy && setConfirm(null)}
          title={
            confirm?.kind === "archive"
              ? `Archive “${confirm.row.title || "Untitled post"}”?`
              : `Delete “${confirm?.row.title || "Untitled post"}”?`
          }
          description={
            confirm?.kind === "archive"
              ? "It leaves the lists, and stays under Archived. The record of what went out is kept."
              : confirm && reviewing(confirm.row)
                ? "This cancels the review: the people asked are told it was deleted. This can’t be undone."
                : "This can’t be undone."
          }
          confirmLabel={confirm?.kind === "archive" ? "Archive" : "Delete post"}
          busy={busy}
          onConfirm={() =>
            confirm &&
            (confirm.kind === "archive"
              ? void archive(confirm.row, true)
              : void remove(confirm.row))
          }
        />
      </ModalPresence>
    </>
  );
}
