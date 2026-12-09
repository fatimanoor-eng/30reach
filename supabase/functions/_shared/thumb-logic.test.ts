import { describe, expect, it } from "vitest";
import { THUMB_MAX_BYTES, thumbPlan } from "./thumb-logic";

describe("community thumbnails (9 Dec fix)", () => {
  it("stores small JPEG / WebP as they came", () => {
    expect(thumbPlan("image/jpeg", 120_000)).toBe("store");
    expect(thumbPlan("image/webp", THUMB_MAX_BYTES)).toBe("store");
  });
  it("shrinks big photos (Instagram's 1080 px, often over 300 KB) and PNGs instead of skipping them", () => {
    expect(thumbPlan("image/jpeg", 352_000)).toBe("shrink");
    expect(thumbPlan("image/png", 80_000)).toBe("shrink");
  });
  it("skips what can't be read or stored", () => {
    expect(thumbPlan("image/webp", 400_000)).toBe("skip"); // can't decode WebP to shrink it
    expect(thumbPlan("image/heic", 90_000)).toBe("skip");
    expect(thumbPlan("text/html", 9_000)).toBe("skip");
    expect(thumbPlan("image/jpeg", 0)).toBe("skip");
    expect(thumbPlan("image/jpeg", 6 * 1024 * 1024)).toBe("skip");
  });
});
