import { Globe, Star } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import {
  FacebookIcon,
  InstagramIcon,
  RedditIcon,
  TikTokIcon,
  XIcon,
} from "../../../components/icons/BrandIcons";
import { NativeSelect } from "../../../components/NativeSelect";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { useToast } from "../../../components/toast-context";
import { isFinalizedError, logErrorText, useShotUrls, useSaveLog } from "./report-api";
import {
  checkUrl,
  type CommunityLog,
  dayKey,
  LOG_KINDS,
  LOG_PLATFORMS,
  type LogDraft,
  logDayOptions,
  type LogPlatform,
  logProblem,
  parseDuration,
  PLATFORM_LABEL,
  splitDuration,
  WHAT_MAX,
} from "./report-rules";
import { ShotField } from "./ShotField";
import { DurationField } from "./TimeFields";
import { FINALIZED_TIME, inFinalWeek, useFinalWeeks } from "./time-lock";

export const LOG_ICON: Record<LogPlatform, typeof InstagramIcon> = {
  instagram: InstagramIcon,
  tiktok: TikTokIcon,
  reddit: RedditIcon,
  x: XIcon,
  facebook: FacebookIcon,
  other: Globe as unknown as typeof InstagramIcon,
};

const blank = (now: Date): LogDraft => ({
  what: "",
  kind: "comment",
  platform: "instagram",
  url: "",
  doneOn: dayKey(now),
  highlight: false,
  hours: "",
  mins: "",
});

/** The star row (25a panel, 25b dialog): "Highlight in this week's report". */
export function StarToggle({
  on,
  onChange,
  hint,
  disabled = false,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`flex min-h-11 w-full items-center gap-3 rounded-tile px-3.5 py-2.5 text-left disabled:opacity-40 ${on ? "bg-tint-you" : "border border-line bg-surface hover:bg-soft"}`}
    >
      <Star
        size={20}
        aria-hidden="true"
        className={on ? "fill-flash text-ink" : "text-muted"}
        strokeWidth={2}
      />
      <span className="flex min-w-0 flex-col">
        <span className="text-body-sm font-medium">Highlight in this week’s report</span>
        <span className="text-small text-muted-strong">{hint}</span>
      </span>
    </button>
  );
}

/**
 * "+ Log" (Figma 25b, M25): work done outside the app — a DM, a post in a group, a comment found elsewhere. What,
 * type, platform, link (optional), when, a screenshot (paste ⌘V / drop / browse) and the star. Also edits a log.
 */
