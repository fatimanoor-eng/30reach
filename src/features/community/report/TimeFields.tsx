// Time tracking (15 Dec 2026, Figma 25b "Time spent", 25i "+ Add time"): the hours + minutes field and the dialog
// for general work not tied to one reply. Entries can be changed by whoever added them or whoever they're for, until
// that week's report is finalized (RLS on community_time; 20261228020000_community_time.sql).
import { useId, useMemo, useState } from "react";
import { NativeSelect } from "../../../components/NativeSelect";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { useToast } from "../../../components/toast-context";
import { useAuth } from "../../../lib/auth/auth-context";
import { firstNameFrom } from "../../../lib/client-rules";
import { useTeam } from "../../settings/settings-api";
import { isFinalizedError, useSaveTime } from "./report-api";
import { FINALIZED_TIME, inFinalWeek, useFinalWeeks } from "./time-lock";
import {
  dayKey,
  logDayOptions,
  splitDuration,
  TIME_NOTE_MAX,
  type TimeDraft,
  type TimeEntry,
  timeProblem,
} from "./report-rules";

/** "Time spent": hours and minutes, side by side (e.g. 0 h 30 min). */
export function DurationField({
  label,
  optional = false,
  hours,
  mins,
  onChange,
  disabled = false,
  invalid = false,
  hint,
}: {
  label: string;
  optional?: boolean;
  hours: string;
  mins: string;
  onChange: (hours: string, mins: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  hint?: string;
}) {
  const id = useId();
  const box = `min-h-11 w-16 rounded-control border bg-surface px-3 text-center text-body outline-none placeholder:text-muted focus:border-ink disabled:opacity-50 ${invalid ? "border-spark" : "border-line"}`;
  const digits = (v: string) => v.replace(/[^\d]/g, "").slice(0, 2);
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-2 text-body-sm font-medium">
        {label} {optional && <span className="font-normal text-muted">optional</span>}
      </legend>
      <div className="flex items-center gap-2">
        <input
          id={`${id}-h`}
          value={hours}
          onChange={(e) => onChange(digits(e.target.value), mins)}
          inputMode="numeric"
          placeholder="0"
          aria-label="Hours"
          aria-invalid={invalid || undefined}
          className={box}
        />
        <span aria-hidden="true" className="text-body-sm text-muted">
          h
        </span>
        <input
          id={`${id}-m`}
          value={mins}
          onChange={(e) => onChange(hours, digits(e.target.value))}
          inputMode="numeric"
          placeholder="30"
          aria-label="Minutes"
          aria-invalid={invalid || undefined}
          className={`${box} ml-2`}
        />
        <span aria-hidden="true" className="text-body-sm text-muted">
          min
        </span>
      </div>
      {hint && <p className="text-small text-muted">{hint}</p>}
    </fieldset>
  );
}

const blank = (person: string, now: Date): TimeDraft => ({
  person,
  doneOn: dayKey(now),
  hours: "",
  mins: "",
  note: "",
});

/** "+ Add time" (25i): who, when, how long, an optional note. Also edits an entry. */
export function AddTimeDialog({
  open,
  onClose,
  entry,
  defaultDay,
}: {
  open: boolean;
  onClose: () => void;
  /** Edit this entry; a new one otherwise. */
  entry?: TimeEntry | null;
  /** A new entry's day (the report's week opens on a day of that week). */
  defaultDay?: string;
}) {
  const now = useMemo(() => new Date(), []);
  const me = useAuth().user?.id ?? "";
  const team = useTeam();
  const save = useSaveTime();
  const toast = useToast();
  const final = useFinalWeeks(open);
  const id = useId();
  const [draft, setDraft] = useState<TimeDraft>(() => blank(me, now));
  const [tried, setTried] = useState(false);

  // Fresh each time it opens (adjusted while rendering, not in an effect).
  const [openFor, setOpenFor] = useState<TimeEntry | null | undefined>(undefined);
  const current = open ? (entry ?? null) : undefined;
  if (openFor !== current) {
    setOpenFor(current);
    if (open) {
      const days = logDayOptions(new Date()).map((d) => d.value);
      setDraft(
        entry
          ? {
              person: entry.person ?? me,
              doneOn: entry.done_on,
              ...(({ hours, mins }) => ({ hours, mins }))(splitDuration(entry.minutes)),
              note: entry.note ?? "",
            }
          : {
              ...blank(me, new Date()),
              ...(defaultDay && days.includes(defaultDay) ? { doneOn: defaultDay } : {}),
            },
      );
    }
    setTried(false);
  }

  const days = useMemo(() => {
    const list = logDayOptions(now);
    return entry && !list.some((d) => d.value === entry.done_on)
      ? [...list, { value: entry.done_on, label: entry.done_on }]
      : list;
  }, [now, entry]);
  const people = useMemo(() => {
    const list = (team.data ?? []).map((m) => ({
      id: m.id,
      name: m.full_name?.trim() || firstNameFrom(m.full_name, m.email) || "A teammate",
    }));
    // Me first, then by name.
    return list.sort(
      (a, b) => Number(b.id === me) - Number(a.id === me) || a.name.localeCompare(b.name),
    );
  }, [team.data, me]);
  const locked = inFinalWeek(final, draft.doneOn);
  const problem = locked ? FINALIZED_TIME : timeProblem({ ...draft, doneOn: draft.doneOn }, now);
  const set = <K extends keyof TimeDraft>(k: K, v: TimeDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  function submit() {
    setTried(true);
    if (problem) return;
    save.mutate(
      { id: entry?.id, draft },
      {
        onSuccess: () => {
          toast.show({
            title: entry ? "Saved" : "Time added. It counts in this week’s report.",
            pose: "success",
          });
          onClose();
        },
        onError: (err) =>
          toast.show({
            title: isFinalizedError(err) ? FINALIZED_TIME : "Couldn’t save that. Try again.",
            pose: "error",
          }),
      },
    );
  }

  return (
    <ResponsiveDialog
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={entry ? "Edit time" : "Add time"}
      description="Time on general work for this client, like research, planning or reading threads. Time for one reply goes in Log work."
      primary={{
        label: save.isPending ? "Saving…" : entry ? "Save" : "Add time",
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
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label htmlFor={`${id}-who`} className="text-body-sm font-medium">
              Who
            </label>
            <NativeSelect
              id={`${id}-who`}
              value={draft.person}
              onChange={(e) => set("person", e.target.value)}
              className="min-h-11 rounded-control border border-line bg-surface px-3 text-body"
            >
              {!people.some((p) => p.id === draft.person) && <option value="">Choose…</option>}
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === me ? `${p.name} (you)` : p.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${id}-when`} className="text-body-sm font-medium">
              When
            </label>
            <NativeSelect
              id={`${id}-when`}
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
          label="How long"
          hours={draft.hours}
          mins={draft.mins}
          onChange={(hours, mins) => setDraft((d) => ({ ...d, hours, mins }))}
          invalid={tried && !!problem && !locked}
          disabled={locked}
        />

        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-note`} className="text-body-sm font-medium">
            Note <span className="font-normal text-muted">optional</span>
          </label>
          <input
            id={`${id}-note`}
            value={draft.note}
            onChange={(e) => set("note", e.target.value)}
            maxLength={TIME_NOTE_MAX}
            placeholder="e.g. Read the week’s threads on r/Pageants"
            className="min-h-11 w-full rounded-control border border-line bg-surface px-3 text-body outline-none placeholder:text-muted focus:border-ink"
          />
        </div>

        {(locked || (tried && problem)) && (
          <p role="alert" className="text-small text-spark-text">
            {problem}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </ResponsiveDialog>
  );
}
