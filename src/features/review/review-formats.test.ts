import { describe, expect, it } from "vitest";
import {
  autoFormat,
  captionFor,
  FORMATS,
  formatProblems,
  saveBlockers,
  formatReason,
  mainCaptionPlatforms,
  normalizePlatforms,
  platformsAfterAdd,
  normalizeUrl,
  overLimitPer,
  pickView,
  platformBlocked,
  pollFooter,
  pollProblems,
  previewViews,
  viewLabel,
  resolveFormat,
  resolveFormats,
  reviewChecks,
  threadCheck,
  domainOf,
  type LinkCard,
  partMediaProblem,
} from "./review-formats";
import type { MediaType } from "./review-rules";

const m = (type: MediaType, width: number | null = 1080, height: number | null = 1350) => ({
  type,
  width,
  height,
});
const images = (n: number, w = 1080, h = 1350) => Array.from({ length: n }, () => m("image", w, h));
const NONE: ReturnType<typeof m>[] = [];
const VIDEO = [m("video", 1080, 1920)];
const PDF = [{ type: "pdf" as const, width: 612, height: 792, pages: 12 }];

describe("picking the format from the media", () => {
  it("Instagram: Post, Carousel, Reel; nothing without media", () => {
    expect(autoFormat("instagram", images(1))).toBe("post");
    expect(autoFormat("instagram", images(2))).toBe("carousel");
    expect(autoFormat("instagram", images(20))).toBe("carousel");
    expect(autoFormat("instagram", VIDEO)).toBe("reel");
    expect(autoFormat("instagram", NONE)).toBeNull();
  });
  it("Facebook: Text, Photo, Photos, Video", () => {
    expect(autoFormat("facebook", NONE)).toBe("text");
    expect(autoFormat("facebook", images(1))).toBe("photo");
    expect(autoFormat("facebook", images(3))).toBe("photos");
    expect(autoFormat("facebook", VIDEO)).toBe("video");
  });
  it("X: Text, Images, Video", () => {
    expect(autoFormat("x", NONE)).toBe("text");
    expect(autoFormat("x", images(1))).toBe("images");
    expect(autoFormat("x", images(6))).toBe("images");
    expect(autoFormat("x", VIDEO)).toBe("video");
  });
  it("LinkedIn: Text, Image, Images, Document, Video", () => {
    expect(autoFormat("linkedin", NONE)).toBe("text");
    expect(autoFormat("linkedin", images(1))).toBe("image");
    expect(autoFormat("linkedin", images(2))).toBe("images");
    expect(autoFormat("linkedin", PDF)).toBe("document");
    expect(autoFormat("linkedin", VIDEO)).toBe("video");
  });
  it("TikTok: Video or Photo carousel", () => {
    expect(autoFormat("tiktok", VIDEO)).toBe("video");
    expect(autoFormat("tiktok", images(3))).toBe("photo");
    expect(autoFormat("tiktok", NONE)).toBeNull();
  });
  it("keeps a picked format while it fits, else goes back to the automatic one", () => {
    expect(resolveFormat("instagram", "story", VIDEO)).toBe("story");
    expect(resolveFormat("instagram", "story", images(3))).toBe("story");
    expect(resolveFormat("instagram", "story", NONE)).toBeNull();
    expect(resolveFormat("facebook", "reel", VIDEO)).toBe("reel");
    expect(resolveFormat("facebook", "reel", images(1))).toBe("photo");
    expect(resolveFormat("x", "poll", NONE)).toBe("poll");
    expect(resolveFormat("x", "poll", images(1))).toBe("images");
    expect(resolveFormat("x", "thread", images(6))).toBe("thread");
    expect(resolveFormat("linkedin", "link", NONE)).toBe("link");
    expect(resolveFormat("linkedin", "post" as never, NONE)).toBe("text");
    expect(resolveFormats(["instagram", "x"], { x: "thread" }, images(2))).toEqual({
      instagram: "carousel",
      x: "thread",
    });
  });
  it("says why a format can't be picked", () => {
    expect(formatReason("x", "poll", images(1))).toBe("X polls can’t have images or video.");
    expect(formatReason("linkedin", "poll", VIDEO)).toBe(
      "LinkedIn polls can’t have images or video.",
    );
    expect(formatReason("instagram", "reel", images(1))).toBe("Needs a video.");
    expect(formatReason("instagram", "carousel", images(1))).toBe("Needs 2 or more images.");
    expect(formatReason("facebook", "link", images(1))).toMatch(/Remove the media/);
    expect(formatReason("linkedin", "document", images(1))).toBe("Needs a PDF.");
    expect(formatReason("tiktok", "photo", VIDEO)).toBe("Needs photos.");
    expect(formatReason("x", "thread", images(9))).toBeNull();
    expect(FORMATS.x).toEqual(["text", "images", "video", "poll", "thread", "link"]);
  });
});

