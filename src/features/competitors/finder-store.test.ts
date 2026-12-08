import { beforeEach, describe, expect, it } from "vitest";
import { clearFinders, finderStatus, getFinder, resetFinder, setFinder } from "./finder-store";

describe("finder store (fix 8 Dec: closing the finder loses nothing)", () => {
  beforeEach(clearFinders);

  it("keeps each client's state, typed names included, until reset", () => {
    setFinder("a", { known: "hims,hers,promescent" });
    setFinder("a", { phase: { kind: "running", step: 2, of: 3, label: "Finding competitors" } });
    expect(getFinder("a").known).toBe("hims,hers,promescent");
    expect(getFinder("b").known).toBe("");
    resetFinder("a");
    expect(getFinder("a").known).toBe("");
    expect(getFinder("a").phase.kind).toBe("start");
  });

  it("a reset moves the run on, so a run in progress stops writing", () => {
    setFinder("a", { run: 1 });
    resetFinder("a");
    expect(getFinder("a").run).toBe(2);
  });

  it("says what the header button shows", () => {
    expect(finderStatus(getFinder("a"))).toBeNull();
    setFinder("a", { phase: { kind: "running", step: 1, of: 3, label: "Reading the website" } });
    expect(finderStatus(getFinder("a"))).toEqual({ busy: true, label: "Finding competitors…" });
    setFinder("a", {
      phase: { kind: "review" },
      rows: [{ key: "hims.com" }, { key: "forhers.com" }] as never,
    });
    expect(finderStatus(getFinder("a"))).toEqual({ busy: false, label: "Review 2 found" });
  });
});
