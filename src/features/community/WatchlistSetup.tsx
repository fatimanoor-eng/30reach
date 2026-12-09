import { Check, Plus, TrendingUp } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "../../components/Button";
import { BlipIdle, BlipThinking } from "../../components/blip/BlipPoses";
import { InstagramIcon, RedditIcon, TikTokIcon, XIcon } from "../../components/icons/BrandIcons";
import { useAuth } from "../../lib/auth/auth-context";
import { firstNameFrom } from "../../lib/client-rules";
import { formatShortDate } from "../../lib/format";
import { useClient } from "../../lib/useClient";
import { useTeam } from "../settings/settings-api";
import {
  termErrorMessage,
  useSaveWatchlist,
  type NewTerm,
  type WatchTermRow,
} from "./community-api";
import { readAddPlatforms, saveAddPlatforms } from "./community-prefs";
import {
  addedLine,
  COMMUNITY_PLATFORM_NAME,
  COMMUNITY_PLATFORMS,
  MAX_TERMS,
  parseTermOn,
  REDDIT_HINT,
  sameTerm,
  termHintFor,
  termLabel,
  watchlistCostLine,
  X_HINT,
  type CommunityPlatform,
} from "./community-rules";
import {
  SOURCE_LABEL,
  type SuggestionSource,
  TRENDS_COST,
  trendsKeyword,
} from "./community-suggest";
import { useGoogleTrends, useTagSuggestions } from "./useSuggestions";

export const COMMUNITY_ICON: Record<CommunityPlatform, typeof InstagramIcon> = {
  instagram: InstagramIcon,
  tiktok: TikTokIcon,
  reddit: RedditIcon,
  x: XIcon,
};

/**
 * A chip on the watchlist screen: saved (has an id), added here, or one of Blip's suggestions (19f).
 * picked = watched after Save. `from` / `detail` = where a suggestion came from ("Rising · 3 → 9 posts").
 */
type Entry = NewTerm & {
  id?: string;
  picked: boolean;
  from?: SuggestionSource;
  detail?: string;
  notFound?: boolean;
};

const STEPS = [
  { title: "Watch", text: "Hashtags, search terms and subreddits where the audience talks." },
  { title: "Find posts", text: "New and top posts, pulled when you ask. Cost shown first." },
  { title: "Join in", text: "Blip drafts a comment. You post it as the brand and mark it done." },
];

/**
 * 21b "Set up watchlist" (first visit, and the Watchlist button later). Blip suggests competitors' most-used
 * and rising hashtags (free, from the pulls) and, on request, Google Trends' rising searches (5 credits):
 * each chip says where it came from (19f). Tap a chip to pick / unpick it. Add your own on several platforms
 * at once (9 Dec): one watch term per platform underneath. Nothing is saved until "Save".
 */
