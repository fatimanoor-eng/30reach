import { describe, expect, it } from "vitest";
import { momentKey, nextIdea, nextMoment, takenBy } from "./starts-logic";

describe("smart starts hide what already has a post", () => {
  const taken = takenBy([
    { card_id: "k1", origin_card_id: null, idea_id: null },
    { card_id: null, origin_card_id: "k2", idea_id: "i1", moment_key: "2026-12-25:Christmas Day" },
  ]);
  it("cards with a post (attached, or made from the card)", () => {
    expect([...taken.cards]).toEqual(["k1", "k2"]);
  });
  it("the next idea without a post", () => {
    const ideas = [
      { id: "i0", note: "  " },
      { id: "i1", note: "Myths" },
      { id: "i2", note: "Holiday eating" },
    ];
    expect(nextIdea(ideas, taken)?.id).toBe("i2");
    expect(nextIdea(ideas.slice(0, 2), taken)).toBeUndefined();
  });
  it("the next dated moment without a post", () => {
    const events = [
      { start: "2026-12-20", name: "Past", kind: "marketing" as const },
      { start: "2026-12-24", name: "Holiday", kind: "holiday" as const },
      { start: "2026-12-25", name: "Christmas Day", kind: "marketing" as const },
      { start: "2026-12-31", name: "New Year's Eve", kind: "marketing" as const },
    ];
    expect(nextMoment(events, "2026-12-21", taken)?.name).toBe("New Year's Eve");
    expect(momentKey(events[2])).toBe("2026-12-25:Christmas Day");
  });
});
