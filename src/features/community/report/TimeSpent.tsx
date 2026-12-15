// "Time spent" inside Proof of work (Figma 25d, 15 Dec 2026): the week's total, per person and per day, the "+ Add
// time" entries (own ones can be edited or deleted until the report is finalized) and "Show hours to the client".
// Team side only; the client sees at most the total, in the PDF and Slack text, and only when the switch is on.
import { Clock, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "../../../components/Button";
import { Switch } from "../../../components/Switch";
import { formatDuration, type TimeEntry } from "./report-rules";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type TimeNumbers = {
  minutes: number;
  minutesDays: number[];
  minutesPeople: { name: string; minutes: number }[];
};

export function TimeSpent({
  numbers: n,
  entries,
  name,
  canChange,
  onAdd,
  onEdit,
  onDelete,
  showHours,
  onShowHours,
  finalized = false,
}: {
  numbers: TimeNumbers;
  /** This week's "+ Add time" entries (draft only). */
  entries?: TimeEntry[];
  name?: (id: string | null) => string;
  canChange?: (e: TimeEntry) => boolean;
  onAdd?: () => void;
  onEdit?: (e: TimeEntry) => void;
  onDelete?: (e: TimeEntry) => void;
  showHours: boolean;
  /** The switch (draft only); a finalized report says what it did. */
  onShowHours?: (on: boolean) => void;
  finalized?: boolean;
}) {
  const maxDay = Math.max(1, ...n.minutesDays);
  return (
    <section
      aria-labelledby="time-spent"
      className="flex flex-col gap-4 rounded-tile border border-line p-4 md:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Clock size={18} aria-hidden="true" className="text-muted" />
          <h3 id="time-spent" className="text-body font-medium">
            Time spent
          </h3>
          <span className="text-body font-medium" data-testid="time-total">
            {n.minutes ? formatDuration(n.minutes) : "None yet"}
          </span>
        </div>
        {onAdd && (
          <Button variant="secondary" icon={<Plus size={16} aria-hidden="true" />} onClick={onAdd}>
            Add time
          </Button>
        )}
      </header>

      {n.minutes > 0 ? (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <p className="text-small font-medium text-muted">By person</p>
            <ul className="flex flex-col gap-1.5 text-body-sm" aria-label="Time by person">
              {n.minutesPeople.map((p) => (
                <li key={p.name} className="flex justify-between gap-3">
                  <span>{p.name}</span>
                  <span>{formatDuration(p.minutes)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-small font-medium text-muted">By day</p>
            <ol className="flex flex-col gap-1.5" aria-label="Time by day">
              {n.minutesDays.map((m, i) => (
                <li key={DAYS[i]} className="flex items-center gap-2.5 text-body-sm">
                  <span className="w-9 shrink-0 text-muted">{DAYS[i]}</span>
                  <span
                    aria-hidden="true"
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-soft"
                  >
                    <span
                      className="block h-full rounded-full bg-ink"
                      style={{ width: `${(m / maxDay) * 100}%` }}
                    />
                  </span>
                  <span className="w-20 shrink-0 text-right">{m ? formatDuration(m) : "–"}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : (
        <p className="text-body-sm text-muted">
          {finalized
            ? "No time was added for this week."
            : "Add time spent on a reply in Log work, or general work with Add time."}
        </p>
      )}

      {entries && entries.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-small font-medium text-muted">Added time</p>
          <ul className="flex flex-col" aria-label="Added time">
            {entries.map((e) => {
              const day = new Date(`${e.done_on}T12:00:00`).toLocaleDateString("en-GB", {
                weekday: "short",
                day: "numeric",
                month: "short",
              });
              const mine = canChange?.(e) ?? false;
              return (
                <li
                  key={e.id}
                  data-testid="time-entry"
                  className="flex items-center gap-2 border-t border-line py-1.5 first:border-t-0"
                >
                  <span className="flex min-w-0 flex-1 flex-col md:flex-row md:items-baseline md:gap-2">
                    <span className="text-body-sm">
                      {name?.(e.person) ?? ""} · {formatDuration(e.minutes)}
                    </span>
                    <span className="truncate text-small text-muted">
                      {day}
                      {e.note ? ` · ${e.note}` : ""}
                    </span>
                  </span>
                  {mine && onEdit && (
                    <button
                      type="button"
                      onClick={() => onEdit(e)}
                      aria-label={`Edit ${formatDuration(e.minutes)} on ${day}`}
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink md:size-9"
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                  )}
                  {mine && onDelete && (
                    <button
                      type="button"
                      onClick={() => onDelete(e)}
                      aria-label={`Delete ${formatDuration(e.minutes)} on ${day}`}
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink md:size-9"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {onShowHours ? (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <span className="flex flex-col">
            <span className="text-body-sm font-medium" id="show-hours-label">
              Show hours to the client
            </span>
            <span className="text-small text-muted">
              The PDF and Slack text then include the week’s total, never time per person.
            </span>
          </span>
          <Switch checked={showHours} onChange={onShowHours} label="Show hours to the client" />
        </div>
      ) : (
        finalized &&
        n.minutes > 0 && (
          <p className="border-t border-line pt-3 text-small text-muted">
            {showHours
              ? "The client sees the total in the PDF and Slack text."
              : "Hours weren’t shown to the client."}
          </p>
        )
      )}
    </section>
  );
}
