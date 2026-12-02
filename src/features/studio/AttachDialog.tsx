import { addDays, format } from "date-fns";
import { useId, useState } from "react";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { useClient } from "../../lib/useClient";
import { type CalendarCard, cardMeta } from "../calendar/calendar-ui";
import { useCalendarCards } from "../calendar/cards-api";
import { useCardVisuals } from "./studio-api";

/**
 * Attach to card when the post has no card of its own to go to (made blank or from an idea, or its card
 * already has another visual): the cards of the next 60 days without a visual, as in 19d.
 */
export function AttachDialog({
  open,
  onClose,
  onPick,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (card: CalendarCard) => void;
  busy: boolean;
}) {
  const client = useClient();
  const today = format(new Date(), "yyyy-MM-dd");
  const until = format(addDays(new Date(), 60), "yyyy-MM-dd");
  const cards = useCalendarCards(today, until);
  const attached = useCardVisuals(
    client.data?.id,
    (cards.data ?? []).map((c) => c.id),
  );
  const free = (cards.data ?? []).filter((c) => !attached.data?.has(c.id) && c.status !== "posted");
  const [picked, setPicked] = useState<string | null>(null);
  const group = useId();
  const card = free.find((c) => c.id === (picked ?? free[0]?.id));

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title="Attach to which card?"
      size="lg"
      primary={{
        label: busy ? "Attaching…" : "Attach to card",
        onClick: () => card && onPick(card),
        disabled: !card || busy,
      }}
    >
      {free.length ? (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-tile border border-line">
          {free.map((c) => (
            <li key={c.id}>
              <label
                className={`flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 ${card?.id === c.id ? "bg-soft/60" : ""}`}
              >
                <input
                  type="radio"
                  name={group}
                  checked={card?.id === c.id}
                  onChange={() => setPicked(c.id)}
                  className="size-4.5 shrink-0 accent-ink"
                />
                <span className="w-24 shrink-0 mono-label text-muted">
                  {format(new Date(`${c.date}T12:00:00`), "EEE d MMM")}
                </span>
                <span className="min-w-0 flex-1 truncate text-body-sm">
                  {c.title || "Untitled"}
                </span>
                <span className="hidden shrink-0 mono-label text-muted md:inline">
                  {cardMeta(c)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-muted">
          {cards.isPending
            ? "Loading cards…"
            : "No cards without a visual in the next 60 days. Add one on the calendar first."}
        </p>
      )}
    </ResponsiveDialog>
  );
}
