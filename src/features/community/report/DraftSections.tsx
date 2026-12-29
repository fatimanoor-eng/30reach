import { ArrowDown, ArrowUp, Check, Link2, Plus, Star, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { themeProblem } from "../../../../supabase/functions/_shared/report-logic";
import type { Theme } from "../../../../supabase/functions/_shared/report-logic";
import { BlipIdle, BlipThinking } from "../../../components/blip/BlipPoses";
import { Button } from "../../../components/Button";
import { NativeSelect } from "../../../components/NativeSelect";
import { useToast } from "../../../components/toast-context";
import { useSetPostHighlight } from "../community-api";
import { LOG_ICON } from "./LogWorkDialog";
import { ReportSection } from "./ProofOfWork";
import { removeShots, uploadShot, useShotUrls, useUpdateLog } from "./report-api";
import {
  type CheckItem,
  type DraftData,
  type HighlightItem,
  IDEA_MAX,
  MAX_HIGHLIGHTS,
  MAX_IDEAS,
  moveHighlight,
  NEXT_MAX,
  SECTION,
} from "./report-data";
import { ShotField } from "./ShotField";

const OUTCOME_MAX = 300;
const statusOf = (c: CheckItem | undefined) =>
  c ? { text: c.status, done: c.state === "done" } : undefined;

// ───────────────────────────────────────────── 2 · Highlights

function HighlightCard({
  item,
  index,
  count,
  clientId,
  shotUrl,
  onMove,
}: {
  item: HighlightItem;
  index: number;
  count: number;
  clientId: string;
  shotUrl: string | null;
  onMove: (by: -1 | 1) => void;
}) {
  const id = useId();
  const toast = useToast();
  const setPost = useSetPostHighlight();
  const updateLog = useUpdateLog();
  const [outcome, setOutcome] = useState(item.outcome ?? "");
  const [busy, setBusy] = useState(false);
  // Saved elsewhere (or by this card): show the stored text. Adjusted while rendering, not in an effect.
  const [shownFor, setShownFor] = useState(item.outcome);
  if (shownFor !== item.outcome) {
    setShownFor(item.outcome);
    setOutcome(item.outcome ?? "");
  }
  const Icon = LOG_ICON[item.platform];
  const out = index >= MAX_HIGHLIGHTS;

  async function save(patch: { outcome?: string | null; shot?: string | null }) {
    const nextOutcome = patch.outcome !== undefined ? patch.outcome : item.outcome;
    const nextShot = patch.shot !== undefined ? patch.shot : item.shot;
    try {
      if (item.kind === "post") {
        await setPost.mutateAsync({ id: item.id, outcome: nextOutcome, shotPath: nextShot });
      } else {
        await updateLog.mutateAsync({
          id: item.id,
          patch: { outcome: nextOutcome, shot_path: nextShot },
        });
      }
    } catch {
      toast.show({ title: "Couldn’t save that. Try again.", pose: "error" });
      throw new Error("save_failed");
    }
  }

  async function addShot(file: File) {
    setBusy(true);
    try {
      const path = await uploadShot(
        clientId,
        item.kind === "post" ? "posts" : "logs",
        item.id,
        file,
      );
      try {
        await save({ shot: path });
        await removeShots([item.shot]);
      } catch {
        await removeShots([path]);
      }
    } catch {
      toast.show({ title: "Couldn’t add that screenshot. Try another image.", pose: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function removeShot() {
    setBusy(true);
    try {
      await save({ shot: null });
      await removeShots([item.shot]);
    } catch {
      /* toast shown */
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      data-shot-scope
      data-testid="highlight"
      className={`flex flex-col gap-4 rounded-tile border border-line p-4 md:flex-row ${out ? "opacity-60" : ""}`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex items-center gap-2">
          <Icon size={16} aria-hidden="true" className="shrink-0" />
          <h3 className="min-w-0 truncate text-body-sm font-medium">{item.where}</h3>
          <div className="ml-auto flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => onMove(-1)}
              disabled={index === 0}
              aria-label={`Move ${item.where} up`}
              className="inline-flex size-11 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink disabled:opacity-30 md:size-9"
            >
              <ArrowUp size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onMove(1)}
              disabled={index === count - 1}
              aria-label={`Move ${item.where} down`}
              className="inline-flex size-11 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink disabled:opacity-30 md:size-9"
            >
              <ArrowDown size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        {item.quote && (
          <blockquote className="line-clamp-3 border-l-2 border-line pl-3 text-body-sm text-muted">
            {item.quote}
          </blockquote>
        )}
        <div className="flex flex-col gap-1">
          <p className="text-small font-medium text-muted">
            {item.kind === "post" ? "Our reply" : "What we did"}
          </p>
          <p className="line-clamp-4 text-body-sm">{item.reply || "(No reply text saved)"}</p>
        </div>
        {item.url && (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 max-w-full min-w-0 items-center gap-1.5 self-start text-small text-muted-strong hover:text-ink md:min-h-0"
          >
            <Link2 size={14} aria-hidden="true" />
            <span className="truncate">{item.url.replace(/^https:\/\//, "")}</span>
          </a>
        )}
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-outcome`} className="text-body-sm font-medium">
            What happened
          </label>
          <input
            id={`${id}-outcome`}
            value={outcome}
            maxLength={OUTCOME_MAX}
            onChange={(e) => setOutcome(e.target.value)}
            onBlur={() => {
              const v = outcome.trim() || null;
              if (v !== (item.outcome ?? null)) void save({ outcome: v }).catch(() => {});
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            placeholder="e.g. They replied and booked a consultation, or 23 upvotes"
            className={`min-h-11 w-full rounded-control border bg-surface px-3 text-body-sm outline-none placeholder:text-muted focus:border-ink ${outcome.trim() ? "border-line" : "border-ink"}`}
          />
        </div>
        {out && (
          <p className="text-small text-muted">
            Only the first {MAX_HIGHLIGHTS} go in the report. Move this up to use it.
          </p>
        )}
      </div>
      <div className="md:w-40">
        <ShotField
          url={shotUrl}
          onFile={(f) => void addShot(f)}
          onRemove={() => void removeShot()}
          busy={busy}
          compact
        />
      </div>
    </li>
  );
}

export function HighlightsSection({
  items,
  clientId,
  draft,
  onDraft,
  check,
}: {
  items: HighlightItem[];
  clientId: string;
  draft: DraftData;
  onDraft: (d: DraftData) => void;
  check?: CheckItem;
}) {
  const shots = useShotUrls(items.map((h) => h.shot).filter((p): p is string => !!p));
  return (
    <ReportSection
      n={2}
      title={SECTION.highlights}
      heading="Our best conversations and what came of them"
      status={statusOf(check)}
      badge={
        <span className="rounded-full bg-soft px-2.5 py-1 text-small text-muted-strong">
          {Math.min(items.length, MAX_HIGHLIGHTS)} of {MAX_HIGHLIGHTS}
        </span>
      }
    >
      {items.length === 0 ? (
        <div className="flex items-start gap-3 rounded-tile bg-soft/50 px-4 py-3.5">
          <Star size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
          <p className="text-body-sm text-muted">
            Star your best replies and they show up here. In Community, open a post you replied to
            and star it, or star work when you log it. Then add what happened and a screenshot.
          </p>
        </div>
      ) : (
        <ol className="flex flex-col gap-3">
          {items.map((h, i) => (
            <HighlightCard
              key={h.key}
              item={h}
              index={i}
              count={items.length}
              clientId={clientId}
              shotUrl={h.shot ? (shots.data?.get(h.shot) ?? null) : null}
              onMove={(by) => onDraft({ ...draft, order: moveHighlight(items, h.key, by) })}
            />
          ))}
        </ol>
      )}
    </ReportSection>
  );
}

// ───────────────────────────────────────────── 3 · What people asked about

function ThemeEditor({
  theme,
  onChange,
  onRemove,
  autoFocus,
}: {
  theme: Theme;
  onChange: (t: Theme) => void;
  onRemove: () => void;
  autoFocus?: boolean;
}) {
  const id = useId();
  const problem = themeProblem(theme.title) ?? themeProblem(theme.text);
  return (
    <li
      className="flex flex-col gap-2 rounded-tile border border-line p-3.5 focus-within:border-ink"
      data-testid="theme"
    >
      <div className="flex items-start gap-2">
        <label htmlFor={`${id}-t`} className="sr-only">
          Topic
        </label>
        <input
          id={`${id}-t`}
          value={theme.title}
          autoFocus={autoFocus}
          maxLength={80}
          onChange={(e) => onChange({ ...theme, title: e.target.value })}
          placeholder="Topic"
          className="min-h-11 min-w-0 flex-1 rounded-control bg-transparent px-1 text-body font-medium outline-none placeholder:text-muted focus:bg-soft/50 md:min-h-9"
        />
        {theme.count > 0 && (
          <span className="mt-2.5 shrink-0 text-small text-muted md:mt-2">
            {theme.count} {theme.count === 1 ? "post" : "posts"}
          </span>
        )}
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove “${theme.title || "topic"}”`}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink md:size-9"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <label htmlFor={`${id}-x`} className="sr-only">
        What people said
      </label>
      <textarea
        id={`${id}-x`}
        value={theme.text}
        maxLength={280}
        rows={2}
        onChange={(e) => onChange({ ...theme, text: e.target.value })}
        placeholder="What people said, in a sentence or two"
        className="field-sizing-content min-h-11 w-full resize-none rounded-control bg-transparent px-1 py-1 text-body-sm text-muted-strong outline-none placeholder:text-muted focus:bg-soft/50"
      />
      {problem && (
        <p role="alert" className="text-small text-spark-text">
          This {problem}, so it can’t go in the report. Try rewording it.
        </p>
      )}
    </li>
  );
}

export function ThemesSection({
  draft,
  onDraft,
  canAsk,
  asking,
  askError,
  onAsk,
  check,
}: {
  draft: DraftData;
  onDraft: (d: DraftData) => void;
  /** Commented posts this week (Blip reads only those). */
  canAsk: boolean;
  asking: boolean;
  askError: string;
  onAsk: () => void;
  check?: CheckItem;
}) {
  const themes = draft.themes ?? [];
  const [added, setAdded] = useState<number | null>(null);
  const edit = (list: Theme[]) => onDraft({ ...draft, themes: list, themesChecked: true });
  const anyProblem = themes.some((t) => themeProblem(t.title) ?? themeProblem(t.text));
  return (
    <ReportSection
      n={3}
      title={SECTION.themes}
      heading="Common topics in this week’s conversations"
      status={statusOf(check)}
      badge={
        themes.length > 0 && !draft.themesChecked ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-soft px-2 py-1 text-small text-muted-strong">
            <BlipIdle still className="h-auto w-5" />
            Written by Blip. Change anything you like.
          </span>
        ) : undefined
      }
      action={
        canAsk ? (
          <Button
            variant="secondary"
            onClick={onAsk}
            disabled={asking}
            icon={asking ? <BlipThinking className="h-auto w-5" /> : undefined}
          >
            {asking ? "Blip’s reading…" : themes.length ? "Ask Blip again" : "Ask Blip"}
          </Button>
        ) : undefined
      }
    >
      {askError && (
        <p role="alert" className="text-small text-spark-text">
          {askError}
        </p>
      )}
      {themes.length === 0 ? (
        <p className="rounded-tile bg-soft/50 px-4 py-3.5 text-body-sm text-muted">
          {canAsk
            ? "Blip reads the posts you replied to this week and suggests what people asked about. You can change everything before you finalize."
            : "Topics come from the posts you replied to this week. Reply to posts in Community, or add a topic yourself."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {themes.map((t, i) => (
            <ThemeEditor
              key={i}
              theme={t}
              autoFocus={added === i}
              onChange={(next) => edit(themes.map((x, j) => (j === i ? next : x)))}
              onRemove={() => edit(themes.filter((_, j) => j !== i))}
            />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {themes.length < 6 && (
          <Button
            variant="secondary"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={() => {
              setAdded(themes.length);
              edit([...themes, { title: "", text: "", count: 0 }]);
            }}
          >
            Add a topic
          </Button>
        )}
        {themes.length > 0 && !draft.themesChecked && !anyProblem && (
          <Button
            variant="text"
            icon={<Check size={16} aria-hidden="true" />}
            onClick={() => onDraft({ ...draft, themesChecked: true })}
          >
            Looks good
          </Button>
        )}
      </div>
      <p className="text-small text-muted">
        Blip only reads the posts you replied to this week. Every topic is checked like a reply
        draft: no medical or health claims, no links, no names. The client sees nothing until you
        finalize.
      </p>
    </ReportSection>
  );
}

// ───────────────────────────────────────────── 4 · Ideas for next posts

export function OpportunitiesSection({
  rising,
  draft,
  onDraft,
  savedIdeas,
  check,
}: {
  rising: { query: string; growth: string }[];
  draft: DraftData;
  onDraft: (d: DraftData) => void;
  savedIdeas: string[];
  check?: CheckItem;
}) {
  const id = useId();
  const ideas = useMemo(() => draft.ideas ?? [], [draft.ideas]);
  const [text, setText] = useState("");
  const add = (idea: string) => {
    const v = idea.trim().slice(0, IDEA_MAX);
    if (!v || ideas.length >= MAX_IDEAS || ideas.some((i) => i.toLowerCase() === v.toLowerCase()))
      return;
    onDraft({ ...draft, ideas: [...ideas, v] });
  };
  const offer = useMemo(
    () =>
      savedIdeas
        .filter((s) => !ideas.some((i) => i.toLowerCase() === s.toLowerCase()))
        .slice(0, 20),
    [savedIdeas, ideas],
  );
  return (
    <ReportSection
      n={4}
      title={SECTION.ideas}
      heading="Based on what people searched for and asked"
      status={statusOf(check)}
    >
      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-2.5">
          <h3 className="text-small font-medium text-muted">Searches on the rise</h3>
          {rising.length === 0 ? (
            <p className="text-body-sm text-muted">
              No search trends yet this week. In Community, check rising searches for your watchlist
              (5 credits). They stay here for 7 days.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {rising.map((r) => (
                <li
                  key={r.query}
                  className="flex items-center gap-3 rounded-tile bg-soft/50 px-3 py-2.5 text-body-sm"
                >
                  <span className="min-w-0 flex-1 truncate">{r.query}</span>
                  <span className="shrink-0 font-medium text-fresh">{r.growth}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-small text-muted">Saved with the report when you finalize it.</p>
        </div>
        <div className="flex flex-col gap-2.5">
          <h3 className="text-small font-medium text-muted">Post ideas</h3>
          {ideas.length > 0 && (
            <ul className="flex flex-col gap-2">
              {ideas.map((idea, i) => (
                <li
                  key={idea}
                  className="flex items-center gap-2 rounded-tile border border-line py-1 pr-1 pl-3 text-body-sm"
                >
                  <span className="min-w-0 flex-1">{idea}</span>
                  <button
                    type="button"
                    onClick={() => onDraft({ ...draft, ideas: ideas.filter((_, j) => j !== i) })}
                    aria-label={`Remove “${idea}”`}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink md:size-9"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {ideas.length < MAX_IDEAS && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                add(text);
                setText("");
              }}
            >
              <label htmlFor={`${id}-idea`} className="sr-only">
                A post idea
              </label>
              <input
                id={`${id}-idea`}
                value={text}
                maxLength={IDEA_MAX}
                onChange={(e) => setText(e.target.value)}
                placeholder="e.g. How many fittings does a custom gown need?"
                className="min-h-11 min-w-0 flex-1 rounded-control border border-line bg-surface px-3 text-body-sm outline-none placeholder:text-muted focus:border-ink"
              />
              <Button variant="secondary" type="submit" disabled={!text.trim()}>
                Add
              </Button>
            </form>
          )}
          {ideas.length < MAX_IDEAS && offer.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-saved`} className="text-small text-muted">
                Or pick from saved ideas
              </label>
              <NativeSelect
                id={`${id}-saved`}
                value=""
                onChange={(e) => add(e.target.value)}
                className="min-h-11 rounded-control border border-line bg-surface px-3 text-body-sm"
              >
                <option value="">Choose a saved idea…</option>
                {offer.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
        </div>
      </div>
    </ReportSection>
  );
}

// ───────────────────────────────────────────── 5 · Next week’s focus

export function NextWeekSection({
  draft,
  onDraft,
  check,
}: {
  draft: DraftData;
  onDraft: (d: DraftData) => void;
  check?: CheckItem;
}) {
  const id = useId();
  return (
    <ReportSection
      n={5}
      title={SECTION.next}
      heading="What we’ll work on next week"
      status={statusOf(check)}
    >
      <label htmlFor={id} className="sr-only">
        {SECTION.next}
      </label>
      <textarea
        id={id}
        value={draft.next ?? ""}
        maxLength={NEXT_MAX}
        rows={4}
        onChange={(e) => onDraft({ ...draft, next: e.target.value })}
        placeholder={
          "• Join 30+ conversations\n• Post the explainer people asked for\n• Follow up with the two people who asked"
        }
        className="field-sizing-content min-h-28 w-full resize-none rounded-tile border border-line bg-surface px-3.5 py-3 text-body-sm outline-none placeholder:text-muted focus:border-ink"
      />
      <p className="text-small text-muted">
        2 or 3 lines work best, one point per line. It’s the last thing the client reads.
      </p>
    </ReportSection>
  );
}
