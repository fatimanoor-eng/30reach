import { describe, expect, it } from "vitest";
import { boxBetween, nudge, sameMedia } from "./pin-rules";

describe("boxBetween (drag = box)", () => {
  it("is the corner nearest the top-left, with the size, whichever way you drag", () => {
    expect(boxBetween({ x: 10, y: 20 }, { x: 40, y: 60 })).toEqual({ x: 10, y: 20, w: 30, h: 40 });
    expect(boxBetween({ x: 40, y: 60 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, w: 30, h: 40 });
  });

  it("is at least 1 % each way and stays inside", () => {
    expect(boxBetween({ x: 99.8, y: 50 }, { x: 99.9, y: 50.2 })).toEqual({
      x: 99,
      y: 50,
      w: 1,
      h: 1,
    });
  });

  it("never passes 100 after rounding (review-public refuses a box that does)", () => {
    for (let i = 0; i < 500; i += 1) {
      const from = { x: (i * 37.123) % 100, y: (i * 53.517) % 100 };
      const to = { x: (i * 71.389) % 100, y: (i * 13.271) % 100 };
      const b = boxBetween(from, to);
      expect(b.x + b.w).toBeLessThanOrEqual(100);
      expect(b.y + b.h).toBeLessThanOrEqual(100);
      expect(Math.min(b.w, b.h)).toBeGreaterThanOrEqual(1);
      expect(Math.min(b.x, b.y)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("nudge (arrow keys)", () => {
  it("moves a pin and stops at the edges", () => {
    expect(nudge({ slide: 0, x: 50, y: 50 }, 2, -2)).toEqual({ slide: 0, x: 52, y: 48 });
    expect(nudge({ slide: 0, x: 99, y: 1 }, 10, -10)).toEqual({ slide: 0, x: 100, y: 0 });
  });

  it("keeps a box whole inside", () => {
    expect(nudge({ slide: 1, x: 70, y: 70, w: 30, h: 20 }, 10, 10)).toEqual({
      slide: 1,
      x: 70,
      y: 80,
      w: 30,
      h: 20,
    });
  });
});

describe("sameMedia (the team draws on the phone only over the saved media)", () => {
  const a = { key: "c/p/1.jpg" };
  const b = { key: "c/p/2.jpg" };
  it("is true for the same files in the same order", () => {
    expect(sameMedia([a, b], [a, b])).toBe(true);
    expect(sameMedia([], [])).toBe(true);
  });
  it("is false when a file was added, removed or moved", () => {
    expect(sameMedia([a, b, { key: "c/p/3.jpg" }], [a, b])).toBe(false);
    expect(sameMedia([a], [a, b])).toBe(false);
    expect(sameMedia([b, a], [a, b])).toBe(false);
  });
});