describe("which platforms can take the post", () => {
  it("text-only posts go to Facebook, X and LinkedIn", () => {
    expect(platformBlocked("instagram", NONE)).toBe("Instagram needs a photo or a video.");
    expect(platformBlocked("tiktok", NONE)).toBe("TikTok needs a video or photos.");
    expect(platformBlocked("facebook", NONE)).toBeNull();
    expect(normalizePlatforms(["tiktok", "x", "instagram", "linkedin"], NONE)).toEqual([
      "x",
      "linkedin",
    ]);
  });
  it("TikTok takes photos now (photo mode)", () => {
    expect(normalizePlatforms(["tiktok", "instagram"], images(2))).toEqual(["instagram", "tiktok"]);
  });
  it("a PDF only goes to LinkedIn", () => {
    expect(normalizePlatforms(["instagram", "facebook", "x", "linkedin", "tiktok"], PDF)).toEqual([
      "linkedin",
    ]);
    expect(platformBlocked("x", PDF)).toMatch(/LinkedIn only/);
  });
  it("platformsAfterAdd: a PDF on an Instagram post ticks LinkedIn instead", () => {
    expect(platformsAfterAdd(["instagram"], PDF)).toEqual(["linkedin"]);
    expect(platformsAfterAdd(["instagram", "facebook"], PDF)).toEqual(["linkedin"]);
  });
  it("platformsAfterAdd: ticks stay when one of them can take it", () => {
    expect(platformsAfterAdd(["instagram", "linkedin"], PDF)).toEqual(["instagram", "linkedin"]);
    expect(platformsAfterAdd(["instagram"], images(2))).toEqual(["instagram"]);
  });
  it("platformsAfterAdd: nothing ticked stays nothing ticked (the person picks)", () => {
    expect(platformsAfterAdd([], PDF)).toEqual([]);
    expect(platformsAfterAdd([], images(2))).toEqual([]);
  });
});

describe("captions per platform", () => {
  it("uses the platform's edit, else the main caption", () => {
    expect(captionFor("x", "Main", { x: "Short" })).toBe("Short");
    expect(captionFor("facebook", "Main", { x: "Short" })).toBe("Main");
    expect(captionFor("x", "Main", { x: "" })).toBe("");
  });
  it("counts each platform's own caption against its limit", () => {
    const long = "a".repeat(300);
    expect(overLimitPer(["x", "instagram"], long, {})).toEqual([{ platform: "x", by: 20 }]);
    expect(overLimitPer(["x", "instagram"], long, { x: "fits" })).toEqual([]);
    // A Story has no caption.
    expect(overLimitPer(["instagram"], "a".repeat(2300), {}, { instagram: "story" })).toEqual([]);
    expect(
      mainCaptionPlatforms(["x", "facebook", "instagram"], { x: "own" }, { instagram: "story" }),
    ).toEqual(["facebook"]);
  });
});

describe("polls", () => {
  it("needs 2–4 options within each platform's length", () => {
    const poll = (options: string[]) => ({ options, x_days: 3, linkedin: "1w" as const });
    expect(pollProblems(poll(["Yes", ""]), ["x"]).count).toBe("Poll needs 2–4 options (has 1)");
    expect(pollProblems(poll(["Yes", "No"]), ["x"])).toEqual({ count: null, length: null });
    const long = "a".repeat(26);
    expect(pollProblems(poll(["Yes", long]), ["x"]).length).toBe("Option 2 is over X’s 25");
    expect(pollProblems(poll(["Yes", long]), ["linkedin"]).length).toBeNull();
    expect(pollProblems(poll(["Yes", "a".repeat(31)]), ["linkedin"]).length).toBe(
      "Option 2 is over LinkedIn’s 30",
    );
  });
  it("shows the footer the apps show", () => {
    expect(pollFooter("x", { options: [], x_days: 1, linkedin: "1w" })).toBe(
      "0 votes · 1 day left",
    );
    expect(pollFooter("x", { options: [], x_days: 7, linkedin: "1w" })).toBe(
      "0 votes · 7 days left",
    );
    expect(pollFooter("linkedin", { options: [], x_days: 1, linkedin: "2w" })).toBe(
      "0 votes • 2w left",
    );
  });
});

