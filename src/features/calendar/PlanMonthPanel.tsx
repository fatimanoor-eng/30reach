import { WaitCountdown } from "../../components/WaitCountdown";
import { useSecondsLeft } from "../../components/useSecondsLeft";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Checkbox } from "../../components/Checkbox";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { BlipError, BlipIdle, BlipScanning } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { Drawer } from "../../components/Drawer";
import { useToast } from "../../components/toast-context";
import {
  AI_COPY,
  AiError,
  type MonthPlan,
  planMonth,
  type PlanSuggestion,
} from "../../lib/ai/ai-api";
import { addAiIdeaOnce, PlanError, planIdea } from "../ideas/ideas-api";
import { plannedLabel } from "../ideas/idea-rules";
import { formatName, PLATFORM_BAR, PLATFORM_SHORT } from "./calendar-ui";
import { shortDay } from "./format";
import {
  customRangeProblem,
  factChips,
  ideaFromSuggestion,
  PLAN_BATCH,
  PLAN_LINE_MS,
  PLAN_MAX_IDEAS,
  PLAN_MIN_IDEAS,
  planBatches,
  planEvents,
  planLabelFor,
  planLoadingLines,
  type PlanRange,
  type PlanRangeKind,
  planRange,
  rangeDays,
  rangeName,
  suggestedPlanCount,
} from "./plan-month";
import { todayIso } from "./events/dates";
import { usePullPosts, useSavedPulls } from "../overview/useOverviewData";
import { useClientPlatforms } from "./platform-options";

/** "2.5 times" / "once". */
const formatPerWeek = (n: number) =>
  n < 1.25 ? "once" : `${Math.round(n * 2) / 2} times`.replace(".0 ", " ");
import { useEventRules } from "./useEventRules";
import { useHolidays } from "./useHolidays";
import { useClient, useClientPath } from "../../lib/useClient";

/** Waits Groq's per-minute limit out between batches (at most this long). */
const BATCH_WAIT_MAX_S = 75;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 10 Plan (audit 1 Dec, Batch 5: "Plan for" a range): Blip suggests dated post ideas with reasons for
 * the next 30 days (default), the rest of this month, next month, or a custom range of up to 6 weeks.
 * The team picks how many (3–30, suggested from competitors' rhythm and the range's length); more than
 * 15 come in two batches, one after the other, waiting out Groq's per-minute limit in between. The team
 * ticks some and either adds them to the IDEA BOARD (kind 'ai'), or, by pressing "Add to calendar as
 * Ideas", plans them on Blip's suggested days as Idea cards (origin 'ai', via the board + plan_idea, so
 * each keeps its idea). AI ideas only reach the calendar by a person's explicit action (CLAUDE.md rule 6).
 * Drawer from 768 px (600 px wide), full screen on phones. Kept for the session; "Regenerate" asks again.
 */
