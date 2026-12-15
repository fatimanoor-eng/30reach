import { describe, expect, it } from "vitest";
import type { PostDraft, ReviewPost, ReviewVersion } from "./review-api";
import {
  approvedConfirm,
  needsLine,
  offLine,
  pendingResets,
  resetLine,
  versionLine,
} from "./version-rules";

const img = (n: number) => ({
  path: `c/p/${n}.jpg`,
  type: "image" as const,
  width: 1080,
  height: 1350,
});
const version = (over: Partial<ReviewVersion>): ReviewVersion => ({
  platform: "instagram",
  format: "carousel",
  caption: null,
  media: null,
  poll: null,
  thread: [],
  link: null,
  sound: null,
  status: "to_review",
  decided_by_name: null,
  decided_at: null,
  changed_after_approval: false,
  position: 0,
  updated_at: "2026-12-14T10:00:00Z",
  ...over,
});
const saved = {
  id: "p",
  title: null,
  caption: "Main",
  media: [img(1), img(2)],
  goes_live_at: null,
  versions: [
    version({ platform: "instagram", status: "approved" }),
    version({ platform: "x", status: "changes", format: "images", media: [img(3)] }),
  ],
} as unknown as ReviewPost;
const draft = (over: Partial<PostDraft> = {}): PostDraft => ({
  id: "p",
  review_link_id: null,
  title: null,
  caption: "Main",
  media: [img(1), img(2)],
  goes_live_at: null,
  status: "in_review",
  kind: "post",
  versions: saved.versions.map(
    ({ platform, format, caption, media, poll, thread, link, sound, position }) => ({
      platform,
      format,
      caption,
      media,
      poll,
      thread,
      link,
      sound,
      position,
    }),
  ),
  ...over,
});

describe("versionLine (24c rows)", () => {
  it("format and where its media comes from", () => {
    expect(versionLine("instagram", "carousel", { own: false, files: 6, parts: 0 })).toBe(
      "Carousel · main media",
    );
    expect(versionLine("x", "thread", { own: true, files: 2, parts: 2 })).toBe(
      "Thread · 3 parts · own media",
    );
    expect(versionLine("facebook", "text", { own: false, files: 0, parts: 0 })).toBe("Text");
    expect(versionLine("tiktok", "photo", { own: false, files: 3, parts: 0 })).toBe(
      "Photo carousel · main media",
    );
  });
});

describe("off rows", () => {
  it("say what the platform needs only when the main media can't go there", () => {
    expect(offLine("tiktok", [])).toBe("Off · needs a video or photos");
    expect(offLine("tiktok", [img(1)])).toBe("Off");
    expect(offLine("facebook", [{ type: "pdf" }])).toBe(
      "Off · a PDF posts to LinkedIn only (as a document)",
    );
    expect(needsLine("instagram", [])).toBe("needs a photo or a video");
    expect(needsLine("linkedin", [{ type: "pdf" }])).toBeNull();
  });
});

describe("pendingResets and the save line", () => {
  it("nothing for a new post or no change", () => {
    expect(pendingResets(null, draft())).toEqual({ platforms: [], approved: [] });
    expect(pendingResets(saved, draft())).toEqual({ platforms: [], approved: [] });
  });
  it("a main caption edit sends back the versions using it; Instagram was approved", () => {
    expect(pendingResets(saved, draft({ caption: "New" }))).toEqual({
      platforms: ["instagram", "x"],
      approved: ["instagram"],
    });
  });
  it("the line", () => {
    expect(resetLine(["instagram"], 4, "Doug")).toBe(
      "Saving sends Instagram back to Doug as “To review”. Other versions stay as they are.",
    );
    expect(resetLine(["instagram", "x", "linkedin"], 4, null)).toBe(
      "Saving sends Instagram, X and LinkedIn back to the client as “To review”. Other versions stay as they are.",
    );
    expect(resetLine(["instagram", "x"], 2, "Doug")).toBe(
      "Saving sends every version back to Doug as “To review”.",
    );
    expect(resetLine([], 2, "Doug")).toBe("");
  });
  it("the confirm", () => {
    expect(approvedConfirm(["instagram"], "Doug")).toEqual({
      title: "Send Instagram back to Doug?",
      description:
        "Doug approved it. Saving sends it back as “To review”, marked “Changed after approval”.",
    });
    expect(approvedConfirm(["instagram", "facebook"], null).description).toBe(
      "The client approved them. Saving sends them back as “To review”, marked “Changed after approval”.",
    );
  });
});
