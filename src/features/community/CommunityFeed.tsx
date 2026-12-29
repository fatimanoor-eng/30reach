import { Plus } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../app/PageHeader";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { CloseButton } from "../../components/CloseButton";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/EmptyState";
import { LoadError } from "../../components/LoadError";
import { NativeSelect } from "../../components/NativeSelect";
import { ModalPresence } from "../../components/ModalPresence";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { useAuth } from "../../lib/auth/auth-context";
import { firstNameFrom } from "../../lib/client-rules";
import { MQ_DESKTOP_UP, MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { useThumbnails } from "../overview/useOverviewData";
import { useTeam } from "../settings/settings-api";
import { memberInitials } from "../settings/settings-rules";
import {
  type WatchTermRow,
  useCommunityPosts,
  useLastCommunityRun,
  useSetCommunityStatus,
} from "./community-api";
import {
  type CommunityPost,
  type CommunityStatus,
  EMPTY_TAB,
  type FeedSort,
  filterByPlatform,
  filterByTerm,
  lastRunLine,
  panelTitle,
  type PlatformChoice,
  platformOptions,
  sortPosts,
  statusCounts,
  type TermFilter,
  termCounts,
  weekTally,
} from "./community-feed";
import { readPlatformFilter, savePlatformFilter } from "./community-prefs";
import { COMMUNITY_PLATFORM_NAME, termLabel } from "./community-rules";
import { FindingPosts, FindPostsButton } from "./FindPosts";
import { PostCard } from "./PostCard";
import { BlipDraft, PostActions, PostQuote, type TallyRow, ThisWeekSummary } from "./PostPanel";
import { LoggedList } from "./report/LoggedList";
import { LogWorkDialog } from "./report/LogWorkDialog";
import { AddTimeDialog } from "./report/TimeFields";
import { ReplyExtras } from "./report/ReplyExtras";
import { useCommunityLogs } from "./report/report-api";
import {
  loggedLine,
  loggedWeekLabel,
  loggedWeeks,
  weekKey,
  weekLogList,
} from "./report/report-rules";
import { useFinalWeeks } from "./report/time-lock";
import { useCommentDraft } from "./useCommentDraft";
import type { useFindPosts } from "./useFindPosts";
import { COMMUNITY_ICON } from "./WatchlistSetup";

const STATUS_LABEL: Record<CommunityStatus, string> = {
  new: "New",
  commented: "Commented",
  skipped: "Skipped",
};

/** The feed's tabs: the posts by status, then "Logged" (29 Dec, Figma 25j / M25c): work logged outside the app. */
type FeedTab = CommunityStatus | "logged";

const DONE_TOAST: Record<CommunityStatus, string> = {
  new: "Moved back to New",
  commented: "Marked as commented",
  skipped: "Skipped",
};

/**
 * The Community feed (Slice 19d, Figma 21a / M21): term chips with counts (phones scroll them sideways),
 * New / Commented / Skipped, Newest / Top, post cards. "Last found …" sits next to Find posts and "This week"
 * is one compact row at the top (10 Dec).
 * Desktop: the feed uses the full width; opening a post opens a panel on the right (close with X or Esc; 10 Dec).
 * Tablet: the post in a side drawer. Phones: a bottom sheet (M21 annotation).
 */
export function CommunityFeed({
  name,
  terms,
  find,
  onWatchlist,
  dialog,
}: {
  name: string;
  terms: WatchTermRow[];
  find: ReturnType<typeof useFindPosts>;
  onWatchlist: () => void;
  dialog: ReactNode;
}) {
  const posts = useCommunityPosts();
  const lastRun = useLastCommunityRun();
  const setStatus = useSetCommunityStatus();
  const team = useTeam();
  const me = useAuth().user?.id ?? null;
  const toast = useToast();
  const desktop = useMediaQuery(MQ_DESKTOP_UP);
  const tablet = useMediaQuery(MQ_TABLET_UP);

  const [filter, setFilter] = useState<TermFilter>("all");
  // Remembered per person (9 Dec); a platform this client doesn't watch falls back to All.
  const [platformPick, setPlatformPick] = useState<PlatformChoice>(() => readPlatformFilter(me));
  const [tab, setTab] = useState<FeedTab>("new");
  // The posts' tab (Logged shows logs, so the post filters keep reading the last one: New).
  const postTab: CommunityStatus = tab === "logged" ? "new" : tab;
  const [sort, setSort] = useState<FeedSort>("newest");
  const [openId, setOpenId] = useState<string | null>(null);
  // The post a closing drawer / sheet still shows while it slides out.
  const [shownId, setShownId] = useState<string | null>(null);
  if (openId && openId !== shownId) setShownId(openId);

  const all = useMemo(() => posts.data ?? [], [posts.data]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a fresh clock whenever the posts change
  const now = useMemo(() => new Date(), [posts.data]);
  const platforms = useMemo(() => platformOptions(all, terms, postTab), [all, terms, postTab]);
  const platform: PlatformChoice = platforms.some((o) => o.value === platformPick)
    ? platformPick
    : "all";
  const pickPlatform = (v: PlatformChoice) => {
    setPlatformPick(v);
    savePlatformFilter(me, v);
    // A term chip of another platform would leave nothing to show.
    if (v !== "all" && filter !== "all" && terms.find((t) => t.id === filter)?.platform !== v)
      setFilter("all");
  };
  const shownTerms = useMemo(
    () => (platform === "all" ? terms : terms.filter((t) => t.platform === platform)),
    [terms, platform],
  );
  const counts = useMemo(() => termCounts(all, terms), [all, terms]);
  const inFilter = useMemo(
    () => filterByTerm(filterByPlatform(all, platform), terms, filter),
    [all, terms, filter, platform],
  );
  const tabs = statusCounts(inFilter);
  const list = useMemo(
    () =>
      sortPosts(
        inFilter.filter((p) => p.status === postTab),
        sort,
      ),
    [inFilter, postTab, sort],
  );
  const thumbPaths = useMemo(
    () => list.map((p) => p.thumb_path).filter((p): p is string => !!p),
    [list],
  );
  const thumbs = useThumbnails(thumbPaths);

  const people = useMemo(() => new Map((team.data ?? []).map((m) => [m.id, m])), [team.data]);
  const firstName = (id: string | null) => {
    const m = id ? people.get(id) : undefined;
    return m ? firstNameFrom(m.full_name, m.email) || null : null;
  };
  const tally = useMemo(() => weekTally(all, now), [all, now]);
  const logs = useCommunityLogs();
  const [logOpen, setLogOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const weekLogged = useMemo(() => loggedLine(logs.data ?? [], weekKey(now)), [logs.data, now]);
  // Logged (25j): this week, or an earlier one that still has logs (kept 90 days).
  const logWeeks = useMemo(() => loggedWeeks(logs.data ?? [], now), [logs.data, now]);
  const [logWeekPick, setLogWeekPick] = useState<string | null>(null);
  const logWeek = logWeeks.find((w) => w.week === logWeekPick)?.week ?? logWeeks[0].week;
  const weekLogItems = useMemo(() => weekLogList(logs.data ?? [], logWeek), [logs.data, logWeek]);
  const finalWeeks = useFinalWeeks();
  const tallyRows: TallyRow[] = tally.people.map((p) => {
    const m = p.id ? people.get(p.id) : undefined;
    return {
      key: p.id ?? "gone",
      name: m ? firstNameFrom(m.full_name, m.email) : "Former member",
      initials: m ? memberInitials(m) : "?",
      comments: p.comments,
      skipped: p.skipped,
    };
  });

  const open = all.find((p) => p.id === openId) ?? null;
  const shown = all.find((p) => p.id === shownId) ?? null;
  // Blip's draft for the open post (19e); on phones / tablets the closing sheet keeps showing it.
  const draft = useCommentDraft(desktop ? open : shown, !!open);

  function changeStatus(post: CommunityPost, status: CommunityStatus, comment?: string) {
    const before = post.status;
    if (before === status) return;
    // Desktop: the panel moves on to the next post of this tab; tablet / phone: the sheet closes. Marked as
    // commented, it stays open (25a / M25a): the reply link and the star are there, both optional.
    if (post.id === openId && status !== "commented") {
      if (desktop) {
        const i = list.findIndex((p) => p.id === post.id);
        const next = list[i + 1] ?? list[i - 1] ?? null;
        setOpenId(status === tab ? post.id : (next?.id ?? null));
      } else setOpenId(null);
    }
    setStatus.mutate(
      { id: post.id, status, me, comment },
      {
        onError: () => toast.show({ title: "Couldn’t save that. Try again.", pose: "error" }),
      },
    );
    // Marked as commented in the phone sheet / tablet drawer, which stays open: no toast. A toast sits behind the
    // modal sheet where its Undo can't be pressed; the sheet says "Commented by … · now" and has Move back to New.
    if (!desktop && status === "commented" && post.id === openId) return;
    toast.show({
      title: DONE_TOAST[status],
      pose: status === "commented" ? "success" : undefined,
      action: {
        label: "Undo",
        onClick: () => setStatus.mutate({ id: post.id, status: before, me }),
      },
    });
  }

  // Desktop panel: Esc closes it (the drawer and sheet close on Esc by themselves).
  useEffect(() => {
    if (!desktop || !openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setOpenId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [desktop, openId]);

  const running = find.progress;
  const lastLine = lastRun.data && !running ? lastRunLine(lastRun.data, now) : "";
  const header = (
    <PageHeader
      title="Community"
      description={<span className="hidden md:inline">Conversations to join for {name}</span>}
      // Phones: the line goes under the title, so Find posts stays next to it (M21).
      subline={lastLine ? <p className="text-small text-muted md:hidden">{lastLine}</p> : undefined}
      actions={
        <>
          {lastLine && <span className="hidden text-small text-muted md:inline">{lastLine}</span>}
          <span className="hidden md:inline-flex">
            <Button variant="secondary" onClick={onWatchlist}>
              Watchlist
            </Button>
          </span>
          <FindPostsButton progress={running} onClick={find.open} />
        </>
      }
    />
  );

  const chips = (
    <TermChips
      terms={shownTerms}
      counts={counts}
      value={filter}
      onChange={setFilter}
      onAdd={onWatchlist}
    />
  );
  let body: ReactNode;
  if (posts.isError) {
    body = <LoadError title="Couldn’t load the posts" onRetry={() => void posts.refetch()} />;
  } else if (!posts.data) {
    body = (
      <div aria-busy="true" aria-label="Loading posts" className="flex flex-col gap-3">
        <SkeletonCard className="h-36" />
        <SkeletonCard className="h-36" />
      </div>
    );
  } else if (all.length === 0) {
    // The chips stay, so phones (no Watchlist button, M21) reach the watchlist from "+ Add".
    body = (
      <>
        {chips}
        {running ? (
          <FindingPosts progress={running} tasks={find.tasks} big />
        ) : (
          <EmptyState
            label="Community"
            title="No posts yet"
            text="Press Find posts to look for new conversations on the watchlist."
          />
        )}
      </>
    );
  } else {
    body = (
      <>
        {chips}
        <div className="mt-4 mb-4 flex flex-wrap items-center justify-between gap-3 md:mt-6">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {/* Phones: four tabs don't fit 390 px, so they scroll sideways (M25c), like the platforms. */}
            <div className="-mx-4 max-w-[100vw] overflow-x-auto px-4 md:mx-0 md:max-w-none md:overflow-visible md:px-0">
              <SegmentedControl
                label="Show"
                value={tab}
                onChange={setTab}
                compact
                options={[
                  ...(["new", "commented", "skipped"] as const).map((s) => ({
                    value: s as FeedTab,
                    label: (
                      <>
                        {STATUS_LABEL[s]}{" "}
                        <span className="font-mono text-muted md:ml-1">{tabs[s]}</span>
                      </>
                    ),
                    ariaLabel: `${STATUS_LABEL[s]} (${tabs[s]})`,
                  })),
                  {
                    value: "logged" as FeedTab,
                    label: (
                      <>
                        Logged{" "}
                        <span className="font-mono text-muted md:ml-1">{weekLogItems.length}</span>
                      </>
                    ),
                    ariaLabel: `Logged (${weekLogItems.length})`,
                  },
                ]}
              />
            </div>
            {tab !== "logged" && platforms.length > 2 && (
              // Phones: scrolls sideways under the tabs (one row, like the term chips).
              <div className="-mx-4 max-w-[100vw] overflow-x-auto px-4 md:mx-0 md:max-w-none md:overflow-visible md:px-0">
                <SegmentedControl
                  label="Platform"
                  value={platform}
                  onChange={pickPlatform}
                  options={platforms.map((o) => {
                    const name = o.value === "all" ? "All" : COMMUNITY_PLATFORM_NAME[o.value];
                    const Icon = o.value === "all" ? null : COMMUNITY_ICON[o.value];
                    return {
                      value: o.value,
                      label: (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          {Icon ? <Icon size={14} /> : null}
                          <span className={Icon ? "sr-only xl:not-sr-only" : ""}>{name}</span>
                          <span className="font-mono text-muted">{o.count}</span>
                        </span>
                      ),
                      ariaLabel: `${name} (${o.count})`,
                    };
                  })}
                />
              </div>
            )}
          </div>
          {tab === "logged" ? (
            // 25j / M25c: which week (full width on phones).
            <NativeSelect
              aria-label="Week"
              value={logWeek}
              onChange={(e) => setLogWeekPick(e.target.value)}
              wrapClassName="w-full md:w-auto"
              className="min-h-11 rounded-control border border-line bg-surface pl-3 text-body-sm md:min-h-9"
            >
              {logWeeks.map((w) => (
                <option key={w.week} value={w.week}>
                  {loggedWeekLabel(w.week, now, finalWeeks.has(w.week))}
                </option>
              ))}
            </NativeSelect>
          ) : (
            /* M21: phones show Newest only (the wrapper hides it: the control sets inline-flex). */
            <span className="hidden md:block">
              <SegmentedControl
                label="Sort"
                value={sort}
                onChange={setSort}
                options={[
                  { value: "newest", label: "Newest" },
                  { value: "top", label: "Top" },
                ]}
              />
            </span>
          )}
        </div>
        {running && <FindingPosts progress={running} tasks={find.tasks} />}
        {tab === "logged" ? (
          <div className="flex flex-col gap-3">
            <LoggedList
              logs={weekLogItems}
              me={me}
              finalized={finalWeeks.has(logWeek)}
              name={(id) => firstName(id) ?? "Former member"}
              thisWeek={logWeek === weekKey(now)}
              onLog={() => setLogOpen(true)}
            />
            {weekLogItems.length > 0 && (
              <p className="text-small text-muted">
                Edit or delete your own logs until that week’s report is finalized. Logs are kept 90
                days.
              </p>
            )}
          </div>
        ) : list.length === 0 ? (
          <div className="rounded-card border border-line bg-surface px-4 py-10 text-center">
            <h2 className="text-card">{EMPTY_TAB[postTab].title}</h2>
            <p className="mt-2 text-body-sm text-muted">{EMPTY_TAB[postTab].text}</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3" aria-label={`${STATUS_LABEL[postTab]} posts`}>
            {list.map((p) => (
              <li key={p.id}>
                <PostCard
                  post={p}
                  thumbUrl={(p.thumb_path && thumbs.data?.get(p.thumb_path)) || undefined}
                  selected={desktop && p.id === openId}
                  byName={firstName(p.status_by)}
                  onOpen={() => setOpenId(p.id)}
                  onStatus={(s) => changeStatus(p, s)}
                  now={now}
                />
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  const actions = (p: CommunityPost) => (
    <PostActions
      post={p}
      byName={firstName(p.status_by)}
      comment={draft.text}
      onStatus={(s) => changeStatus(p, s, s === "commented" ? draft.text : undefined)}
      onCopied={(ok) =>
        toast.show(
          ok
            ? { title: "Copied. Paste it as your comment.", pose: "success" }
            : { title: "Couldn’t copy. Select the text in the box and copy it.", pose: "error" },
        )
      }
      now={now}
      extras={<ReplyExtras post={p} />}
    />
  );
  const panelOpen = desktop && !!open;

  return (
    <div
      className={
        panelOpen
          ? "xl:-my-10 xl:-mr-10 xl:grid xl:grid-cols-[minmax(0,1fr)_24rem] xl:gap-12"
          : undefined
      }
    >
      <div className={`min-w-0 ${panelOpen ? "xl:py-10" : ""}`}>
        {header}
        {posts.data && (all.length > 0 || weekLogged) && (
          <ThisWeekSummary
            tally={tally}
            rows={tallyRows}
            logged={weekLogged}
            onLog={() => setLogOpen(true)}
            onAddTime={() => setTimeOpen(true)}
          />
        )}
        {body}
      </div>

      {/* Desktop only, and only while a post is open (10 Dec): the draft box's id must exist once. */}
      {panelOpen && open && (
        <aside
          aria-label="The post"
          className="sticky top-0 hidden h-dvh flex-col gap-5 overflow-y-auto border-l border-line bg-surface px-6 py-10 xl:flex"
        >
          <div className="-mt-3 -mr-3 flex items-start justify-between gap-2">
            <div className="min-w-0 pt-3">
              <PanelTitle post={open} />
            </div>
            <CloseButton onClick={() => setOpenId(null)} />
          </div>
          <PostQuote post={open} />
          <BlipDraft post={open} draft={draft} />
          {actions(open)}
        </aside>
      )}

      {!desktop && (
        <ModalPresence open={!!open}>
          {shown &&
            (tablet ? (
              <Drawer
                open={!!open}
                onClose={() => setOpenId(null)}
                title={panelTitle(shown)}
                footer={actions(shown)}
              >
                <div className="flex flex-col gap-5">
                  <PostQuote post={shown} />
                  <BlipDraft post={shown} draft={draft} />
                </div>
              </Drawer>
            ) : (
              <BottomSheet
                open={!!open}
                onClose={() => setOpenId(null)}
                title={panelTitle(shown)}
                cancelLabel={null}
              >
                <div className="flex flex-col gap-5">
                  <PostQuote post={shown} />
                  <BlipDraft post={shown} draft={draft} />
                  {actions(shown)}
                </div>
              </BottomSheet>
            ))}
        </ModalPresence>
      )}
      {dialog}
      <LogWorkDialog open={logOpen} onClose={() => setLogOpen(false)} />
      <AddTimeDialog open={timeOpen} onClose={() => setTimeOpen(false)} />
    </div>
  );
}

function PanelTitle({ post }: { post: CommunityPost }) {
  const Icon = COMMUNITY_ICON[post.platform];
  return (
    <h2 className="flex items-center gap-2 text-body-sm font-medium">
      <Icon size={16} className="shrink-0" />
      <span className="sr-only">{COMMUNITY_PLATFORM_NAME[post.platform]}:</span>
      <span className="min-w-0 truncate">{panelTitle(post)}</span>
    </h2>
  );
}

/** 21a chips: All + every watch term with its count; "+ Add" opens the watchlist. Phones scroll sideways. */
function TermChips({
  terms,
  counts,
  value,
  onChange,
  onAdd,
}: {
  terms: WatchTermRow[];
  counts: { all: number; byTerm: Map<string, number> };
  value: TermFilter;
  onChange: (v: TermFilter) => void;
  onAdd: () => void;
}) {
  const chip = (on: boolean) =>
    `inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3.5 text-body-sm whitespace-nowrap md:min-h-9 ${
      on ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:bg-soft"
    }`;
  const count = (on: boolean, n: number) => (
    <span className={`font-mono text-small ${on ? "text-white/70" : "text-muted"}`}>{n}</span>
  );
  return (
    <ul
      aria-label="Watch terms"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
    >
      <li className="shrink-0">
        <button
          type="button"
          aria-pressed={value === "all"}
          onClick={() => onChange("all")}
          className={chip(value === "all")}
        >
          All {count(value === "all", counts.all)}
        </button>
      </li>
      {terms.map((t) => {
        const Icon = COMMUNITY_ICON[t.platform];
        const on = value === t.id;
        const label = termLabel(t);
        const missing = t.status === "not_found";
        return (
          <li key={t.id} className="shrink-0">
            <button
              type="button"
              aria-pressed={on}
              aria-label={`${label} on ${COMMUNITY_PLATFORM_NAME[t.platform]} (${
                missing ? "not found" : (counts.byTerm.get(t.id) ?? 0)
              })`}
              title={missing ? `${label} doesn’t exist, so Find posts skips it.` : undefined}
              onClick={() => onChange(on ? "all" : t.id)}
              className={chip(on)}
            >
              <Icon size={16} />
              <span className={`max-w-60 truncate ${missing ? "line-through" : ""}`}>{label}</span>
              {missing ? (
                <span
                  className={`font-mono text-small ${on ? "text-white/70" : "text-spark-text"}`}
                >
                  not found
                </span>
              ) : (
                count(on, counts.byTerm.get(t.id) ?? 0)
              )}
            </button>
          </li>
        );
      })}
      <li className="shrink-0">
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-dashed border-line px-3.5 text-body-sm text-muted hover:bg-soft hover:text-ink md:min-h-9"
        >
          <Plus size={16} aria-hidden="true" />
          Add
        </button>
      </li>
    </ul>
  );
}