describe("X threads", () => {
  it("counts the parts and checks each one", () => {
    expect(
      threadCheck("One", [
        { text: "Two", media: [] },
        { text: "Three", media: [] },
      ]),
    ).toEqual({
      ok: true,
      label: "Thread: 3 parts",
    });
    expect(threadCheck("One", []).ok).toBe(false);
    expect(threadCheck("One", [{ text: "", media: [] }]).label).toBe("Thread part 2 is empty");
    // A part with only a photo isn't empty.
    expect(threadCheck("One", [{ text: "", media: [{ type: "image" }] }]).ok).toBe(true);
    expect(threadCheck("One", [{ text: "a".repeat(281), media: [] }]).label).toBe(
      "Thread part 2 is over 280",
    );
  });
  it("takes up to 4 images or one video per part", () => {
    expect(partMediaProblem(images(4))).toBeNull();
    expect(partMediaProblem(images(5))).toMatch(/Up to 4/);
    expect(partMediaProblem([...VIDEO, m("image")])).toMatch(/One video/);
  });
});

describe("links", () => {
  it("normalises addresses", () => {
    expect(normalizeUrl("obuhealth.com/glp1")).toBe("https://obuhealth.com/glp1");
    expect(normalizeUrl(" https://www.obuhealth.com ")).toBe("https://www.obuhealth.com/");
    expect(normalizeUrl("not a link")).toBeNull();
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUrl("localhost")).toBeNull();
    expect(domainOf("https://www.obuhealth.com/a")).toBe("obuhealth.com");
  });
});

describe("the View toggle follows the format (Round D: a profile view on every platform)", () => {
  it("Feed / Profile / Opened for posts on Instagram, Facebook, X and LinkedIn", () => {
    for (const p of ["instagram", "facebook", "x", "linkedin"] as const)
      expect(previewViews(p, p === "x" ? "text" : "photo")).toEqual([
        { view: "feed", enabled: true },
        { view: "profile", enabled: true },
        { view: "opened", enabled: true },
      ]);
  });
  it("TikTok: For You and Profile only", () => {
    expect(previewViews("tiktok", "video").map((v) => v.view)).toEqual(["feed", "profile"]);
    expect(viewLabel("feed", "tiktok")).toBe("For You");
    expect(viewLabel("feed", "instagram")).toBe("Feed");
    expect(viewLabel("profile", "x")).toBe("Profile");
  });
  it("Feed / Full screen for Stories (no profile), plus the profile for Instagram Reels", () => {
    expect(previewViews("instagram", "story").map((v) => v.view)).toEqual(["feed", "full"]);
    expect(previewViews("instagram", "reel").map((v) => v.view)).toEqual([
      "feed",
      "profile",
      "full",
    ]);
    expect(previewViews("facebook", "reel").map((v) => v.view)).toEqual(["feed", "full"]);
  });
  it("keeps the closest view when the format or platform changes", () => {
    expect(pickView("opened", "instagram", "story")).toBe("full");
    expect(pickView("full", "x", "text")).toBe("opened");
    expect(pickView("profile", "instagram", "story")).toBe("feed");
    expect(pickView("profile", "facebook", "photo")).toBe("profile");
    expect(pickView("opened", "tiktok", "video")).toBe("feed");
    expect(pickView("profile", "tiktok", "video")).toBe("profile");
  });
});