export function LogWorkDialog({
  open,
  onClose,
  log,
}: {
  open: boolean;
  onClose: () => void;
  /** Edit this log; a new one otherwise. */
  log?: CommunityLog | null;
}) {
  const now = useMemo(() => new Date(), []);
  const save = useSaveLog();
  const toast = useToast();
  const whatId = useId();
  const [draft, setDraft] = useState<LogDraft>(() => blank(now));
  const [shot, setShot] = useState<File | null | undefined>(undefined);

  const [tried, setTried] = useState(false);
  const saved = useShotUrls(log?.shot_path && shot === undefined ? [log.shot_path] : []);

  // Fresh each time it opens (adjusted while rendering, not in an effect).
  const [openFor, setOpenFor] = useState<CommunityLog | null | undefined>(undefined);
  const current = open ? (log ?? null) : undefined;
  if (openFor !== current) {
    setOpenFor(current);
    if (open)
      setDraft(
        log
          ? {
              what: log.what,
              kind: log.kind,
              platform: log.platform,
              url: log.url ?? "",
              doneOn: log.done_on,
              highlight: log.highlight,
              ...splitDuration(log.minutes),
            }
          : blank(new Date()),
      );
    setShot(undefined);
    setTried(false);
  }

  const shotPreview = useMemo(() => (shot ? URL.createObjectURL(shot) : null), [shot]);
  useEffect(() => () => void (shotPreview && URL.revokeObjectURL(shotPreview)), [shotPreview]);

  const days = useMemo(() => {
    const list = logDayOptions(now);
    // An older log being edited keeps its day.
    return log && !list.some((d) => d.value === log.done_on)
      ? [...list, { value: log.done_on, label: log.done_on }]
      : list;
  }, [now, log]);
  // An older log being edited keeps its day, so only a day that isn't offered is a problem.
  const dayOk = days.some((d) => d.value === draft.doneOn);
  // Time in a finalized week can't be added or changed (the same rule as the database's trigger).
  const final = useFinalWeeks(open);
  const parsed = parseDuration(draft.hours ?? "", draft.mins ?? "");
  const newMinutes = "minutes" in parsed ? parsed.minutes : null;
  const oldMinutes = log?.minutes ?? null;
  const timeBlocked = !log
    ? newMinutes !== null && inFinalWeek(final, draft.doneOn)
    : (newMinutes !== oldMinutes || (oldMinutes !== null && draft.doneOn !== log.done_on)) &&
      (inFinalWeek(final, log.done_on) ||
        (newMinutes !== null && inFinalWeek(final, draft.doneOn)));
  const timeLocked = inFinalWeek(final, draft.doneOn) || (!!log && inFinalWeek(final, log.done_on));
  const problem =
    logProblem({ ...draft, doneOn: dayOk ? dayKey(now) : draft.doneOn }, now) ??
    (timeBlocked ? FINALIZED_TIME : null);
  const url = checkUrl(draft.url);
  const set = <K extends keyof LogDraft>(k: K, v: LogDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));
  const shownShot =
    shot === null
      ? null
      : (shotPreview ?? (log?.shot_path ? (saved.data?.get(log.shot_path) ?? null) : null));

  function submit() {
    setTried(true);
    if (problem) return;
    save.mutate(
      {
        id: log?.id,
        draft,
        url: "url" in url ? url.url : null,
        shot,
        oldShot: log?.shot_path ?? null,
      },
      {
        onSuccess: () => {
          toast.show({
            title: log ? "Saved" : "Logged. It counts in this week’s report.",
            pose: "success",
          });
          onClose();
        },
        // A new log is refused only for its time; an edit, for the whole log (finalized, or not yours).
        onError: (err) =>
          toast.show({
            title: log
              ? logErrorText(err, "Couldn’t save that. Try again.")
              : isFinalizedError(err)
                ? FINALIZED_TIME
                : "Couldn’t save that. Try again.",
            pose: "error",
          }),
      },
    );
  }

  return (
    <ResponsiveDialog
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={log ? "Edit logged work" : "Log work"}
      description="Add something you did outside 30reach, like a DM, a group post or a comment you found yourself."
      size="lg"
      primary={{
        label: save.isPending ? "Saving…" : log ? "Save" : "Log it",
        onClick: submit,
        disabled: save.isPending,
      }}
    >
      <form
        className="mt-1 flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex flex-col gap-2">
          <label htmlFor={whatId} className="text-body-sm font-medium">
            What did you do?
          </label>
          <textarea
            id={whatId}
            value={draft.what}
            onChange={(e) => set("what", e.target.value)}
            maxLength={WHAT_MAX}
            rows={3}
            placeholder="e.g. Answered a question about fittings in a pageant moms group"
            aria-invalid={(tried && !draft.what.trim()) || undefined}
            className="field-sizing-content min-h-20 w-full resize-none rounded-tile border border-line bg-surface px-3.5 py-3 text-body-sm outline-none placeholder:text-muted focus:border-ink"
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-body-sm font-medium" id={`${whatId}-type`}>
            What kind
          </span>
          <SegmentedControl
            label="What kind"
            value={draft.kind}
            onChange={(v) => set("kind", v)}
            options={LOG_KINDS.map((k) => ({ value: k.value, label: k.label }))}
            fullWidth
          />
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-body-sm font-medium">Platform</legend>
          <div className="flex flex-wrap gap-2">
            {LOG_PLATFORMS.map((p) => {
              const Icon = LOG_ICON[p];
              const on = draft.platform === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("platform", p)}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-body-sm md:min-h-9 ${on ? "border-ink bg-ink text-white" : "border-line bg-surface hover:bg-soft"}`}
                >
                  <Icon size={14} aria-hidden="true" />
                  {PLATFORM_LABEL[p]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label htmlFor={`${whatId}-url`} className="text-body-sm font-medium">
              Link <span className="font-normal text-muted">optional</span>
            </label>
            <input
              id={`${whatId}-url`}
              value={draft.url}
              onChange={(e) => set("url", e.target.value)}
              placeholder="https://…"
              inputMode="url"
              aria-invalid={(tried && "error" in url) || undefined}
              aria-describedby={tried && "error" in url ? `${whatId}-url-error` : undefined}
              className={`min-h-11 w-full rounded-control border bg-surface px-3 text-body outline-none placeholder:text-muted focus:border-ink ${tried && "error" in url ? "border-spark" : "border-line"}`}
            />
            {tried && "error" in url && (
              <p id={`${whatId}-url-error`} className="text-small text-spark-text">
                {url.error}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${whatId}-when`} className="text-body-sm font-medium">
              When
            </label>
            <NativeSelect
              id={`${whatId}-when`}
              value={draft.doneOn}
              onChange={(e) => set("doneOn", e.target.value)}
              className="min-h-11 rounded-control border border-line bg-surface px-3 text-body"
            >
              {days.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        <DurationField
          label="Time spent"
          optional
          hours={draft.hours ?? ""}
          mins={draft.mins ?? ""}
          onChange={(hours, mins) => setDraft((d) => ({ ...d, hours, mins }))}
          invalid={tried && "error" in parsed}
          disabled={timeLocked && !timeBlocked}
          hint={timeLocked ? FINALIZED_TIME : "Counts toward this week’s hours."}
        />

        <ShotField
          url={shownShot}
          onFile={(f) => setShot(f)}
          onRemove={() => setShot(null)}
          pasteActive={open}
          busy={save.isPending}
        />

        <StarToggle
          on={draft.highlight}
          onChange={(v) => set("highlight", v)}
          hint="You can add what happened in the week report"
        />

        {tried && problem && !("error" in url) && (
          <p role="alert" className="text-small text-spark-text">
            {problem}
          </p>
        )}
        {/* Enter in the link field submits. */}
        <button type="submit" hidden />
      </form>
    </ResponsiveDialog>
  );
}
