// Smart starts (19m) update themselves (3 Dec 2026, live review test): a card that already has a post, an idea
// that already has one, and a dated moment that already has one are not offered again. Pure: tested in
// starts-logic.test.ts.
import type { CalendarEvent } from "../calendar/events";

/** What the client's posts are already for (the posts you can see: shared ones and your own). */
export type Taken = { cards: Set<string>; ideas: Set<string>; moments: Set<string> };

export type TakenRow = {
  card_id: string | null;
  origin_card_id: string | null;
  idea_id: string | null;
  moment_key?: string | null;
};

export function takenBy(rows: readonly TakenRow[]): Taken {
  const t: Taken = { cards: new Set(), ideas: new Set(), moments: new Set() };
  for (const r of rows) {
    if (r.card_id) t.cards.add(r.card_id);
    if (r.origin_card_id) t.cards.add(r.origin_card_id);
    if (r.idea_id) t.ideas.add(r.idea_id);
    if (r.moment_key) t.moments.add(r.moment_key);
  }
  return t;
}

/** A dated moment's key, saved on its post: "2026-12-25:Christmas Day". */
export const momentKey = (e: Pick<CalendarEvent, "start" | "name">) =>
  `${e.start}:${e.name}`.slice(0, 80);

/** The next marketing moment from today that has no post yet. */
export function nextMoment<E extends Pick<CalendarEvent, "start" | "name" | "kind">>(
  events: readonly E[],
  today: string,
  taken: Taken,
): E | undefined {
  return events.find(
    (e) => e.kind === "marketing" && e.start >= today && !taken.moments.has(momentKey(e)),
  );
}

/** The first idea with words that has no post yet. */
export function nextIdea<I extends { id: string; note?: string | null }>(
  ideas: readonly I[],
  taken: Taken,
): I | undefined {
  return ideas.find((i) => i.note?.trim() && !taken.ideas.has(i.id));
}
