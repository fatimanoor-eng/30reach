import { describe, expect, it } from "vitest";
import { placePanel } from "./anchored-panel";

const view = { width: 1440, height: 900 };
const trigger = (top: number, left = 1000) => ({
  top,
  bottom: top + 36,
  left,
  right: left + 36,
});

describe("placePanel", () => {
  it("room below: under the trigger, right edges lined up", () => {
    const p = placePanel(trigger(100), { width: 160, height: 120 }, view);
    expect(p).toMatchObject({ side: "below", top: 140, left: 876 });
  });
  it("last row of a table: flips above", () => {
    const p = placePanel(trigger(820), { width: 160, height: 120 }, view);
    expect(p.side).toBe("above");
    expect(p.top).toBe(820 - 4 - 120);
  });
  it("no room either side: the bigger side, with a max height", () => {
    const p = placePanel(trigger(300), { width: 160, height: 800 }, view);
    expect(p.side).toBe("below");
    expect(p.maxHeight).toBe(900 - 336 - 4 - 8);
  });
  it("prefers above when asked (the @mention list), below when above is short", () => {
    expect(
      placePanel(trigger(500), { width: 200, height: 100 }, view, { prefer: "above" }).side,
    ).toBe("above");
    expect(
      placePanel(trigger(40), { width: 200, height: 100 }, view, { prefer: "above" }).side,
    ).toBe("below");
  });
  it("stays inside the window on a phone", () => {
    const p = placePanel(
      trigger(100, 4),
      { width: 320, height: 100 },
      { width: 390, height: 844 },
      {
        align: "start",
      },
    );
    expect(p.left).toBe(8);
    const q = placePanel(
      trigger(100, 360),
      { width: 320, height: 100 },
      { width: 390, height: 844 },
      {
        align: "start",
      },
    );
    expect(q.left).toBe(390 - 320 - 8);
  });
  it("center and stretch", () => {
    expect(
      placePanel(trigger(100, 500), { width: 240, height: 50 }, view, { align: "center" }).left,
    ).toBe(398);
    expect(
      placePanel(trigger(100, 500), { width: 999, height: 50 }, view, { align: "stretch" }).width,
    ).toBe(36);
  });
});
