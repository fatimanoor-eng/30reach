import { describe, expect, it } from "vitest";
import { fitWithin } from "../ideas/compress-image";
import {
  captionParts,
  charCount,
  checkAdd,
  etToIso,
  feedCut,
  firstLine,
  goesLiveLabel,
  gridTiles,
  isoToEt,
  JPEG_QUALITY,
  MAX_IMAGE_SIDE,
  MAX_VIDEO_BYTES,
  mediaSummary,
  moveItem,
  nextMediaNumber,
  normalizePlatforms,
  overLimit,
  overLine,
  ratioLabel,
  reviewChecks,
  savedAgo,
  splitAtLimit,
  strictestLimit,
  xGrid,
} from "./review-rules";

const img = (name = "a.png", size = 1000) => ({ name, type: "image/png", size });
const vid = (name = "a.mp4", size = 1000) => ({ name, type: "video/mp4", size });

describe("caption limits", () => {
  it("counts emoji as one character", () => {
    expect(charCount("hi 👋")).toBe(4);
  });
  it("uses the strictest ticked platform", () => {
    expect(strictestLimit(["instagram", "x", "linkedin"])).toEqual({ platform: "x", limit: 280 });
    expect(strictestLimit(["facebook", "linkedin"])).toEqual({ platform: "linkedin", limit: 3000 });
    expect(strictestLimit([])).toBeNull();
  });
  it("names every platform the caption is over", () => {
    const caption = "a".repeat(2300);
    expect(overLimit(caption, ["x", "instagram", "facebook"])).toEqual([
      { platform: "instagram", by: 100 },
      { platform: "x", by: 2020 },
    ]);
    expect(overLine(overLimit(caption, ["x", "instagram"]))).toBe(
      "Too long for Instagram by 100 and X by 2,020.",
    );
    expect(overLine([])).toBe("");
  });
  it("splits at the limit for X's red overflow", () => {
    expect(splitAtLimit("abcdef", 4)).toEqual(["abcd", "ef"]);
  });
});

describe("feed cut", () => {
  it("leaves short captions alone", () => {
    expect(feedCut("Short one")).toEqual({ text: "Short one", cut: false });
  });
  it("cuts at a word near 125", () => {
    const words = "word ".repeat(40).trim();
    const { text, cut } = feedCut(words);
    expect(cut).toBe(true);
    expect(text.length).toBeLessThanOrEqual(125);
    expect(text.endsWith("word")).toBe(true);
  });
  it("cuts at the first line break", () => {
    expect(feedCut("First line.\nSecond line")).toEqual({ text: "First line", cut: true });
  });
  it("keeps up to 3 lines for Facebook and LinkedIn", () => {
    expect(feedCut("a\nb\nc", 150, 3)).toEqual({ text: "a\nb\nc", cut: false });
    expect(feedCut("a\nb\nc\nd", 150, 3)).toEqual({ text: "a\nb\nc", cut: true });
  });
});

it("marks hashtags", () => {
  expect(captionParts("Hi #obu and #health_2026!")).toEqual([
    { text: "Hi ", tag: false },
    { text: "#obu", tag: true },
    { text: " and ", tag: false },
    { text: "#health_2026", tag: true },
    { text: "!", tag: false },
  ]);
});

describe("adding media", () => {
  it("accepts images up to 10", () => {
    const r = checkAdd(
      [],
      Array.from({ length: 12 }, (_, i) => img(`${i}.png`)),
    );
    expect(r.accept).toHaveLength(10);
    expect(r.errors[0]).toMatch(/up to 10 images, so 2/);
  });
  it("refuses a full carousel", () => {
    const existing = Array.from({ length: 10 }, () => ({ type: "image" as const }));
    expect(checkAdd(existing, [img()]).accept).toHaveLength(0);
  });
  it("refuses unknown types and big videos", () => {
    const r = checkAdd(
      [],
      [{ name: "a.gif", type: "image/gif", size: 1 }, vid("big.mp4", MAX_VIDEO_BYTES + 1)],
    );
    expect(r.accept).toHaveLength(0);
    expect(r.errors).toHaveLength(2);
    expect(r.errors[1]).toMatch(/big\.mp4 is 51 MB/);
  });
  it("accepts a .mov with no type", () => {
    expect(checkAdd([], [{ name: "clip.MOV", type: "", size: 10 }]).accept[0].type).toBe("video");
  });
  it("never mixes images and a video", () => {
    expect(checkAdd([{ type: "image" }], [vid()]).accept).toHaveLength(0);
    expect(checkAdd([{ type: "video" }], [img()]).accept).toHaveLength(0);
    expect(checkAdd([{ type: "video" }], [vid()]).errors).toEqual(["One video per post."]);
    const both = checkAdd([], [img(), vid()]);
    expect(both.accept.map((a) => a.type)).toEqual(["image"]);
    expect(both.errors[0]).toMatch(/not both/);
  });
  it("accepts one video", () => {
    expect(checkAdd([], [vid()]).accept).toHaveLength(1);
  });
});

describe("media helpers", () => {
  it("summarises", () => {
    expect(mediaSummary([])).toBe("");
    expect(mediaSummary([{ type: "image" }])).toBe("1 image");
    expect(mediaSummary([{ type: "image" }, { type: "image" }])).toBe("2 images · carousel");
    expect(mediaSummary([{ type: "video" }])).toBe("1 video");
  });
  it("drops TikTok without a video", () => {
    expect(normalizePlatforms(["tiktok", "x", "instagram"], [{ type: "image" }])).toEqual([
      "instagram",
      "x",
    ]);
    expect(normalizePlatforms(["tiktok"], [{ type: "video" }])).toEqual(["tiktok"]);
  });
  it("moves items", () => {
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b", "c"], 0, 5)).toEqual(["a", "b", "c"]);
  });
  it("never reuses a file number", () => {
    expect(nextMediaNumber([])).toBe(1);
    expect(nextMediaNumber(["c/p/1.jpg", "c/p/4.jpg", "c/p/2.mp4"])).toBe(5);
  });
  it("names ratios", () => {
    expect(ratioLabel(1080, 1350)).toBe("4:5");
    expect(ratioLabel(1080, 1920)).toBe("9:16");
    expect(ratioLabel(1000, 1000)).toBe("1:1");
    expect(ratioLabel(1000, 700)).toBe("1.43:1");
  });
});