describe("checks under the preview follow the format", () => {
  const base = { caption: "Hello", platforms: ["instagram", "facebook", "linkedin"] as const };
  it("matches the design's happy case (Instagram carousel)", () => {
    expect(
      reviewChecks({
        ...base,
        platforms: [...base.platforms],
        platform: "instagram",
        media: images(6),
      }),
    ).toEqual([
      { id: "caption", ok: true, label: "Caption fits on all 3" },
      { id: "cover", ok: true, label: "Cover is 4:5" },
      { id: "slides", ok: true, label: "6 of 20 slides" },
    ]);
  });
  it("flags X over 4 images and suggests a thread", () => {
    const checks = reviewChecks({
      caption: "a".repeat(300),
      platforms: ["instagram", "x"],
      platform: "x",
      media: [m("image", 1000, 1000), ...images(6)],
    });
    expect(checks[0]).toEqual({ id: "caption", ok: false, label: "Caption too long for X" });
    expect(checks[2]).toEqual({
      id: "slides",
      ok: false,
      label: "X shows 4 of 7 images, use a Thread",
    });
  });
  it("Story and Reel want 9:16", () => {
    expect(
      reviewChecks({
        caption: "",
        platforms: ["instagram"],
        platform: "instagram",
        formats: { instagram: "story" },
        media: VIDEO,
      })[1],
    ).toEqual({ id: "shape", ok: true, label: "Story is 9:16" });
    expect(
      reviewChecks({
        caption: "",
        platforms: ["instagram"],
        platform: "instagram",
        formats: { instagram: "reel" },
        media: [m("video", 1080, 1350)],
      })[1],
    ).toEqual({ id: "shape", ok: false, label: "Reel is 4:5, 9:16 fills the screen" });
    expect(
      reviewChecks({
        caption: "",
        platforms: ["tiktok"],
        platform: "tiktok",
        media: [m("video", null, null)],
      })[1].ok,
    ).toBeNull();
  });
  it("Poll has 2–4 options; options fit", () => {
    const checks = reviewChecks({
      caption: "Which?",
      platforms: ["x", "linkedin"],
      platform: "x",
      formats: { x: "poll", linkedin: "poll" },
      media: NONE,
      poll: { options: ["Walks", "Weights", "a".repeat(27)], x_days: 1, linkedin: "1w" },
    });
    expect(checks.slice(1)).toEqual([
      { id: "poll", ok: true, label: "Poll has 3 options" },
      { id: "options", ok: false, label: "Option 3 is over X’s 25" },
    ]);
  });
  it("Thread: N parts", () => {
    expect(
      reviewChecks({
        caption: "1/",
        platforms: ["x"],
        platform: "x",
        formats: { x: "thread" },
        media: NONE,
        thread: [
          { text: "2/", media: [] },
          { text: "3/", media: [] },
        ],
      })[1],
    ).toEqual({ id: "thread", ok: true, label: "Thread: 3 parts" });
  });
  it("Link card, or the domain when the page couldn't be read", () => {
    const link: LinkCard = {
      url: "https://obuhealth.com/",
      domain: "obuhealth.com",
      title: "OBU",
      image: null,
    };
    const at = (l: LinkCard | null) =>
      reviewChecks({
        caption: "Read",
        platforms: ["linkedin"],
        platform: "linkedin",
        formats: { linkedin: "link" },
        media: NONE,
        link: l,
      })[1];
    expect(at(link)).toEqual({ id: "link", ok: true, label: "Link card: obuhealth.com" });
    expect(at({ ...link, title: null }).ok).toBeNull();
    expect(at(null)).toEqual({ id: "link", ok: false, label: "Add the link" });
  });
  it("Document: N pages (LinkedIn takes 300)", () => {
    const doc = (pages: number) =>
      reviewChecks({
        caption: "Deck",
        platforms: ["linkedin"],
        platform: "linkedin",
        media: [{ ...PDF[0], pages }],
      })[1];
    expect(doc(12)).toEqual({ id: "document", ok: true, label: "Document: 12 pages" });
    expect(doc(301).ok).toBe(false);
  });
  it("is neutral with nothing to check", () => {
    expect(
      reviewChecks({ caption: "", platforms: [], platform: null, media: [] }).map((c) => c.ok),
    ).toEqual([null, null]);
  });
});

describe("what blocks “Add to review link”", () => {
  const input = {
    caption: "Hello",
    platforms: ["x" as const],
    media: NONE,
  };
  it("nothing for a plain text post", () => {
    expect(formatProblems(input)).toEqual([]);
    expect(formatProblems({ ...input, caption: "" })).toEqual([
      "Write the caption for the text post",
    ]);
  });
  it("a link format needs the link, a poll its options, a thread its parts", () => {
    expect(formatProblems({ ...input, formats: { x: "link" } })).toEqual(["Add the link"]);
    expect(
      formatProblems({
        ...input,
        formats: { x: "poll" },
        poll: { options: ["a", ""], x_days: 1, linkedin: "1w" },
      }),
    ).toEqual(["Poll needs 2–4 options (has 1)"]);
    expect(formatProblems({ ...input, formats: { x: "thread" }, thread: [] })).toEqual([
      "Thread: 1 part, add a second",
    ]);
  });
  it("a caption over any platform's own limit, each platform named with its limit", () => {
    expect(formatProblems({ ...input, captions: { x: "a".repeat(281) } })).toEqual([
      "Caption is over X’s 280 limit",
    ]);
    expect(
      formatProblems({
        ...input,
        platforms: ["x", "linkedin"],
        caption: "a".repeat(3001),
      }),
    ).toEqual(["Caption is over X’s 280 limit", "Caption is over LinkedIn’s 3,000 limit"]);
  });
  it("lists every problem, not just the first", () => {
    expect(
      formatProblems({
        ...input,
        platforms: ["x", "linkedin"],
        caption: "",
        formats: { x: "poll", linkedin: "link" },
        poll: { options: ["a"], x_days: 1, linkedin: "1w" },
      }),
    ).toEqual([
      "Add the link",
      "Poll needs 2–4 options (has 1)",
      "Write the poll question in the caption",
    ]);
  });
});