export function WatchlistSetup({
  saved,
  saveLabel,
  onSaved,
}: {
  saved: WatchTermRow[];
  /** "Save and find posts" (21b): saving opens the Find posts cost dialog. */
  saveLabel: string;
  onSaved: () => void;
}) {
  const me = useAuth().user?.id ?? null;
  const clientId = useClient().data?.id ?? null;
  const [entries, setEntries] = useState<Entry[]>(() =>
    saved.map((t) => ({
      id: t.id,
      platform: t.platform,
      kind: t.kind,
      term: t.term,
      source: t.source,
      picked: true,
      notFound: t.status === "not_found",
    })),
  );
  const [platforms, setPlatforms] = useState<CommunityPlatform[]>(() => readAddPlatforms(me));
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useSaveWatchlist();
  const tags = useTagSuggestions(saved);
  const trends = useGoogleTrends(clientId);
  const team = useTeam();
  const nameOf = (id: string | null) => {
    const m = id ? team.data?.find((x) => x.id === id) : undefined;
    return m ? firstNameFrom(m.full_name, m.email) || null : null;
  };

  const picked = useMemo(() => entries.filter((e) => e.picked), [entries]);
  // Blip's chips that aren't on the screen yet (a picked or unpicked chip already shows them).
  const offered = tags.list.filter((s) => !entries.some((e) => sameTerm(e, s)));

  function togglePlatform(p: CommunityPlatform) {
    const next = platforms.includes(p) ? platforms.filter((x) => x !== p) : [...platforms, p];
    const ordered = COMMUNITY_PLATFORMS.filter((x) => next.includes(x));
    setPlatforms(ordered);
    saveAddPlatforms(me, ordered);
    setError(null);
  }

  /** Adds `raw` on the ticked platforms; returns false (and says why) when nothing could be added. */
  function addText(raw: string): boolean {
    const parsed = parseTermOn(platforms, raw);
    if (!parsed.ok) {
      setError(parsed.error);
      return false;
    }
    const fresh = parsed.terms.filter((t) => !entries.some((x) => x.picked && sameTerm(x, t)));
    if (fresh.length === 0) {
      setError(`${termLabel(parsed.terms[0])} is already on the watchlist.`);
      return false;
    }
    const adding = fresh.filter((t) => !entries.some((x) => sameTerm(x, t))).length;
    if (picked.length + adding > MAX_TERMS) {
      setError(`The watchlist is full (${MAX_TERMS}). Unpick one to add another.`);
      return false;
    }
    setEntries((list) => {
      let out = list;
      for (const t of fresh) {
        const existing = out.find((x) => sameTerm(x, t));
        out = existing
          ? out.map((x) => (x === existing ? { ...x, picked: true } : x))
          : [...out, { platform: t.platform, kind: t.kind, term: t.term, picked: true }];
      }
      return out;
    });
    setError(null);
    setNote(addedLine(parsed));
    return true;
  }

  function add(e: FormEvent) {
    e.preventDefault();
    if (addText(text)) setText("");
  }

  function toggle(entry: Entry) {
    if (!entry.picked && picked.length >= MAX_TERMS) {
      return setError(`The watchlist is full (${MAX_TERMS}). Unpick one to add another.`);
    }
    setError(null);
    setEntries((list) => list.map((x) => (x === entry ? { ...x, picked: !x.picked } : x)));
  }

  function pickSuggestion(s: (typeof offered)[number]) {
    if (picked.length >= MAX_TERMS) {
      return setError(`The watchlist is full (${MAX_TERMS}). Unpick one to add another.`);
    }
    setError(null);
    setEntries((list) => [
      ...list,
      {
        platform: s.platform,
        kind: s.kind,
        term: s.term,
        source: "blip",
        picked: true,
        from: s.source,
        detail: s.detail,
      },
    ]);
  }

  function submit() {
    const add = entries.filter((e) => !e.id && e.picked);
    const remove = entries.filter((e) => e.id && !e.picked).map((e) => e.id!);
    if (!add.length && !remove.length) return onSaved();
    save.mutate(
      { add, remove },
      { onSuccess: onSaved, onError: (err) => setError(termErrorMessage(err)) },
    );
  }

  const onlyReddit = platforms.length === 1 && platforms[0] === "reddit";
  const hint = error ? null : onlyReddit ? REDDIT_HINT : platforms.includes("x") ? X_HINT : null;
  const describedBy = error ? "watch-term-error" : hint ? "watch-term-hint" : undefined;

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <section className="rounded-card border border-line bg-surface p-4 md:p-8">
        <div className="mb-4 flex items-center gap-2.5">
          <BlipIdle className="h-auto w-7 shrink-0" still />
          <h2 className="text-body font-medium">
            Blip suggests, from competitors’ posts and Google Trends
          </h2>
        </div>

        {entries.length + offered.length > 0 ? (
          <ul className="mb-4 flex flex-wrap gap-2" aria-label="Watchlist">
            {entries.map((entry) => (
              <li
                key={`${entry.platform}-${entry.kind}-${entry.term.toLowerCase()}`}
                className="max-w-full min-w-0"
              >
                <TermChip
                  platform={entry.platform}
                  label={termLabel(entry)}
                  on={entry.picked}
                  from={entry.from}
                  detail={entry.detail}
                  notFound={entry.notFound}
                  onClick={() => toggle(entry)}
                />
              </li>
            ))}
            {offered.map((s) => (
              <li key={`s-${s.platform}-${s.kind}-${s.term}`} className="max-w-full min-w-0">
                <TermChip
                  platform={s.platform}
                  label={termLabel(s)}
                  on={false}
                  from={s.source}
                  detail={s.detail}
                  onClick={() => pickSuggestion(s)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-4 text-small text-muted">
            {tags.hasPull
              ? "No hashtag is on two or more competitor posts yet. Add your own below."
              : "After the first pull, Blip suggests the hashtags competitors use most. Add your own below."}
          </p>
        )}

        <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
          <PlatformToggles value={platforms} onToggle={togglePlatform} />
          <label className="sr-only" htmlFor="watch-term">
            A hashtag, search term or subreddit
          </label>
          <input
            id="watch-term"
            ref={inputRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError(null);
              if (note) setNote("");
            }}
            placeholder={termHintFor(platforms)}
            aria-invalid={!!error || undefined}
            aria-describedby={describedBy}
            autoComplete="off"
            className={`min-h-11 min-w-0 flex-1 rounded-control border bg-surface px-3 text-body outline-none placeholder:text-muted md:min-h-10 ${
              error ? "border-spark" : "border-line focus:border-ink"
            }`}
          />
          <Button type="submit" variant="secondary" icon={<Plus size={16} aria-hidden="true" />}>
            Add
          </Button>
        </form>
        {error ? (
          <p id="watch-term-error" role="alert" className="mt-2 text-small text-spark-text">
            {error}
          </p>
        ) : (
          (hint || note) && (
            <p id="watch-term-hint" className="mt-2 text-small text-muted" aria-live="polite">
              {[note, hint].filter(Boolean).join(" ")}
            </p>
          )
        )}

        <GoogleTrends
          trends={trends}
          suggestedKeyword={trendsKeyword(picked)}
          checkedByName={nameOf(trends.check?.checkedBy ?? null)}
          isOn={(query) =>
            entries.some((e) => e.picked && e.term.toLowerCase() === query.toLowerCase())
          }
          onPick={(query) => addText(query)}
        />

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-small text-muted">{watchlistCostLine(picked)}</p>
          <Button
            onClick={submit}
            disabled={save.isPending || picked.length === 0}
            aria-busy={save.isPending || undefined}
            fullWidth
            className="sm:w-auto"
          >
            {save.isPending ? "Saving…" : saveLabel}
          </Button>
        </div>
      </section>

      <ol className="grid gap-3 md:grid-cols-3 md:gap-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="rounded-card border border-line bg-surface p-4 md:p-5">
            <p className="font-mono text-small text-muted">{i + 1}</p>
            <p className="mt-1 text-body font-medium">{s.title}</p>
            <p className="mt-1 text-small text-muted">{s.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A watchlist chip (21b): picked = ink with ✓, not picked = outline with +. Blip's chips say their source. */
function TermChip({
  platform,
  label,
  on,
  from,
  detail,
  notFound = false,
  onClick,
}: {
  platform: CommunityPlatform;
  label: string;
  on: boolean;
  from?: SuggestionSource;
  detail?: string;
  notFound?: boolean;
  onClick: () => void;
}) {
  const Icon = COMMUNITY_ICON[platform];
  const source = from ? `${SOURCE_LABEL[from]}${detail ? ` · ${detail}` : ""}` : null;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${label} on ${COMMUNITY_PLATFORM_NAME[platform]}${source ? ` (${source})` : ""}${
        notFound ? " (not found)" : ""
      }`}
      title={
        notFound
          ? "Find posts couldn’t find this one. Find posts skips it. Unpick it, save, then add it again to retry."
          : undefined
      }
      onClick={onClick}
      className={`inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border px-3 text-body-sm md:min-h-9 ${
        on ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:bg-soft"
      }`}
    >
      <Icon size={16} className="shrink-0" />
      <span className={`max-w-60 shrink-0 truncate ${notFound ? "line-through" : ""}`}>
        {label}
      </span>
      {source && (
        <span
          className={`min-w-0 truncate font-mono text-small ${on ? "text-white/70" : "text-muted"}`}
        >
          {source}
        </span>
      )}
      {notFound && (
        <span className={`font-mono text-small ${on ? "text-white/70" : "text-spark-text"}`}>
          not found
        </span>
      )}
      {on ? (
        <Check size={16} className="shrink-0" aria-hidden="true" />
      ) : (
        <Plus size={16} className="shrink-0" aria-hidden="true" />
      )}
    </button>
  );
}

/** Where an added term is watched: tick one or several (9 Dec). Icons only; names for screen readers. */
function PlatformToggles({
  value,
  onToggle,
}: {
  value: CommunityPlatform[];
  onToggle: (p: CommunityPlatform) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Watch on"
      className="inline-flex shrink-0 gap-1 self-start rounded-control border border-line bg-surface p-1"
    >
      {COMMUNITY_PLATFORMS.map((p) => {
        const Icon = COMMUNITY_ICON[p];
        const on = value.includes(p);
        return (
          <button
            key={p}
            type="button"
            aria-pressed={on}
            aria-label={COMMUNITY_PLATFORM_NAME[p]}
            title={COMMUNITY_PLATFORM_NAME[p]}
            onClick={() => onToggle(p)}
            className={`inline-flex size-11 items-center justify-center rounded-[6px] md:size-8 ${
              on ? "bg-ink text-white" : "text-muted hover:bg-soft hover:text-ink"
            }`}
          >
            <Icon size={16} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * Google Trends (19f, opt-in): rising searches in the US over the last 7 days for one term, 5 credits a
 * check, kept 7 days. A result chip adds the phrase on the ticked platforms (Instagram can't watch phrases).
 */
function GoogleTrends({
  trends,
  suggestedKeyword,
  checkedByName,
  isOn,
  onPick,
}: {
  trends: ReturnType<typeof useGoogleTrends>;
  /** First name of whoever ran the shown check (null: unknown or this answer). */
  checkedByName: string | null;
  suggestedKeyword: string;
  isOn: (query: string) => boolean;
  onPick: (query: string) => void;
}) {
  // Until the person types: the check on show (the team's newest, shared 7 days), else the suggestion.
  const [typed, setTyped] = useState<string | null>(null);
  const keyword = typed ?? trends.check?.keyword ?? suggestedKeyword;
  const check = trends.check;
  const saved = trends.savedFor(keyword);
  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="flex items-center gap-2">
        <TrendingUp size={16} aria-hidden="true" className="text-muted" />
        <h3 className="text-body-sm font-medium">Rising on Google</h3>
        <span className="text-small text-muted">US · last 7 days</span>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void trends.run(keyword);
        }}
        className="mt-3 flex flex-col gap-2 sm:flex-row"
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
          className="min-h-11 min-w-0 flex-1 rounded-control border border-line bg-surface px-3 text-body outline-none placeholder:text-muted focus:border-ink md:min-h-10"
        />
        <Button
          type="submit"
          variant="secondary"
          disabled={trends.busy || keyword.trim().length < 2}
          aria-busy={trends.busy || undefined}
        >
          {trends.busy
            ? "Checking…"
            : saved
              ? "Show Google Trends · already checked"
              : `Check Google Trends · ${TRENDS_COST} credits`}
        </Button>
      </form>
      {trends.busy && (
        <p role="status" className="mt-3 flex items-center gap-2 text-small text-muted">
          <BlipThinking className="h-auto w-6 shrink-0" />
          Blip’s checking Google Trends…
        </p>
      )}
      {trends.error && (
        <p role="alert" className="mt-2 text-small text-spark-text">
          {trends.error === "insufficient"
            ? `Not enough credits left this month (it needs ${TRENDS_COST}).`
            : trends.error === "rate_limited"
              ? "Firecrawl is busy. Try again in a few minutes."
              : "Couldn’t check Google Trends. Try again."}
        </p>
      )}
      {check && !trends.busy && (
        <div className="mt-3">
          {check.rising.length === 0 ? (
            <p className="text-small text-muted">
              {check.lowVolume
                ? `Too few searches for “${check.keyword}” to show what’s rising. Try a broader term.`
                : `Nothing rising for “${check.keyword}” this week.`}
            </p>
          ) : (
            <ul
              className="flex flex-wrap gap-2"
              aria-label={`Rising searches for ${check.keyword}`}
            >
              {check.rising.map((r) => {
                const on = isOn(r.query);
                return (
                  <li key={r.query} className="max-w-full min-w-0">
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={`"${r.query}" (Google Trends · ${r.growth})`}
                      onClick={() => !on && onPick(r.query)}
                      className={`inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border px-3 text-body-sm md:min-h-9 ${
                        on
                          ? "border-ink bg-ink text-white"
                          : "border-line bg-surface text-ink hover:bg-soft"
                      }`}
                    >
                      <span className="max-w-60 shrink-0 truncate">“{r.query}”</span>
                      <span
                        className={`min-w-0 truncate font-mono text-small ${on ? "text-white/70" : "text-muted"}`}
                      >
                        Google Trends · {r.growth}
                      </span>
                      {on ? (
                        <Check size={16} aria-hidden="true" />
                      ) : (
                        <Plus size={16} aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-small text-muted">
            Checked “{check.keyword}” {formatShortDate(check.checkedAt)}
            {checkedByName ? ` by ${checkedByName}` : ""} ·{" "}
            {check.creditsUsed === 1 ? "1 credit" : `${check.creditsUsed} credits`}, shared with the
            team for 7 days. A chip adds the phrase on the platforms ticked above.
          </p>
        </div>
      )}
    </div>
  );
}