describe("the three checks", () => {
  const four = ["instagram", "facebook", "x", "linkedin"] as const;
  const carousel = Array.from({ length: 6 }, () => ({
    type: "image" as const,
    width: 1080,
    height: 1350,
  }));
  it("matches the design's happy case", () => {
    expect(
      reviewChecks({
        caption: "Hello",
        platforms: ["instagram", "facebook", "linkedin"],
        media: carousel,
      }),
    ).toEqual([
      { id: "caption", ok: true, label: "Caption fits on all 3" },
      { id: "cover", ok: true, label: "Cover is 4:5" },
      { id: "slides", ok: true, label: "6 of 10 slides" },
    ]);
  });
  it("flags long captions, wrong covers and X's 4-image cap", () => {
    const checks = reviewChecks({
      caption: "a".repeat(300),
      platforms: [...four],
      media: [{ type: "image", width: 1000, height: 1000 }, ...carousel],
    });
    expect(checks[0]).toEqual({ id: "caption", ok: false, label: "Caption too long for X" });
    expect(checks[1]).toEqual({
      id: "cover",
      ok: false,
      label: "Cover is 1:1, 4:5 fills the screen",
    });
    expect(checks[2]).toEqual({ id: "slides", ok: false, label: "X shows 4 of 7 images" });
  });
  it("is neutral with nothing to check", () => {
    expect(reviewChecks({ caption: "", platforms: [], media: [] }).map((c) => c.ok)).toEqual([
      null,
      null,
      null,
    ]);
  });
  it("wants 9:16 for TikTok and unknown sizes stay neutral", () => {
    expect(
      reviewChecks({
        caption: "",
        platforms: ["tiktok"],
        media: [{ type: "video", width: 1080, height: 1920 }],
      })[1],
    ).toEqual({ id: "cover", ok: true, label: "Video is 9:16" });
    expect(
      reviewChecks({
        caption: "",
        platforms: ["tiktok"],
        media: [{ type: "video", width: null, height: null }],
      })[1].ok,
    ).toBeNull();
  });
});

describe("layouts", () => {
  it("lays out X's grid", () => {
    expect(xGrid(1)).toHaveLength(1);
    expect(xGrid(3)[0].row).toBe("span 2");
    expect(xGrid(7)).toHaveLength(4);
  });
  it("fills the profile grid", () => {
    const tiles = gridTiles("me", ["a", "b"], 6);
    expect(tiles.map((t) => t.kind)).toEqual([
      "current",
      "other",
      "other",
      "empty",
      "empty",
      "empty",
    ]);
  });
});

describe("Eastern Time", () => {
  it("converts winter (EST) and summer (EDT)", () => {
    expect(etToIso("2026-12-28T12:00")).toBe("2026-12-28T17:00:00.000Z");
    expect(etToIso("2026-07-04T09:30")).toBe("2026-07-04T13:30:00.000Z");
    expect(etToIso("nope")).toBeNull();
  });
  it("round-trips", () => {
    expect(isoToEt("2026-12-28T17:00:00.000Z")).toBe("2026-12-28T12:00");
    expect(isoToEt("2026-07-04T13:30:00.000Z")).toBe("2026-07-04T09:30");
  });
  it("handles the DST change days", () => {
    expect(isoToEt(etToIso("2026-03-08T12:00")!)).toBe("2026-03-08T12:00");
    expect(isoToEt(etToIso("2026-11-01T12:00")!)).toBe("2026-11-01T12:00");
  });
  it("labels like the design", () => {
    expect(goesLiveLabel("2026-12-28T17:00:00.000Z")).toBe("28 Dec, 12 pm ET");
    expect(goesLiveLabel("2026-12-28T14:30:00.000Z")).toBe("28 Dec, 9:30 am ET");
  });
});

it("first line for lists", () => {
  expect(firstLine("")).toBe("No caption yet");
  expect(firstLine("Hello\nworld")).toBe("Hello");
});

it("says when it was saved", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  expect(savedAgo("2026-12-10T11:59:30Z", now)).toBe("just now");
  expect(savedAgo("2026-12-10T11:58:00Z", now)).toBe("2 min ago");
  expect(savedAgo("2026-12-10T09:00:00Z", now)).toBe("3 h ago");
  expect(savedAgo("2026-12-01T17:00:00Z", now)).toBe("1 Dec");
});

describe("image size (CLAUDE.md rule 8, review exception)", () => {
  it("resizes to 1600 px on the long side, JPEG 0.85", () => {
    expect(MAX_IMAGE_SIDE).toBe(1600);
    expect(JPEG_QUALITY).toBe(0.85);
    expect(fitWithin(4320, 5400, MAX_IMAGE_SIDE)).toEqual({ width: 1280, height: 1600 });
    expect(fitWithin(3000, 2000, MAX_IMAGE_SIDE)).toEqual({ width: 1600, height: 1067 });
  });
  it("never enlarges a small image", () => {
    expect(fitWithin(1080, 1350, MAX_IMAGE_SIDE)).toEqual({ width: 1080, height: 1350 });
  });
});