describe("why the save buttons are off", () => {
  const IMG = [{ type: "image" as const, width: 1080, height: 1350 }];
  const base = {
    uploading: false,
    failed: false,
    hasContent: true,
    ticked: ["x" as const],
    linkId: "link-1",
    format: { caption: "Hello", platforms: ["x" as const], media: NONE },
  };
  it("nothing when the post is ready", () => {
    expect(saveBlockers(base)).toEqual({ add: [], draft: [] });
  });
  it("a draft only waits for uploads and needs something in it", () => {
    const b = saveBlockers({ ...base, uploading: true, failed: true, linkId: null });
    expect(b.draft).toEqual(["Wait for uploads to finish", "Remove the files that didn’t upload"]);
    expect(b.add).toEqual([...b.draft, "Pick a review link"]);
    expect(
      saveBlockers({ ...base, hasContent: false, format: { ...base.format, caption: "" } }).draft,
    ).toEqual(["Add media or write a caption"]);
  });
  it("the ticked platforms that can't take the post say why, when none is left", () => {
    expect(
      saveBlockers({
        ...base,
        ticked: ["instagram", "tiktok"],
        format: { ...base.format, platforms: [] },
      }).add,
    ).toEqual(["Instagram needs a photo or a video", "TikTok needs a video or photos"]);
    expect(
      saveBlockers({ ...base, ticked: [], format: { ...base.format, platforms: [] } }).add,
    ).toEqual(["Pick at least one platform"]);
  });
  it("every save needs at least one platform (Polish round: none is ticked on a new post)", () => {
    const b = saveBlockers({ ...base, ticked: [], format: { ...base.format, platforms: [] } });
    expect(b.draft).toEqual(["Pick at least one platform"]);
    expect(b.add).toEqual(["Pick at least one platform"]);
  });
  it("its own media left empty blocks sending, not a draft", () => {
    const b = saveBlockers({
      ...base,
      ticked: ["instagram", "facebook"],
      format: { ...base.format, own: { facebook: [] } },
    });
    expect(b.draft).toEqual([]);
    expect(b.add).toContain("Add Facebook’s own media, or switch it to Main media");
  });
  it("a ticked platform the media rules out doesn't block when another can take it", () => {
    expect(saveBlockers({ ...base, ticked: ["instagram", "x"] }).add).toEqual([]);
  });
  it("format problems, then the review link, in that order", () => {
    expect(
      saveBlockers({
        ...base,
        linkId: null,
        format: { caption: "a".repeat(281), platforms: ["x", "instagram"], media: IMG },
      }).add,
    ).toEqual(["Caption is over X’s 280 limit", "Pick a review link"]);
  });
});

describe("versions with their own media (Round B1)", () => {
  const video = [m("video", 1080, 1920)];
  it("a platform with its own media is checked and formatted with it", () => {
    // Main media: 2 images. TikTok has its own video, X its own single image.
    const own = { tiktok: video, x: images(1) };
    expect(normalizePlatforms(["instagram", "tiktok"], NONE, own)).toEqual(["tiktok"]);
    expect(resolveFormats(["instagram", "tiktok", "x"], {}, images(2), own)).toEqual({
      instagram: "carousel",
      tiktok: "video",
      x: "images",
    });
  });
  it("the checks on a tab use that version's media", () => {
    const checks = reviewChecks({
      platform: "tiktok",
      platforms: ["instagram", "tiktok"],
      caption: "Hi",
      media: images(2),
      own: { tiktok: video },
    });
    expect(checks.find((c) => c.id === "shape")).toMatchObject({
      ok: true,
      label: "Video is 9:16",
    });
  });
  it("a ticked platform blocked by its own media says why", () => {
    const blockers = saveBlockers({
      uploading: false,
      failed: false,
      hasContent: true,
      ticked: ["tiktok"],
      linkId: "l",
      format: { platforms: [], caption: "Hi", media: images(1), own: { tiktok: [] } },
    });
    expect(blockers.add).toContain("TikTok needs a video or photos");
  });
});
