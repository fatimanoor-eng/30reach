import { Check, ChevronDown, Plus } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Button } from "../../components/Button";
import { InstagramIcon, RedditIcon, TikTokIcon, XIcon } from "../../components/icons/BrandIcons";
import { usePopover } from "../../lib/usePopover";
import {
  termErrorMessage,
  useSaveWatchlist,
  type NewTerm,
  type WatchTermRow,
} from "./community-api";
import {
  COMMUNITY_PLATFORM_NAME,
  COMMUNITY_PLATFORMS,
  MAX_TERMS,
  parseTerm,
  sameTerm,
  TERM_HINT,
  X_HINT,
  termLabel,
  watchlistCostLine,
  type CommunityPlatform,
} from "./community-rules";

export const COMMUNITY_ICON: Record<CommunityPlatform, typeof InstagramIcon> = {
  instagram: InstagramIcon,
  tiktok: TikTokIcon,
  reddit: RedditIcon,
  x: XIcon,
};

/** A term on the watchlist screen: saved (has an id) or added here; picked = will be watched after Save. */
type Entry = NewTerm & { id?: string; picked: boolean };

const STEPS = [
  { title: "Watch", text: "Hashtags, search terms and subreddits where the audience talks." },
  { title: "Find posts", text: "New and top posts, pulled when you ask. Cost shown first." },
  { title: "Join in", text: "Blip drafts a comment. You post it as the brand and mark it done." },
];

/**
 * 21b "Set up watchlist" (first visit, and the Watchlist button later). Tap a chip to pick / unpick it; add
 * your own with the platform picker. Nothing is saved until "Save" (one write for the whole list).
 * Blip's suggestions (pillars + trending tags) arrive in Slice 19f; until then the chips are the saved terms.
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
  const [entries, setEntries] = useState<Entry[]>(() =>
    saved.map((t) => ({
      id: t.id,
      platform: t.platform,
      kind: t.kind,
      term: t.term,
      source: t.source,
      picked: true,
    })),
  );
  const [platform, setPlatform] = useState<CommunityPlatform>("instagram");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useSaveWatchlist();

  const picked = useMemo(() => entries.filter((e) => e.picked), [entries]);

  function add(e: FormEvent) {
    e.preventDefault();
    const parsed = parseTerm(platform, text);
    if (!parsed.ok) return setError(parsed.error);
    const existing = entries.find((x) => sameTerm(x, parsed));
    if (existing?.picked) return setError(`${termLabel(parsed)} is already on the watchlist.`);
    if (!existing && picked.length >= MAX_TERMS) {
      return setError(`The watchlist is full (${MAX_TERMS}). Unpick one to add another.`);
    }
    setEntries((list) =>
      existing
        ? list.map((x) => (x === existing ? { ...x, picked: true } : x))
        : [
            ...list,
            { platform: parsed.platform, kind: parsed.kind, term: parsed.term, picked: true },
          ],
    );
    if (parsed.platform !== platform) setPlatform(parsed.platform); // "r/…" switched to Reddit
    setText("");
    setError(null);
  }

  function toggle(entry: Entry) {
    if (!entry.picked && picked.length >= MAX_TERMS) {
      return setError(`The watchlist is full (${MAX_TERMS}). Unpick one to add another.`);
    }
    setError(null);
    setEntries((list) => list.map((x) => (x === entry ? { ...x, picked: !x.picked } : x)));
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

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <section className="rounded-card border border-line bg-surface p-4 md:p-8">
        {entries.length > 0 && (
          <ul className="mb-4 flex flex-wrap gap-2" aria-label="Watchlist">
            {entries.map((entry) => {
              const Icon = COMMUNITY_ICON[entry.platform];
              const label = termLabel(entry);
              return (
                <li key={`${entry.platform}-${entry.kind}-${entry.term.toLowerCase()}`}>
                  <button
                    type="button"
                    aria-pressed={entry.picked}
                    aria-label={`${label} on ${COMMUNITY_PLATFORM_NAME[entry.platform]}`}
                    onClick={() => toggle(entry)}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-body-sm md:min-h-9 ${
                      entry.picked
                        ? "border-ink bg-ink text-white"
                        : "border-line bg-surface text-ink hover:bg-soft"
                    }`}
                  >
                    <Icon size={16} />
                    <span className="max-w-60 truncate">{label}</span>
                    {entry.picked ? (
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

        <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
          <PlatformPicker value={platform} onChange={setPlatform} />
          <label className="sr-only" htmlFor="watch-term">
            A hashtag, search term or subreddit
          </label>
          <input
            id="watch-term"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError(null);
            }}
            placeholder={TERM_HINT[platform]}
            aria-invalid={!!error || undefined}
            aria-describedby={
              error ? "watch-term-error" : platform === "x" ? "watch-term-hint" : undefined
            }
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
          platform === "x" && (
            <p id="watch-term-hint" className="mt-2 text-small text-muted">
              {X_HINT}
            </p>
          )
        )}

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

function PlatformPicker({
  value,
  onChange,
}: {
  value: CommunityPlatform;
  onChange: (p: CommunityPlatform) => void;
}) {
  const { open, toggle, close, wrapRef, triggerRef, panelId } = usePopover();
  const Icon = COMMUNITY_ICON[value];
  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`Platform: ${COMMUNITY_PLATFORM_NAME[value]}`}
        onClick={toggle}
        className="inline-flex min-h-11 w-full items-center gap-2 rounded-control border border-line bg-surface px-3 text-body-sm hover:bg-soft sm:w-auto md:min-h-10"
      >
        <Icon size={16} />
        <span className="flex-1 text-left">{COMMUNITY_PLATFORM_NAME[value]}</span>
        <ChevronDown size={16} className="text-muted" aria-hidden="true" />
      </button>
      {open && (
        <ul
          id={panelId}
          role="listbox"
          aria-label="Platform"
          className="absolute top-full left-0 z-40 mt-1 min-w-44 rounded-card border border-line bg-surface p-1 shadow-xl"
        >
          {COMMUNITY_PLATFORMS.map((p) => {
            const PIcon = COMMUNITY_ICON[p];
            return (
              <li key={p} role="option" aria-selected={p === value}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(p);
                    close();
                  }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-control px-3 text-left text-body-sm hover:bg-bg md:min-h-9"
                >
                  <PIcon size={16} />
                  <span className="flex-1">{COMMUNITY_PLATFORM_NAME[p]}</span>
                  {p === value && <Check size={16} aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
