import { addDays, addWeeks, format, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { Button } from "../../components/Button";
import { LoadError } from "../../components/LoadError";
import { ModalPresence } from "../../components/ModalPresence";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SkeletonCard } from "../../components/Skeleton";
import { PLATFORM_NAME, type Platform } from "../../lib/platforms";
import { useClient, useClientPath } from "../../lib/useClient";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { type CalendarCard, cardMeta } from "../calendar/calendar-ui";
import { useCalendarCards } from "../calendar/cards-api";
import { NewPostDialog } from "./NewPostDialog";
import { useCardVisuals, useClientVisuals, type VisualRow } from "./studio-api";
import { VisualThumb } from "./VisualThumb";
import { weekLine } from "./visual-spec";

const day = (iso: string) => new Date(`${iso}T12:00:00`);

/**
 * 19a Studio home = the visual plan. The week strip shows each day's post (its thumbnail) or a dashed
 * "Needs a visual" for a card without one (opens the maker); the mono line counts posts, layouts and styles
 * this week, so repetition is easy to spot. Below: everything made this month, by platform. M27 on phones:
 * the week as a list of days.
 */
export function StudioHome() {
  const client = useClient();
  const clientId = client.data?.id;
  const short = client.data?.short_name?.trim() || client.data?.name || "";
  const path = useClientPath();
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const [week, setWeek] = useState(0);
  const [newPost, setNewPost] = useState(false);
  const [platform, setPlatform] = useState<"all" | Platform>("all");
  const from = startOfWeek(addWeeks(new Date(), week), { weekStartsOn: 1 });
  const days = Array.from({ length: 7 }, (_, i) => format(addDays(from, i), "yyyy-MM-dd"));
  const cards = useCalendarCards(days[0], days[6]);
  const attached = useCardVisuals(
    clientId,
    (cards.data ?? []).map((c) => c.id),
  );
  const month = useClientVisuals(clientId, startOfMonth(new Date()).toISOString());

  const weekCards = (cards.data ?? []).filter(
    (c) => c.status !== "idea" || attached.data?.has(c.id),
  );
  const byDay = new Map(days.map((d) => [d, weekCards.filter((c) => c.date === d)]));
  const specs = weekCards.flatMap((c) => {
    const v = attached.data?.get(c.id);
    return v ? [v.spec] : [];
  });
  const range = `${format(day(days[0]), "d")} – ${format(day(days[6]), "d MMMM")}`;
  const made = (month.data ?? []).filter((v) => platform === "all" || v.platform === platform);
  const madePlatforms = [
    ...new Set((month.data ?? []).map((v) => v.platform).filter(Boolean)),
  ] as Platform[];

  const header = (
    <PageHeader
      title="Studio"
      description={`What ${short}’s feed will look like. Every post starts from a calendar card.`}
      actions={tabletUp ? <Button onClick={() => setNewPost(true)}>New post</Button> : undefined}
    />
  );

  if (cards.isError || month.isError)
    return (
      <>
        {header}
        <LoadError
          title="Couldn’t load Studio"
          onRetry={() => {
            void cards.refetch();
            void month.refetch();
          }}
        />
      </>
    );

  return (
    <>
      {header}
      {!tabletUp && (
        <div className="-mt-4 mb-4 flex justify-end">
          <Button variant="secondary" onClick={() => setNewPost(true)}>
            New post
          </Button>
        </div>
      )}
      <section
        aria-labelledby="studio-week"
        className="rounded-card border border-line bg-surface p-4 md:p-6"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => setWeek((w) => w - 1)}
              className="inline-flex size-11 items-center justify-center rounded-control hover:bg-soft md:size-8"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <h2 id="studio-week" className="text-card">
              {range}
            </h2>
            <button
              type="button"
              aria-label="Next week"
              onClick={() => setWeek((w) => w + 1)}
              className="inline-flex size-11 items-center justify-center rounded-control hover:bg-soft md:size-8"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          <span className="mono-label">{weekLine(specs)}</span>
        </div>
        {cards.isPending ? (
          <SkeletonCard className="h-52" />
        ) : tabletUp ? (
          <ol className="grid grid-cols-7 gap-3">
            {days.map((d) => (
              <DayColumn
                key={d}
                date={d}
                cards={byDay.get(d) ?? []}
                visuals={attached.data}
                path={path}
              />
            ))}
          </ol>
        ) : (
          <ol className="flex flex-col gap-3">
            {days
              .filter((d) => (byDay.get(d) ?? []).length)
              .map((d) =>
                (byDay.get(d) ?? []).map((c) => (
                  <DayRow
                    key={c.id}
                    date={d}
                    card={c}
                    visual={attached.data?.get(c.id)}
                    path={path}
                  />
                )),
              )}
            {!weekCards.length && (
              <li className="text-body-sm text-muted">Nothing planned this week.</li>
            )}
          </ol>
        )}
      </section>

      <section aria-labelledby="studio-made" className="mt-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="studio-made" className="text-card">
            Made this month
          </h2>
          {madePlatforms.length > 1 && (
            <SegmentedControl
              label="Platform"
              value={platform}
              onChange={setPlatform}
              options={[
                { value: "all", label: "All" },
                ...madePlatforms.map((p) => ({ value: p, label: PLATFORM_NAME[p] })),
              ]}
            />
          )}
        </div>
        {month.isPending ? (
          <SkeletonCard className="h-56" />
        ) : made.length ? (
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            {made.map((v) => (
              <MadeTile key={v.id} visual={v} path={path} />
            ))}
          </ul>
        ) : (
          <p className="rounded-card border border-dashed border-line-dash px-5 py-8 text-center text-body-sm text-muted">
            Nothing made yet this month. Start from a calendar card with New post.
          </p>
        )}
      </section>

      <ModalPresence open={newPost}>
        <NewPostDialog open={newPost} onClose={() => setNewPost(false)} />
      </ModalPresence>
    </>
  );
}

