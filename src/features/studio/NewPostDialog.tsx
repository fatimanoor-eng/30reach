import { format as formatDate, addDays } from "date-fns";
import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { SelectField } from "../../components/SelectField";
import { useClient, useClientPath } from "../../lib/useClient";
import {
  cardMeta,
  FORMATS,
  formatName,
  PLATFORM_LABEL,
  type CardPlatform,
} from "../calendar/calendar-ui";
import { useCalendarCards } from "../calendar/cards-api";
import { useClientPlatforms } from "../calendar/platform-options";
import { useIdeas } from "../ideas/ideas-api";
import { ideaCardTitle } from "../ideas/idea-rules";
import { useCardVisuals } from "./studio-api";

type From = "card" | "idea" | "blank";

/**
 * 19d New post: start from a calendar card (default: only cards without a visual), an idea from the board,
 * or blank (pick platform and format). "Make options" opens the maker with 4 options.
 */
export function NewPostDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const path = useClientPath();
  const client = useClient();
  const [from, setFrom] = useState<From>("card");
  const today = formatDate(new Date(), "yyyy-MM-dd");
  const until = formatDate(addDays(new Date(), 60), "yyyy-MM-dd");
  const cards = useCalendarCards(today, until);
  const attached = useCardVisuals(
    client.data?.id,
    (cards.data ?? []).map((c) => c.id),
  );
  const open_cards = (cards.data ?? []).filter(
    (c) => !attached.data?.has(c.id) && c.status !== "posted",
  );
  const ideas = (useIdeas().data ?? []).filter((i) => !i.planned_card_id).slice(0, 20);
  const platforms = useClientPlatforms();
  const [cardId, setCardId] = useState<string | null>(null);
  const [ideaId, setIdeaId] = useState<string | null>(null);
  const [platform, setPlatform] = useState<CardPlatform>(platforms[0] ?? "instagram");
  const [fmt, setFmt] = useState<string>("carousel");
  const groupId = useId();
  const picked =
    from === "card"
      ? (cardId ?? open_cards[0]?.id)
      : from === "idea"
        ? (ideaId ?? ideas[0]?.id)
        : "blank";
  const formats = FORMATS[platform];
  const fmtNow = formats.includes(fmt) ? fmt : formats[0];

  function go() {
    const q =
      from === "card"
        ? `card=${picked}`
        : from === "idea"
          ? `idea=${picked}`
          : `platform=${platform}&format=${fmtNow}`;
    onClose();
    navigate(path(`/studio/new?${q}`));
  }

  const row = (
    id: string,
    on: boolean,
    onPick: () => void,
    left: string,
    title: string,
    right: string,
  ) => (
    <li key={id}>
      <label
        className={`flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 ${on ? "bg-soft/60" : ""}`}
      >
        <input
          type="radio"
          name={groupId}
          checked={on}
          onChange={onPick}
          className="size-4.5 shrink-0 accent-ink"
        />
        {left && <span className="w-24 shrink-0 mono-label text-muted">{left}</span>}
        <span className="min-w-0 flex-1 truncate text-body-sm">{title}</span>
        {right && <span className="hidden shrink-0 mono-label text-muted md:inline">{right}</span>}
      </label>
    </li>
  );

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title="What’s this post about?"
      size="lg"
      primary={{ label: "Make options", onClick: go, disabled: !picked }}
    >
      <div className="flex flex-col gap-4">
        <div role="tablist" aria-label="Start from" className="flex flex-wrap gap-2">
          {(
            [
              ["card", "A calendar card"],
              ["idea", "An idea"],
              ["blank", "Blank"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={from === v}
              onClick={() => setFrom(v)}
              className={`min-h-11 rounded-full px-4 text-body-sm md:min-h-9 ${from === v ? "bg-ink text-white" : "border border-line bg-surface"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {from === "card" &&
          (open_cards.length ? (
            <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-tile border border-line">
              {open_cards.map((c) =>
                row(
                  c.id,
                  picked === c.id,
                  () => setCardId(c.id),
                  formatDate(new Date(`${c.date}T12:00:00`), "EEE d MMM"),
                  c.title || "Untitled",
                  cardMeta(c),
                ),
              )}
            </ul>
          ) : (
            <p className="text-body-sm text-muted">
              {cards.isPending
                ? "Loading cards…"
                : "No cards without a visual in the next 60 days."}
            </p>
          ))}
        {from === "idea" &&
          (ideas.length ? (
            <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-tile border border-line">
              {ideas.map((i) =>
                row(i.id, picked === i.id, () => setIdeaId(i.id), "", ideaCardTitle(i), ""),
              )}
            </ul>
          ) : (
            <p className="text-body-sm text-muted">No ideas on the board yet.</p>
          ))}
        {from === "blank" && (
          <div className="grid gap-4 md:grid-cols-2">
            <SelectField
              label="Platform"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as CardPlatform)}
              options={platforms.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))}
            />
            <SelectField
              label="Format"
              value={fmtNow}
              onChange={(e) => setFmt(e.target.value)}
              options={formats.map((f) => ({ value: f, label: formatName(platform, f) }))}
            />
          </div>
        )}
        <p className="text-small text-muted">
          Only cards without a visual are listed. Blank posts can be attached to a card later.
        </p>
      </div>
    </ResponsiveDialog>
  );
}