export function PlanMonthPanel({
  open,
  onClose,
  clientId,
  range,
  onRangeChange,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string;
  /** What to plan (the Calendar keeps it, so its button says the same: "Plan the next 30 days"). */
  range: PlanRange;
  onRangeChange: (r: PlanRange) => void;
}) {
  const [round, setRound] = useState(0);
  const today = todayIso();
  const period = rangeName(range);
  // Events need the range's years' holidays first (or the knowledge that they failed: plan without them).
  const years = [...new Set([Number(range.from.slice(0, 4)), Number(range.to.slice(0, 4))])];
  const holidays = useHolidays(years);
  const rules = useEventRules();
  const eventsReady = years.every(
    (y) => holidays.byYear.has(y) || holidays.failedYears.includes(y),
  );
  // How many ideas: starts on a count from competitors' rhythm × the range's length; 3–30.
  const platforms = useClientPlatforms();
  const client = useClient();
  const clientName = client.data?.short_name?.trim() || client.data?.name || "the client";
  const saved = useSavedPulls();
  const posts = usePullPosts(saved.data?.latest?.id);
  const postsSettled = !!posts.data || posts.isError || (saved.isFetched && !saved.data?.latest);
  const suggestion = suggestedPlanCount(posts.data ?? [], platforms, 30, rangeDays(range));
  const [chosen, setChosen] = useState<number | null>(null);
  const count = chosen ?? suggestion.count;
  // "Writing ideas 16–30…" while a second batch is on its way (or waiting for Groq).
  const [progress, setProgress] = useState<string | null>(null);
  // Groq's per-minute limit between batches (3 Dec): the countdown until the rest is written.
  const [planWait, setPlanWait] = useState<{ until: number; total: number } | null>(null);
  const plan = useQuery({
    queryKey: ["plan-month", clientId, range.from, range.to, round, count, platforms.join(",")],
    enabled: open && eventsReady && postsSettled,
    queryFn: async (): Promise<MonthPlan & { partial: boolean }> => {
      const batches = planBatches(range, count);
      const all: MonthPlan[] = [];
      for (const [k, b] of batches.entries()) {
        const avoid = all.flatMap((p) => p.ideas.map((i) => i.title));
        const call = () =>
          planMonth(clientId, b, planEvents(b, holidays.byYear, rules), {
            count: b.count,
            platforms,
            avoid,
          });
        if (k > 0) setProgress(`Writing ideas ${all[0].ideas.length + 1}–${count}…`);
        try {
          all.push(await call());
        } catch (err) {
          // A later batch hit Groq's per-minute limit: wait it out once, then try again.
          const minute =
            k > 0 &&
            err instanceof AiError &&
            err.kind === "rate_limited" &&
            err.scope === "minute";
          if (!minute) {
            if (k === 0) throw err;
            break; // keep what the first batch found
          }
          const wait = Math.min(BATCH_WAIT_MAX_S, err.retryAfter ?? 60);
          setProgress("Waiting for Groq, then writing the rest…");
          setPlanWait({ until: Date.now() + wait * 1000, total: wait });
          await sleep(wait * 1000);
          setPlanWait(null);
          setProgress(`Writing ideas ${all[0].ideas.length + 1}–${count}…`);
          try {
            all.push(await call());
          } catch {
            break;
          }
        }
      }
      setProgress(null);
      setPlanWait(null);
      return {
        from: range.from,
        to: range.to,
        ideas: all.flatMap((p) => p.ideas).sort((a, b) => a.date.localeCompare(b.date)),
        facts: { ...all[0].facts, events: planEvents(range, holidays.byYear, rules).length },
        partial: all.length < batches.length,
      };
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
  });

  // Ticked suggestions, by index. Everything starts ticked; a new round starts again.
  const [unticked, setUnticked] = useState<{ round: number; set: Set<number> }>({
    round,
    set: new Set(),
  });
  const off = unticked.round === round ? unticked.set : new Set<number>();
  const ideas = plan.data?.ideas ?? [];
  const picked = ideas.filter((_, i) => !off.has(i));
  const toggle = (i: number) => {
    const next = new Set(off);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setUnticked({ round, set: next });
  };

  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const path = useClientPath();
  const [saving, setSaving] = useState<"board" | "calendar" | null>(null);
  // 3 Dec: what's already on the board / calendar this round (by index), so pressing twice, a retry after
  // a failure or Add all after one row never adds a second copy. The loops work on a local copy.
  type Done = { ideaId: string; planned?: string };
  const [doneState, setDoneState] = useState<{ round: number; map: Record<number, Done> }>({
    round,
    map: {},
  });
  const done = doneState.round === round ? doneState.map : {};
  const mark = (local: Record<number, Done>, i: number, v: Done) => {
    local[i] = { ...local[i], ...v };
    setDoneState((d) => {
      const base = d.round === round ? d.map : {};
      return { round, map: { ...base, [i]: { ...base[i], ...v } } };
    });
  };
  const inFlight = useRef(new Set<number>());
  const [adding, setAdding] = useState<number | null>(null);
  /** The suggestion on the board (once): its idea id, and whether it was there already. */
  const ensureIdea = async (local: Record<number, Done>, i: number) => {
    const had = local[i];
    if (had) return { ideaId: had.ideaId, existed: true };
    const r = await addAiIdeaOnce(clientId, ideaFromSuggestion(ideas[i]));
    mark(local, i, { ideaId: r.id });
    return { ideaId: r.id, existed: r.existed };
  };
  const pickedIdx = ideas.map((_, i) => i).filter((i) => !off.has(i));
  const [saveError, setSaveError] = useState<"board" | "calendar" | null>(null);

  async function save() {
    setSaving("board");
    setSaveError(null);
    let added = 0;
    let there = 0;
    const local = { ...done };
    try {
      for (const i of pickedIdx) {
        const r = await ensureIdea(local, i);
        if (r.existed) there++;
        else added++;
      }
    } catch {
      setSaveError("board");
    }
    setSaving(null);
    if (added) void queryClient.invalidateQueries({ queryKey: ["ideas"] });
    if (added + there < pickedIdx.length) return; // stay open: the error says what happened
    onClose();
    toast.show({
      title: `Added ${added} ${added === 1 ? "idea" : "ideas"} to the board 💡`,
      detail: there
        ? `${there} ${there === 1 ? "was" : "were"} there already. Nothing is scheduled until you plan it.`
        : "Nothing is scheduled until you plan it.",
      pose: "success",
      action: { label: "Open", onClick: () => navigate(path("/ideas?tab=ai")) },
    });
  }

  /** One suggestion → the board (its own Add, 3 Dec). */
  async function addOne(i: number) {
    if (inFlight.current.has(i)) return; // a double click
    inFlight.current.add(i);
    setAdding(i);
    try {
      await ensureIdea({ ...done }, i);
      void queryClient.invalidateQueries({ queryKey: ["ideas"] });
    } catch {
      setSaveError("board");
    } finally {
      inFlight.current.delete(i);
      setAdding(null);
    }
  }

  /** Each ticked idea → the board, then plan_idea on its suggested day (an Idea card, origin 'ai'). */
  async function planAll() {
    setSaving("calendar");
    setSaveError(null);
    const planned: { id: string; date: string }[] = [];
    let touched = false;
    const local = { ...done };
    try {
      for (const i of pickedIdx) {
        const s = ideas[i];
        const had = local[i];
        if (had?.planned) {
          planned.push({ id: had.ideaId, date: had.planned });
          continue;
        }
        const { ideaId } = await ensureIdea(local, i);
        touched = true;
        try {
          planned.push(
            await planIdea({
              ideaId,
              date: s.date,
              platform: s.platform,
              format: s.format,
              title: s.title,
            }),
          );
        } catch (e) {
          // Planned already (pressed twice, or a retry): it's on the calendar; never a second card.
          if (!(e instanceof PlanError && e.reason === "already-planned")) throw e;
          planned.push({ id: ideaId, date: s.date });
        }
        mark(local, i, { ideaId, planned: s.date });
      }
    } catch {
      setSaveError("calendar");
    }
    setSaving(null);
    if (touched) {
      void queryClient.invalidateQueries({ queryKey: ["ideas"] });
      void queryClient.invalidateQueries({ queryKey: ["calendar_cards"] });
    }
    if (planned.length < pickedIdx.length) return; // stay open: the error says what happened
    onClose();
    const first = [...planned].sort((a, b) => a.date.localeCompare(b.date))[0];
    toast.show({
      title: `Planned ${planned.length} ${planned.length === 1 ? "idea" : "ideas"} as Idea cards`,
      detail: `On Blip’s suggested days, from ${plannedLabel(first.date)}. Move or edit them any time.`,
      pose: "success",
      action: { label: "Open", onClick: () => navigate(path(`/calendar?date=${first.date}`)) },
    });
  }

  const regenerate = () => {
    setSaveError(null);
    setRound((r) => r + 1);
  };
  const loading = !plan.data && !plan.isError;
  const error =
    plan.error instanceof AiError ? plan.error : plan.isError ? new AiError("failed") : null;

  const header = (
    <div className="flex flex-col gap-1.5">
      <p className="mono-label text-muted">{planLabelFor(range)}</p>
      <h2 className="text-heading md:text-heading-md">
        {plan.data
          ? `${ideas.length} ${ideas.length === 1 ? "idea" : "ideas"} for ${period}`
          : `Ideas for ${period}`}
      </h2>
    </div>
  );

  const busy = saving !== null;
  const footer = (
    <div className="flex flex-col gap-3">
      <p className="text-small text-muted">
        Add them to the idea board, or put them on the calendar as Idea cards on Blip’s days.
        Nothing is posted.
      </p>
      {/* Phones: the main action first, full width; then the two secondary ones side by side. */}
      <div className="grid grid-cols-2 gap-2.5 md:flex md:justify-end">
        <Button
          onClick={() => void save()}
          disabled={!plan.data || picked.length === 0 || busy}
          className="col-span-2 md:order-3"
        >
          {saving === "board"
            ? "Adding…"
            : picked.length === 0
              ? "Add to idea board"
              : `Add ${picked.length} to idea board`}
        </Button>
        <Button
          variant="secondary"
          onClick={regenerate}
          disabled={loading || busy}
          className="md:order-1"
        >
          Regenerate
        </Button>
        <Button
          variant="secondary"
          onClick={() => void planAll()}
          disabled={!plan.data || picked.length === 0 || busy}
          className="md:order-2"
        >
          {saving === "calendar" ? "Planning…" : "Add to calendar as Ideas"}
        </Button>
      </div>
    </div>
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={planLabelFor(range)}
      header={header}
      footer={footer}
      backLabel="Calendar"
      wide
    >
      <div className="flex flex-col gap-4.5" aria-live="polite" aria-busy={loading}>
        <PlanForPicker
          range={range}
          today={today}
          disabled={busy}
          onChange={(r) => {
            setSaveError(null);
            setChosen(null); // the suggestion follows the new range's length
            onRangeChange(r);
          }}
        />
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p id="plan-count-label" className="mono-label text-muted">
              How many ideas
            </p>
            <CountStepper
              value={count}
              disabled={busy}
              onChange={(n) => {
                setSaveError(null);
                setChosen(n);
              }}
            />
          </div>
          <p className="text-small text-muted">
            {suggestion.perWeek > 0
              ? `Suggested ${suggestion.count}: competitors post about ${formatPerWeek(suggestion.perWeek)} a week on your platforms, over ${rangeDays(range)} days. Spread across ${platforms.length === 1 ? "your platform" : `your ${platforms.length} platforms`} by how often they post on each.`
              : `Spread across ${platforms.length === 1 ? "your platform" : `your ${platforms.length} platforms`}.`}
            {count > PLAN_BATCH &&
              " Over 15, Blip writes them in two batches, about a minute apart (Groq’s per-minute limit)."}
          </p>
        </div>
        {plan.data && (
          <div className="flex flex-col gap-2 rounded-tile bg-bg px-3.5 py-3">
            <p className="mono-label text-muted">30reach looked at</p>
            <ul className="flex flex-wrap gap-1.5">
              {factChips(plan.data.facts, period, clientName).map((c) => (
                <li key={c} className="rounded-full bg-surface px-2.5 py-1 font-mono text-label">
                  {c}
                </li>
              ))}
            </ul>
          </div>
        )}

        {loading && (
          <PlanLoading
            period={period}
            progress={progress}
            wait={planWait}
            hasPull={!!saved.data?.latest || !saved.isFetched}
          />
        )}
        {plan.data?.partial && (
          <p role="status" className="text-small text-muted">
            Groq stopped me after {ideas.length} of {count}. Regenerate in a minute for the full
            set.
          </p>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-3 py-2">
            {error.kind === "no_pull" ? (
              <BlipIdle className="h-14 w-auto shrink-0" />
            ) : (
              <BlipError className="h-14 w-auto shrink-0" />
            )}
            <div className="flex flex-col items-start gap-1 pt-2">
              <p className="text-body-sm">
                {error.kind === "rate_limited"
                  ? error.message
                  : error.kind === "no_pull"
                    ? AI_COPY.noPull
                    : AI_COPY.failed}
              </p>
              {error.kind !== "no_pull" && (
                <button
                  type="button"
                  onClick={regenerate}
                  className="min-h-11 text-small font-medium text-blue hover:underline md:min-h-0"
                >
                  Try again
                </button>
              )}
            </div>
          </div>
        )}

        {plan.data && (
          <ul className="overflow-hidden rounded-tile border border-line">
            {ideas.map((s, i) => (
              <Suggestion
                key={`${round}-${i}`}
                s={s}
                checked={!off.has(i)}
                onToggle={() => toggle(i)}
                added={done[i]}
                onAdd={() => void addOne(i)}
                onOpen={(id) => navigate(path(`/ideas?idea=${id}`))}
                disabled={busy || adding === i}
              />
            ))}
          </ul>
        )}

        {saveError === "board" && (
          <p role="alert" className="text-small text-spark">
            Couldn’t add all of them. The ones that were added are on the idea board; try again for
            the rest.
          </p>
        )}
        {saveError === "calendar" && (
          <p role="alert" className="text-small text-spark">
            Couldn’t plan all of them. Planned ones are on the calendar; any others are on the idea
            board, ready to plan.
          </p>
        )}
      </div>
    </Drawer>
  );
}

/** Blip/Scanning (static for now, animated in Slice 13) with lines that take turns. */
function PlanLoading({
  period,
  progress,
  wait,
  hasPull,
}: {
  period: string;
  progress: string | null;
  wait: { until: number; total: number } | null;
  hasPull: boolean;
}) {
  const lines = planLoadingLines(period, hasPull);
  const left = useSecondsLeft(wait?.until);
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setI((n) => (n + 1) % lines.length), PLAN_LINE_MS);
    return () => window.clearInterval(t);
  }, [lines.length]);
  return (
    <div className="flex items-center gap-3 py-2">
      <BlipScanning className="h-14 w-auto shrink-0" />
      <p className="text-body-sm text-muted" data-testid="plan-loading-line">
        {progress ?? lines[i]}
        {wait && left !== null && (
          <>
            {" "}
            <WaitCountdown seconds={left} total={wait.total} className="align-middle" />
          </>
        )}
      </p>
    </div>
  );
}