function DayColumn({
  date,
  cards,
  visuals,
  path,
}: {
  date: string;
  cards: CalendarCard[];
  visuals?: Map<string, VisualRow>;
  path: (p: string) => string;
}) {
  const card = cards[0];
  const v = card ? visuals?.get(card.id) : undefined;
  return (
    <li className="flex min-w-0 flex-col gap-2">
      <span className="mono-label text-muted">{format(day(date), "EEE d")}</span>
      {v ? (
        <Link
          to={path(`/studio/${v.id}`)}
          className="block"
          aria-label={`${card!.title}: open the post`}
        >
          <VisualThumb spec={v.spec} className="aspect-[4/5] rounded-control" />
        </Link>
      ) : card ? (
        <Link
          to={path(`/studio/new?card=${card.id}`)}
          className="flex aspect-[4/5] flex-col items-center justify-center gap-1 rounded-control border border-dashed border-line-dash px-2 text-center hover:bg-soft"
        >
          <span className="text-body-sm">Needs a visual</span>
          <span className="text-small text-muted">Make it</span>
          <span className="sr-only">: {card.title}</span>
        </Link>
      ) : (
        <span aria-hidden="true" className="block aspect-[4/5] rounded-control bg-soft/60" />
      )}
      <span className="truncate mono-label text-muted">
        {card ? cardMeta(card) : "Nothing planned"}
        {cards.length > 1 ? ` · +${cards.length - 1}` : ""}
      </span>
    </li>
  );
}

function DayRow({
  date,
  card,
  visual,
  path,
}: {
  date: string;
  card: CalendarCard;
  visual?: VisualRow;
  path: (p: string) => string;
}) {
  return (
    <li>
      <Link
        to={path(visual ? `/studio/${visual.id}` : `/studio/new?card=${card.id}`)}
        className="flex min-h-22 items-center gap-4 rounded-card border border-line bg-surface p-3"
      >
        {visual ? (
          <VisualThumb spec={visual.spec} className="w-18 shrink-0 rounded-control" />
        ) : (
          <span
            aria-hidden="true"
            className="flex aspect-[4/5] w-18 shrink-0 items-center justify-center rounded-control border border-dashed border-line-dash text-muted"
          >
            <Plus size={16} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block mono-label">{format(day(date), "EEE d")}</span>
          <span className="block text-body">{visual ? "Visual ready" : "Needs a visual"}</span>
          <span className="block truncate mono-label text-muted">{cardMeta(card)}</span>
        </span>
        <span className="text-body-sm font-medium">
          {visual ? <ChevronRight size={16} aria-hidden="true" /> : "Make"}
        </span>
      </Link>
    </li>
  );
}

function MadeTile({ visual: v, path }: { visual: VisualRow; path: (p: string) => string }) {
  return (
    <li className="flex flex-col gap-2">
      <Link to={path(`/studio/${v.id}`)} aria-label={`${v.title}: open the post`}>
        <VisualThumb spec={v.spec} className="aspect-[4/5] rounded-control" />
      </Link>
      <span className="mono-label text-muted">
        {v.card ? `On card · ${format(day(v.card.date), "d MMM")}` : "Draft"}
      </span>
    </li>
  );
}
