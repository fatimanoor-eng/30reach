import { describe, expect, it } from "vitest";
import { compareColor, isBlocked, selectionMode, toggleBrand } from "./brand-selection";

describe("brand selection rules", () => {
  it("starts as All brands", () => {
    expect(selectionMode([])).toBe("all");
  });

  it("one pill = single brand, two to four = compare", () => {
    expect(selectionMode(["hims"])).toBe("single");
    expect(selectionMode(["hims", "ro"])).toBe("compare");
    expect(selectionMode(["hims", "ro", "hers"])).toBe("compare");
  });

  it("clicking a lit pill removes it", () => {
    expect(toggleBrand(["hims", "ro"], "hims")).toEqual(["ro"]);
  });

  it("compares up to 4 on tablet and desktop: a 5th is blocked (same selection back)", () => {
    const four = ["hims", "ro", "hers", "ww"];
    expect(toggleBrand(["hims", "ro", "hers"], "ww")).toEqual(four);
    expect(toggleBrand(four, "found")).toBe(four);
    expect(isBlocked(four, "found")).toBe(true);
    expect(isBlocked(four, "ro")).toBe(false);
  });

  it("phones compare 2: a 3rd is blocked", () => {
    const two = ["hims", "ro"];
    expect(toggleBrand(two, "hers", 2)).toBe(two);
    expect(isBlocked(two, "hers", 2)).toBe(true);
    expect(isBlocked(two, "hers")).toBe(false);
  });

  it("assigns compare colours in selection order: ink, pop, blue, fresh", () => {
    const sel = ["ro", "hims", "hers", "ww"];
    expect(compareColor(sel, "ro")).toBe("ink");
    expect(compareColor(sel, "hims")).toBe("pop");
    expect(compareColor(sel, "hers")).toBe("blue");
    expect(compareColor(sel, "ww")).toBe("fresh");
    expect(compareColor(sel, "found")).toBeNull();
  });

  it("removing the 1st brand moves the others up a colour", () => {
    const sel = toggleBrand(["ro", "hims"], "ro");
    expect(compareColor(sel, "hims")).toBe("ink");
  });
});
