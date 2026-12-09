import { Check, ChevronRight, Plus, Search, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { InfoTip } from "../../components/InfoTip";
import { SegmentedControl } from "../../components/SegmentedControl";
import { BlipIdle, BlipThinking } from "../../components/blip/BlipPoses";
import { InstagramIcon, RedditIcon, TikTokIcon, XIcon } from "../../components/icons/BrandIcons";
import { useToast } from "../../components/toast-context";
import { firstNameFrom } from "../../lib/client-rules";
import { formatShortDate, plural } from "../../lib/format";
import { useClient } from "../../lib/useClient";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { useTeam } from "../settings/settings-api";
import {
  termErrorMessage,
  useCommunityPosts,
  useSaveWatchlist,
  type NewTerm,
  type WatchTermRow,
} from "./community-api";
import {
  addedLine,
  COMMUNITY_PLATFORM_NAME,
  COMMUNITY_PLATFORMS,
  MAX_TERMS,
  parseTermOn,
  platformList,
  sameTerm,
  SORT_LABEL,
  SORT_TIP,
  SORTS,
  termLabel,
  X_HINT,
  type CommunityPlatform,
  type TermSort,
} from "./community-rules";
import { TRENDS_COST, trendsKeyword } from "./community-suggest";
import {
  AUTO_PLATFORMS,
  blockedWhy,
  costBreakdown,
  filterWorth,
  INPUT_HINT,
  inputKind,
  newThisWeek,
  normalizeInput,
  onPlatforms,
  possiblePlatforms,
  resortIds,
  rowTag,
  watchRows,
  WHERE,
  worthWatching,
  type InputKind,
  type WatchRow,
  type WorthFilter,
  type WorthItem,
} from "./community-watch";
import { useBlipIdeas, useGoogleTrends, useTagSuggestions } from "./useSuggestions";

export const COMMUNITY_ICON: Record<CommunityPlatform, typeof InstagramIcon> = {
  instagram: InstagramIcon,
  tiktok: TikTokIcon,
  reddit: RedditIcon,
  x: XIcon,
};

const FULL = `The watchlist is full (${MAX_TERMS}). Stop watching one to add another.`;

/**
 * 21c "Community · watchlist (refined)" (11 Dec). Every change saves at once (no Save button in the frame):
 * - Watching: one row per term (one watch term per platform underneath). Where: a round icon per platform,
 *   filled = watched there, dashed = not; tap to switch. Show first: Newest or Top. New this week: posts its
 *   terms found in 7 days. X stops watching (with Undo). The footer says the cost per Find posts.
 * - Add: one input; the platforms are picked from the term (# → Instagram + TikTok, r/ → Reddit only, a phrase
 *   → TikTok + Reddit), shown as "Watch on" pills you can change. Reddit is off limits for a hashtag.
 * - Worth watching: one ranked list (yours, competitors, Blip) with a plain reason and a round + each; filter
 *   All · Yours · Competitors · Blip; "Ask Blip for more ideas" at the bottom (up to 3 credits).
 * - Google Trends in its own card below.
 * Desktop: two columns. Tablet: they stack. Phones: Worth watching opens as a bottom sheet.
 */
export function WatchlistSetup({ saved }: { saved: WatchTermRow[] }) {
  const client = useClient().data;
  const clientId = client?.id ?? null;
  const clientName = client?.name ?? "the client";
  const tablet = useMediaQuery(MQ_TABLET_UP);
  const toast = useToast();
  const save = useSaveWatchlist();
  const posts = useCommunityPosts();
  const tags = useTagSuggestions(saved);
  const trends = useGoogleTrends(clientId);
  const ideas = useBlipIdeas(clientId);
  const team = useTeam();
  const nameOf = (id: string | null) => {
    const m = id ? team.data?.find((x) => x.id === id) : undefined;
    return m ? firstNameFrom(m.full_name, m.email) || null : null;
  };

  const rows = useMemo(() => watchRows(saved), [saved]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a fresh clock whenever the posts change
  const now = useMemo(() => new Date(), [posts.data]);
  const worth = useMemo(
    () =>
      worthWatching({
        yours: tags.yours,
        competitors: tags.competitors,
        ideas: ideas.row?.ideas ?? [],
        watched: rows,
      }),
    [tags.yours, tags.competitors, ideas.row, rows],
  );
  const [filter, setFilter] = useState<WorthFilter>("all");
  const [sheetOpen, setSheetOpen] = useState(false);

  // Add box. The platforms follow what's typed until someone changes them (21c).
  const [text, setText] = useState("");
  const [manual, setManual] = useState<{ kind: InputKind; list: CommunityPlatform[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const kind = inputKind(text);
  const possible = possiblePlatforms(kind);
  const fromManual =
    manual && (manual.kind === kind || manual.kind === "empty")
      ? manual.list.filter((p) => possible.includes(p))
      : null;
  const platforms = fromManual ?? [...AUTO_PLATFORMS[kind]];

  /** Saves at once. A failure is said in a toast, or by `onFail` (the add box, under its input). */
  function change(
    edit: { add?: NewTerm[]; remove?: string[]; resort?: { id: string; sort: TermSort }[] },
    onDone?: () => void,
    onFail?: (message: string) => void,
  ) {
    save.mutate(
      { add: edit.add ?? [], remove: edit.remove ?? [], resort: edit.resort ?? [] },
      {
        onSuccess: onDone,
        onError: (err) =>
          onFail
            ? onFail(termErrorMessage(err))
            : toast.show({ title: termErrorMessage(err), pose: "error" }),
      },
    );
  }

  function fits(adding: number): boolean {
    return saved.length + adding <= MAX_TERMS;
  }

  function togglePill(p: CommunityPlatform) {
    const list = platforms.includes(p) ? platforms.filter((x) => x !== p) : [...platforms, p];
    setManual({ kind, list: COMMUNITY_PLATFORMS.filter((x) => list.includes(x)) });
    setError(null);
  }

  function add(e: FormEvent) {
    e.preventDefault();
    if (kind === "empty") return setError("Type a hashtag, r/community or a phrase.");
    const parsed = parseTermOn(platforms, normalizeInput(text));
    if (!parsed.ok) return setError(parsed.error);
    const fresh = parsed.terms.filter((t) => !saved.some((s) => sameTerm(s, t)));
    if (fresh.length === 0) {
      const same = saved.find((x) => sameTerm(x, parsed.terms[0])) ?? parsed.terms[0];
      return setError(`${termLabel(same)} is already on the watchlist.`);
    }
    if (!fits(fresh.length)) return setError(FULL);
    // Cleared at once, so the next term can be typed while this one saves; back if it fails.
    const typed = text;
    const picked = manual;
    setText("");
    setManual(null);
    setNote(addedLine(parsed));
    change({ add: fresh.map((t) => ({ ...t, source: "person" as const })) }, undefined, (msg) => {
      setText(typed);
      setManual(picked);
      setNote("");
      setError(msg);
    });
  }

  function watchItem(item: WorthItem) {
    const fresh = item.platforms
      .map((platform) => ({ platform, kind: item.kind, term: item.term }))
      .filter((t) => !saved.some((s) => sameTerm(s, t)));
    if (!fits(fresh.length)) return toast.show({ title: FULL, pose: "error" });
    change({ add: fresh.map((t) => ({ ...t, source: "blip" as const })) });
  }

  function watchSearch(query: string) {
    const parsed = parseTermOn(AUTO_PLATFORMS.phrase, `"${query}"`);
    if (!parsed.ok) return toast.show({ title: parsed.error, pose: "error" });
    const fresh = parsed.terms.filter((t) => !saved.some((s) => sameTerm(s, t)));
    if (!fits(fresh.length)) return toast.show({ title: FULL, pose: "error" });
    change({ add: fresh.map((t) => ({ ...t, source: "blip" as const })) });
  }

  function togglePlatform(row: WatchRow, p: CommunityPlatform) {
    const slot = row.on[p];
    if (slot) {
      if (onPlatforms(row).length > 1) change({ remove: [slot.id] });
      return;
    }
    if (!fits(1)) return toast.show({ title: FULL, pose: "error" });
    change({
      add: [
        {
          platform: p,
          kind: row.kind,
          term: row.term,
          source: row.source,
          sort: SORTS[p].includes(row.sort) ? row.sort : "newest",
        },
      ],
    });
  }

  function stop(row: WatchRow) {
    const restore: NewTerm[] = onPlatforms(row).map((p) => ({
      platform: p,
      kind: row.kind,
      term: row.term,
      source: row.source,
      sort: row.on[p]!.sort,
    }));
    change({ remove: onPlatforms(row).map((p) => row.on[p]!.id) }, () =>
      toast.show({
        title: `Stopped watching ${termLabel(row)}`,
        action: { label: "Undo", onClick: () => change({ add: restore }) },
      }),
    );
  }

  const cost = costBreakdown(saved);
  const describedBy = error ? "watch-term-error" : "watch-term-hint";
  const worthProps = {
    items: worth,
    filter,
    onFilter: setFilter,
    onWatch: watchItem,
    busy: save.isPending,
    ideas,
    clientName,
    madeByName: nameOf(ideas.row?.madeBy ?? null),
    empty: {
      yours: !tags.hasPull
        ? `After the first pull, the hashtags ${clientName} uses show here.`
        : !tags.hasSelf
          ? `Add ${clientName}’s own accounts on the Competitors page to see the hashtags it uses.`
          : `No new hashtags on ${clientName}’s own posts in the latest pull.`,
      competitors: tags.hasPull
        ? "No new hashtag is on two or more competitor posts."
        : "After the first pull, the hashtags competitors use most show here.",
    },
  };

  return (
    <div className="grid gap-4 md:gap-6 xl:grid-cols-[minmax(0,1fr)_23.75rem] xl:items-start">
      <section
        aria-labelledby="watching-title"
        className="min-w-0 overflow-hidden rounded-card border border-line bg-surface"
      >
        <div className="p-4 md:p-6">
          <div className="flex items-center gap-2">
            <h2 id="watching-title" className="text-body font-medium">
              Watching
            </h2>
            <span className="font-mono text-small text-muted">{rows.length}</span>
            <InfoTip text={SORT_TIP} label="About Newest and Top" />
          </div>

          <form onSubmit={add} className="mt-4 flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                size={18}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
              />
              <label className="sr-only" htmlFor="watch-term">
                A hashtag, r/community or phrase to watch
              </label>
              <input
                id="watch-term"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (error) setError(null);
                  if (note) setNote("");
                }}
                placeholder="#hashtag, r/community or a phrase"
                aria-invalid={!!error || undefined}
                aria-describedby={describedBy}
                autoComplete="off"
                className={`min-h-12 w-full rounded-control border bg-surface pr-3 pl-10 text-body outline-none placeholder:text-muted ${
                  error ? "border-spark" : "border-line focus:border-ink"
                }`}
              />
            </div>
            <Button
              type="submit"
              disabled={save.isPending}
              icon={<Plus size={16} aria-hidden="true" />}
            >
              Add
            </Button>
          </form>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span id="watch-on" className="text-small text-muted">
              Watch on
            </span>
            <div role="group" aria-labelledby="watch-on" className="flex flex-wrap gap-2">
              {COMMUNITY_PLATFORMS.map((p) => (
                <WatchOnPill
                  key={p}
                  platform={p}
                  on={platforms.includes(p)}
                  blocked={blockedWhy(kind, p)}
                  onClick={() => togglePill(p)}
                />
              ))}
            </div>
          </div>
          {error ? (
            <p id="watch-term-error" role="alert" className="mt-3 text-small text-spark-text">
              {error}
            </p>
          ) : (
            <p id="watch-term-hint" className="mt-3 text-small text-muted" aria-live="polite">
              {note || [INPUT_HINT[kind], platforms.includes("x") ? X_HINT : ""].join(" ").trim()}
            </p>
          )}

          {!tablet && (
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="mt-4 flex min-h-12 w-full items-center gap-3 rounded-control border border-line px-3 text-left hover:bg-soft"
            >
              <BlipIdle className="h-auto w-6 shrink-0" still />
              <span className="text-body-sm font-medium">Worth watching</span>
              <span className="font-mono text-small text-muted">{worth.length}</span>
              <ChevronRight size={18} aria-hidden="true" className="ml-auto text-muted" />
            </button>
          )}
        </div>

        {rows.length > 0 ? (
          <>
            <div
              aria-hidden="true"
              className="hidden border-y border-line bg-bg/60 px-6 py-3 text-small text-muted md:grid md:grid-cols-[minmax(0,1fr)_7rem_9rem_6rem_2rem] md:items-center md:gap-3"
            >
              <span>Term</span>
              <span>Where</span>
              <span>Show first</span>
              <span className="text-right">New this week</span>
              <span />
            </div>
            <ul aria-label="Watching" className="max-md:border-t max-md:border-line">
              {rows.map((row) => (
                <WatchRowItem
                  key={row.key}
                  row={row}
                  tag={rowTag(row, tags.own, tags.rising)}
                  newCount={posts.data ? newThisWeek(posts.data, row, now) : null}
                  busy={save.isPending}
                  onToggle={(p) => togglePlatform(row, p)}
                  onSort={(s) => change({ resort: resortIds(row, s) })}
                  onStop={() => stop(row)}
                />
              ))}
            </ul>
          </>
        ) : (
          <p className="border-t border-line px-4 py-6 text-small text-muted md:px-6">
            Nothing watched yet. Type a term above, or add one from Worth watching.
          </p>
        )}

        <p className="flex flex-wrap gap-x-1 border-t border-line px-4 py-4 text-small md:px-6">
          <span className="font-medium text-ink">{cost.head}</span>
          {cost.detail && (
            <span className="text-muted">
              <span className="max-md:hidden">· </span>
              {cost.detail}
            </span>
          )}
        </p>
      </section>

      <div className="flex min-w-0 flex-col gap-4 md:gap-6">
        {tablet && (
          <section
            aria-labelledby="worth-title"
            className="overflow-hidden rounded-card border border-line bg-surface"
          >
            <div className="flex items-center gap-3 px-5 pt-5">
              <BlipIdle className="h-auto w-7 shrink-0" still />
              <div>
                <h2 id="worth-title" className="text-body font-medium">
                  Worth watching
                </h2>
                <p className="text-small text-muted">Picked from real data, best first</p>
              </div>
            </div>
            <WorthWatching {...worthProps} padded />
          </section>
        )}
        <GoogleSearches
          trends={trends}
          suggestedKeyword={trendsKeyword(rows)}
          checkedByName={nameOf(trends.check?.checkedBy ?? null)}
          isOn={(query) =>
            rows.some((r) => r.kind === "search" && r.term.toLowerCase() === query.toLowerCase())
          }
          busy={save.isPending}
          onWatch={watchSearch}
        />
      </div>

      {!tablet && (
        <BottomSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title="Worth watching"
          description="Picked from real data, best first"
          illustration={<BlipIdle className="h-auto w-full" still />}
          cancelLabel="Done"
        >
          <div className="-mx-5">
            <WorthWatching {...worthProps} padded />
          </div>
        </BottomSheet>
      )}
    </div>
  );
}

/** "Watch on" (21c): a pill per platform with a check when it's on; off limits for what's typed. */
function WatchOnPill({
  platform,
  on,
  blocked,
  onClick,
}: {
  platform: CommunityPlatform;
  on: boolean;
  blocked: string | null;
  onClick: () => void;
}) {
  const Icon = COMMUNITY_ICON[platform];
  const name = COMMUNITY_PLATFORM_NAME[platform];
  return (
    <button
      type="button"
      aria-pressed={!blocked && on}
      disabled={!!blocked}
      title={blocked ?? undefined}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-body-sm md:min-h-9 ${
        blocked
          ? "cursor-not-allowed border-line text-muted/60"
          : on
            ? "border-ink bg-ink text-white"
            : "border-line bg-surface text-ink hover:bg-soft"
      }`}
    >
      <Icon size={16} className="shrink-0" />
      {name}
      {on && !blocked && <Check size={14} aria-hidden="true" className="shrink-0" />}
    </button>
  );
}

/**
 * One watched term (21c): term + source tag, Where (round platform icons), Show first, New this week, X.
 * Phones: the term and X on top, the rest on a second line.
 */
function WatchRowItem({
  row,
  tag,
  newCount,
  busy,
  onToggle,
  onSort,
  onStop,
}: {
  row: WatchRow;
  tag: string | null;
  newCount: number | null;
  busy: boolean;
  onToggle: (p: CommunityPlatform) => void;
  onSort: (s: TermSort) => void;
  onStop: () => void;
}) {
  const label = termLabel(row);
  const on = onPlatforms(row);
  const missing = on.filter((p) => row.on[p]!.notFound);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_7rem_9rem_6rem_2rem] md:px-6">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-body" title={label}>
            {label}
          </span>
          {tag && (
            <span className="shrink-0 rounded-md bg-soft px-1.5 py-0.5 text-small text-muted">
              {tag}
            </span>
          )}
        </div>
        {missing.length > 0 && (
          <p className="text-small text-spark-text">
            Not found on {platformList(missing)}, so Find posts skips it there.
          </p>
        )}
      </div>

      <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 md:contents">
        <div role="group" aria-label={`Where ${label} is watched`} className="flex gap-1.5">
          {WHERE[row.kind].map((p) => {
            const Icon = COMMUNITY_ICON[p];
            const isOn = !!row.on[p];
            const last = isOn && on.length === 1;
            const name = COMMUNITY_PLATFORM_NAME[p];
            return (
              <button
                key={p}
                type="button"
                aria-pressed={isOn}
                aria-label={`${label} on ${name}`}
                aria-disabled={last || busy || undefined}
                title={
                  last
                    ? `Only watched on ${name}. Use the X to stop watching it.`
                    : isOn
                      ? `Watched on ${name}. Tap to stop watching it there.`
                      : `Not watched on ${name}. Tap to watch it there.`
                }
                onClick={() => !last && !busy && onToggle(p)}
                className="inline-flex size-11 items-center justify-center md:size-8"
              >
                <span
                  className={`inline-flex size-8 items-center justify-center rounded-full ${
                    isOn
                      ? "bg-ink text-white"
                      : "border border-dashed border-line-dash text-muted/60 hover:text-ink"
                  }`}
                >
                  <Icon size={14} />
                </span>
              </button>
            );
          })}
        </div>

        <SegmentedControl<TermSort>
          label={`Show first for ${label}`}
          value={row.sort}
          onChange={(s) => s !== row.sort && !busy && onSort(s)}
          options={[
            { value: "newest", label: SORT_LABEL.newest },
            {
              value: "top",
              label: SORT_LABEL.top,
              disabled: !row.canTop,
              tooltip: row.canTop ? undefined : "Instagram hashtags only list the newest posts.",
            },
          ]}
        />

        <p className="font-mono text-small text-muted md:text-right md:font-sans md:text-body md:text-ink">
          {newCount ?? ""}
          <span className="md:sr-only"> new this week</span>
        </p>
      </div>

      <button
        type="button"
        onClick={onStop}
        disabled={busy}
        aria-label={`Stop watching ${label}`}
        title="Stop watching"
        className="inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-soft hover:text-ink max-md:col-start-2 max-md:row-start-1 md:size-8"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * Worth watching (21c): the filter, the ranked list (term, where it was seen, a plain reason, a round +) and
 * "Ask Blip for more ideas" at the bottom. In a card (tablet / desktop) or the bottom sheet (phones).
 */
function WorthWatching({
  items,
  filter,
  onFilter,
  onWatch,
  busy,
  ideas,
  clientName,
  madeByName,
  empty,
  padded,
}: {
  items: WorthItem[];
  filter: WorthFilter;
  onFilter: (f: WorthFilter) => void;
  onWatch: (i: WorthItem) => void;
  busy: boolean;
  ideas: ReturnType<typeof useBlipIdeas>;
  clientName: string;
  madeByName: string | null;
  empty: { yours: string; competitors: string };
  padded: boolean;
}) {
  const list = filterWorth(items, filter);
  const row = ideas.row;
  const px = padded ? "px-5" : "";
  const emptyLine =
    filter === "yours"
      ? empty.yours
      : filter === "competitors"
        ? empty.competitors
        : filter === "blip"
          ? `Ask Blip for hashtags and communities from ${clientName}’s pillars and voice.`
          : "Nothing new to suggest. Ask Blip for more ideas.";
  return (
    <div>
      <div className={`${px} py-4`}>
        <SegmentedControl<WorthFilter>
          label="Show suggestions from"
          value={filter}
          onChange={onFilter}
          options={[
            { value: "all", label: "All" },
            { value: "yours", label: "Yours" },
            { value: "competitors", label: "Competitors" },
            { value: "blip", label: "Blip" },
          ]}
        />
      </div>
      {list.length > 0 ? (
        <ul aria-label="Worth watching" className="border-t border-line">
          {list.map((item) => {
            const label = termLabel(item);
            return (
              <li
                key={item.key}
                className={`flex items-center gap-3 border-b border-line py-3 ${px}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-body-sm font-medium">{label}</span>
                    {item.platforms.map((p) => {
                      const Icon = COMMUNITY_ICON[p];
                      return <Icon key={p} size={14} className="shrink-0 text-muted" />;
                    })}
                  </div>
                  <p className={`text-small ${item.up ? "text-fresh" : "text-muted"}`}>
                    {item.reason}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onWatch(item)}
                  disabled={busy}
                  aria-label={`Watch ${label} on ${platformList(item.platforms)}`}
                  title={`Watch on ${platformList(item.platforms)}`}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-ink text-ink hover:bg-soft disabled:opacity-60 md:size-9"
                >
                  <Plus size={18} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={`border-y border-line py-4 text-small text-muted ${px}`}>{emptyLine}</p>
      )}

      {ideas.busy ? (
        <p
          role="status"
          className={`flex min-h-12 items-center gap-2 py-3 text-small text-muted ${px}`}
        >
          <BlipThinking className="h-auto w-6 shrink-0" />
          Blip’s thinking of ideas and checking communities…
        </p>
      ) : (
        <button
          type="button"
          onClick={() => void ideas.run()}
          className={`flex min-h-12 w-full items-center justify-between gap-3 py-3 text-left hover:bg-soft ${px}`}
        >
          <span className="text-body-sm font-medium">Ask Blip for more ideas</span>
          <span className="shrink-0 text-small text-muted">up to 3 credits</span>
        </button>
      )}
      {(ideas.error || (!ideas.busy && ideas.unchecked > 0) || (row && filter === "blip")) && (
        <div className={`flex flex-col gap-1 pb-4 text-small ${px}`}>
          {ideas.error && (
            <p role="alert" className="text-spark-text">
              {ideas.error === "rate_limited"
                ? "Blip is busy. Try again in a minute."
                : "Couldn’t get ideas. Try again."}
            </p>
          )}
          {!ideas.busy && ideas.unchecked > 0 && (
            <p className="text-muted">
              {plural(ideas.unchecked, "community", "communities")} couldn’t be checked, so{" "}
              {ideas.unchecked === 1 ? "it isn’t" : "they aren’t"} shown.
            </p>
          )}
          {row && filter === "blip" && (
            <p className="text-muted">
              Ideas from {formatShortDate(row.madeAt)}
              {madeByName ? ` by ${madeByName}` : ""} · {plural(row.creditsUsed, "credit")} to check
              communities. Blip checks each community exists first; a made-up one costs nothing.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * "What people search on Google" (21c): Google Trends' rising searches in the US over the last 7 days for one
 * term, 5 credits a check, shared with the team for 7 days. + watches the search as a phrase on TikTok and
 * Reddit.
 */
function GoogleSearches({
  trends,
  suggestedKeyword,
  checkedByName,
  isOn,
  busy,
  onWatch,
}: {
  trends: ReturnType<typeof useGoogleTrends>;
  suggestedKeyword: string;
  /** First name of whoever ran the shown check (null: unknown or this answer). */
  checkedByName: string | null;
  isOn: (query: string) => boolean;
  busy: boolean;
  onWatch: (query: string) => void;
}) {
  // Until the person types: the check on show (the team's newest, shared 7 days), else the suggestion.
  const [typed, setTyped] = useState<string | null>(null);
  const keyword = typed ?? trends.check?.keyword ?? suggestedKeyword;
  const check = trends.check;
  const saved = trends.savedFor(keyword);
  return (
    <section
      aria-labelledby="google-title"
      className="rounded-card border border-line bg-surface p-4 md:p-5"
    >
      <h2 id="google-title" className="text-body font-medium">
        What people search on Google
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void trends.run(keyword);
        }}
        className="mt-3 flex gap-2"
      >
        <label className="sr-only" htmlFor="trends-keyword">
          A term to check on Google Trends
        </label>
        <input
          id="trends-keyword"
          value={keyword}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="A term from the watchlist"
          autoComplete="off"
          className="min-h-11 min-w-0 flex-1 rounded-control border border-line bg-surface px-3 text-body-sm outline-none placeholder:text-muted focus:border-ink md:min-h-10"
        />
        <Button
          type="submit"
          variant="secondary"
          disabled={trends.busy || keyword.trim().length < 2}
          aria-busy={trends.busy || undefined}
          aria-label={
            trends.busy
              ? "Checking Google Trends"
              : saved
                ? `Show the team’s Google Trends check for ${keyword} (already checked, free)`
                : `Check Google Trends for ${keyword} (${TRENDS_COST} credits)`
          }
        >
          {trends.busy ? "Checking…" : saved ? "Show" : "Check"}
        </Button>
      </form>
      {trends.busy && (
        <p role="status" className="mt-3 flex items-center gap-2 text-small text-muted">
          <BlipThinking className="h-auto w-6 shrink-0" />
          Blip’s checking Google Trends…
        </p>
      )}
      {trends.error && (
        <p role="alert" className="mt-3 text-small text-spark-text">
          {trends.error === "insufficient"
            ? `Not enough credits left this month (it needs ${TRENDS_COST}).`
            : trends.error === "rate_limited"
              ? "Firecrawl is busy. Try again in a few minutes."
              : "Couldn’t check Google Trends. Try again."}
        </p>
      )}
      {check && !trends.busy && (
        <div className="mt-2">
          {check.rising.length === 0 ? (
            <p className="py-2 text-small text-muted">
              {check.lowVolume
                ? `Too few searches for “${check.keyword}” to show what’s rising. Try a broader term.`
                : `Nothing rising for “${check.keyword}” this week.`}
            </p>
          ) : (
            <ul aria-label={`Rising searches for ${check.keyword}`}>
              {check.rising.map((r) => {
                const on = isOn(r.query);
                return (
                  <li key={r.query} className="flex min-h-11 items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-body-sm">{r.query}</span>
                    <span className="shrink-0 text-small text-fresh">{r.growth}</span>
                    {on ? (
                      <span
                        className="inline-flex size-11 shrink-0 items-center justify-center text-ink md:size-8"
                        title="On the watchlist"
                      >
                        <Check size={16} aria-label={`${r.query} is on the watchlist`} />
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onWatch(r.query)}
                        disabled={busy}
                        aria-label={`Watch “${r.query}” on TikTok and Reddit`}
                        title="Watch on TikTok and Reddit"
                        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-soft disabled:opacity-60 md:size-8"
                      >
                        <Plus size={18} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      <p className="mt-3 text-small text-muted">
        {check
          ? `“${check.keyword}” checked ${formatShortDate(check.checkedAt)}${
              checkedByName ? ` by ${checkedByName}` : ""
            } · `
          : ""}
        US, last 7 days · {TRENDS_COST} credits a check · shared with the team for 7 days
      </p>
    </section>
  );
}