function Suggestion({
  s,
  checked,
  onToggle,
  added,
  onAdd,
  onOpen,
  disabled,
}: {
  s: PlanSuggestion;
  checked: boolean;
  onToggle: () => void;
  /** On the board already (and planned, with its day). */
  added?: { ideaId: string; planned?: string };
  onAdd: () => void;
  onOpen: (ideaId: string) => void;
  disabled: boolean;
}) {
  const meta = [shortDay(s.date), PLATFORM_SHORT[s.platform], formatName(s.platform, s.format)]
    .join("  ·  ")
    .toUpperCase();
  return (
    <li className="flex items-start border-t border-line first:border-t-0 hover:bg-bg">
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-3 pl-3.5">
        <Checkbox checked={checked} onChange={onToggle} className="mt-0.5" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-3 w-0.75 shrink-0 ${PLATFORM_BAR[s.platform]}`}
            />
            <span className="mono-label whitespace-pre text-muted">{meta}</span>
          </span>
          <span className="text-body font-medium">{s.title}</span>
          <span className="text-small text-muted">Why: {s.reason}</span>
        </span>
      </label>
      {/* 3 Dec: each idea its own Add (the buttons below add all the ticked ones). */}
      <span className="shrink-0 px-3.5 py-2">
        {added ? (
          <button
            type="button"
            onClick={() => onOpen(added.ideaId)}
            className="inline-flex min-h-11 items-center text-small font-medium text-fresh hover:underline md:min-h-8"
          >
            {added.planned ? "Planned" : "Added"} · Open
          </button>
        ) : (
          <button
            type="button"
            onClick={onAdd}
            disabled={disabled}
            aria-label={`Add to idea board: ${s.title}`}
            className="inline-flex min-h-11 min-w-11 items-center justify-center text-small font-medium text-blue hover:underline disabled:opacity-60 md:min-h-8"
          >
            Add
          </button>
        )}
      </span>
    </li>
  );
}

const PRESETS: { kind: Exclude<PlanRangeKind, "custom">; label: (today: string) => string }[] = [
  { kind: "next30", label: () => "Next 30 days" },
  { kind: "restOfMonth", label: () => "Rest of this month" },
  { kind: "nextMonth", label: () => "Next month" },
];

/** "Plan for" (Batch 5): three presets and Custom (two dates, up to 6 weeks). */
function PlanForPicker({
  range,
  today,
  disabled,
  onChange,
}: {
  range: PlanRange;
  today: string;
  disabled: boolean;
  onChange: (r: PlanRange) => void;
}) {
  const [custom, setCustom] = useState({ from: range.from, to: range.to });
  const problem =
    range.kind === "custom" ? customRangeProblem(custom.from, custom.to, today) : null;
  const pill = (on: boolean) =>
    `min-h-11 rounded-full border px-3.5 text-body-sm transition-colors md:min-h-9 ${
      on ? "border-ink bg-ink text-white" : "border-line bg-surface hover:border-ink"
    }`;
  const setDates = (next: { from: string; to: string }) => {
    setCustom(next);
    if (!customRangeProblem(next.from, next.to, today)) onChange({ kind: "custom", ...next });
  };
  return (
    <div className="flex flex-col gap-2">
      <p id="plan-for-label" className="mono-label text-muted">
        Plan for
      </p>
      <div role="radiogroup" aria-labelledby="plan-for-label" className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.kind}
            type="button"
            role="radio"
            aria-checked={range.kind === p.kind}
            disabled={disabled}
            onClick={() => onChange(planRange(p.kind, today))}
            className={pill(range.kind === p.kind)}
          >
            {p.label(today)}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={range.kind === "custom"}
          disabled={disabled}
          onClick={() => {
            const next = { from: range.from, to: range.to };
            setCustom(next);
            onChange({ kind: "custom", ...next });
          }}
          className={pill(range.kind === "custom")}
        >
          Custom
        </button>
      </div>
      {range.kind === "custom" && (
        <div className="flex flex-wrap items-end gap-3">
          {(["from", "to"] as const).map((k) => (
            <label key={k} className="flex flex-col gap-1">
              <span className="text-small text-muted">{k === "from" ? "From" : "To"}</span>
              <input
                type="date"
                value={custom[k]}
                min={today}
                disabled={disabled}
                onChange={(e) => setDates({ ...custom, [k]: e.target.value })}
                className="min-h-11 rounded-control border border-line bg-surface px-3 text-body-sm outline-none focus:border-ink md:min-h-9"
              />
            </label>
          ))}
          {problem && (
            <p role="alert" className="pb-2 text-small text-spark">
              {problem}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * How many ideas, 3–30. Taps update the number at once; Blip is asked only once it has stayed the same
 * for a moment (each count is a Groq call).
 */
function CountStepper({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setDraft(value);
  }
  useEffect(() => {
    if (draft === value) return;
    const t = window.setTimeout(() => onChange(draft), 900);
    return () => window.clearTimeout(t);
  }, [draft, value, onChange]);
  const clamp = (n: number) => Math.min(PLAN_MAX_IDEAS, Math.max(PLAN_MIN_IDEAS, n));
  const step = (d: number) => setDraft((n) => clamp(n + d));
  const btn =
    "inline-flex size-11 items-center justify-center rounded-full border border-line bg-surface text-body hover:border-ink disabled:opacity-40 md:size-9";
  return (
    <div className="flex items-center gap-2" role="group" aria-labelledby="plan-count-label">
      <button
        type="button"
        onClick={() => step(-1)}
        disabled={disabled || draft <= PLAN_MIN_IDEAS}
        aria-label="Fewer ideas"
        className={btn}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={PLAN_MIN_IDEAS}
        max={PLAN_MAX_IDEAS}
        value={draft}
        disabled={disabled}
        aria-label="Number of ideas"
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && e.target.value !== "") setDraft(clamp(Math.round(n)));
        }}
        className="h-11 w-14 rounded-control border border-line bg-surface text-center text-body tabular-nums outline-none focus:border-ink md:h-9"
      />
      <button
        type="button"
        onClick={() => step(1)}
        disabled={disabled || draft >= PLAN_MAX_IDEAS}
        aria-label="More ideas"
        className={btn}
      >
        +
      </button>
    </div>
  );
}
