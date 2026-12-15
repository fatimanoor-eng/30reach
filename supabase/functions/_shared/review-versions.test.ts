import { describe, expect, it } from "vitest";
import {
  approveAll,
  decideTargets,
  effectiveVersion,
  lastDecision,
  postStatus,
  sameJson,
  staleVersions,
  versionChanged,
  type VersionContent,
  type VersionStatus,
  versionsReset,
} from "./review-versions";

const img = (n: number) => ({ path: `c/p/${n}.jpg`, type: "image", width: 1080, height: 1350 });
const post = {
  title: null,
  caption: "Main caption",
  media: [img(1), img(2)],
  goes_live_at: "2026-12-28T17:00:00.000Z",
};
const version = (
  platform: string,
  status: VersionStatus,
  own: Partial<VersionContent> = {},
): VersionContent & { status: VersionStatus } => ({
  platform,
  format: "carousel",
  caption: null,
  media: null,
  poll: null,
  thread: [],
  link: null,
  status,
  ...own,
});

describe("effectiveVersion", () => {
  it("uses the main caption and media when the version has none", () => {
    const v = effectiveVersion(post, version("instagram", "to_review"));
    expect(v.caption).toBe("Main caption");
    expect(v.media).toEqual(post.media);
    expect(v).toMatchObject({ ownCaption: false, ownMedia: false });
  });
  it("uses the version's own caption and media", () => {
    const v = effectiveVersion(
      post,
      version("x", "to_review", { caption: "Short for X", media: [img(3)] }),
    );
    expect(v.caption).toBe("Short for X");
    expect(v.media).toEqual([img(3)]);
    expect(v).toMatchObject({ ownCaption: true, ownMedia: true });
  });
  it("an empty own caption is still its own", () => {
    expect(effectiveVersion(post, version("x", "to_review", { caption: "" })).caption).toBe("");
  });
});

describe("postStatus", () => {
  it("any changes asked wins", () => {
    expect(postStatus([{ status: "approved" }, { status: "changes" }])).toBe("changes");
  });
  it("approved only when every version is", () => {
    expect(postStatus([{ status: "approved" }, { status: "approved" }])).toBe("approved");
    expect(postStatus([{ status: "approved" }, { status: "to_review" }])).toBe("to_review");
  });
  it("no versions is to review", () => {
    expect(postStatus([])).toBe("to_review");
  });
});

describe("lastDecision", () => {
  const d = (at: string | null, name: string) => ({
    status: "approved" as const,
    decided_by_name: name,
    decided_at: at,
    changed_after_approval: false,
  });
  it("the newest decision", () => {
    expect(
      lastDecision([d("2026-12-14T10:00:00Z", "A"), d("2026-12-14T11:00:00Z", "B")]),
    ).toMatchObject({
      decided_by_name: "B",
    });
  });
  it("none decided", () => {
    expect(lastDecision([d(null, "A")])).toBeNull();
  });
});

describe("sameJson", () => {
  it("ignores key order and undefined keys", () => {
    expect(sameJson({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(sameJson({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameJson(null, undefined)).toBe(true);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
  });
});

describe("versionsReset (same cases as the triggers, scripts/check-review.mjs)", () => {
  const before = {
    post,
    versions: [
      version("instagram", "approved"),
      version("facebook", "approved", { caption: "Facebook's own" }),
      version("x", "changes", { media: [img(3)], format: "images" }),
      version("linkedin", "to_review"),
    ],
  };
  const after = (
    change: Partial<typeof post>,
    edit: (v: VersionContent) => VersionContent = (v) => v,
  ) => ({ post: { ...post, ...change }, versions: before.versions.map(edit) });

  it("nothing changed: nothing goes back", () => {
    expect(versionsReset(before, after({}))).toEqual([]);
  });
  it("one version's own caption: only it", () => {
    expect(
      versionsReset(
        before,
        after({}, (v) => (v.platform === "facebook" ? { ...v, caption: "New" } : v)),
      ),
    ).toEqual(["facebook"]);
  });
  it("main caption: only the decided versions using it", () => {
    expect(versionsReset(before, after({ caption: "New main" }))).toEqual(["instagram", "x"]);
  });
  it("main media: only the decided versions using it", () => {
    expect(versionsReset(before, after({ media: [img(2), img(1)] }))).toEqual([
      "instagram",
      "facebook",
    ]);
  });
  it("title or date: every decided version", () => {
    expect(versionsReset(before, after({ title: "Hunger" }))).toEqual([
      "instagram",
      "facebook",
      "x",
    ]);
    expect(versionsReset(before, after({ goes_live_at: "2026-12-29T17:00:00.000Z" }))).toEqual([
      "instagram",
      "facebook",
      "x",
    ]);
  });
  it("the same moment written differently is no change", () => {
    expect(versionsReset(before, after({ goes_live_at: "2026-12-28T17:00:00+00:00" }))).toEqual([]);
  });
  it("a format change, or going back to the main caption, is a change", () => {
    expect(
      versionsReset(
        before,
        after({}, (v) =>
          v.platform === "instagram"
            ? { ...v, format: "story" }
            : v.platform === "facebook"
              ? { ...v, caption: null }
              : v,
        ),
      ),
    ).toEqual(["instagram", "facebook"]);
  });
  it("a version turned off isn't listed", () => {
    expect(
      versionsReset(before, {
        post: { ...post, caption: "New main" },
        versions: before.versions.filter((v) => v.platform !== "instagram"),
      }),
    ).toEqual(["x"]);
  });
});

describe("approveAll", () => {
  it("Overnight 1.3: the versions still to review, not one with changes asked", () => {
    expect(
      approveAll([
        { platform: "instagram", status: "approved" },
        { platform: "x", status: "changes" },
        { platform: "linkedin", status: "to_review" },
      ]),
    ).toEqual(["linkedin"]);
  });
});

describe("Overnight 1.1: a profile item's parts", () => {
  it("a new image or bio sends the profile back; nothing changed keeps it", () => {
    const profile = { ...post, media: [{ ...img(1), part: "avatar" }], goes_live_at: null };
    const decided = [
      { ...version("linkedin"), format: "profile", status: "approved" as VersionStatus },
    ];
    expect(
      versionsReset(
        { post: profile, versions: decided },
        {
          post: { ...profile, media: [...profile.media, { ...img(2), part: "banner" }] },
          versions: decided,
        },
      ),
    ).toEqual(["linkedin"]);
    expect(
      versionsReset(
        { post: profile, versions: decided },
        { post: { ...profile, caption: "A new bio" }, versions: decided },
      ),
    ).toEqual(["linkedin"]);
    expect(
      versionsReset({ post: profile, versions: decided }, { post: profile, versions: decided }),
    ).toEqual([]);
  });
});

describe("Round B2: decideTargets", () => {
  const versions = [
    { platform: "instagram", status: "approved" as VersionStatus },
    { platform: "x", status: "changes" as VersionStatus },
    { platform: "linkedin", status: "to_review" as VersionStatus },
  ];
  it("one platform, either decision", () => {
    expect(decideTargets(versions, "x", "approved")).toEqual({ platforms: ["x"] });
    expect(decideTargets(versions, "linkedin", "changes")).toEqual({ platforms: ["linkedin"] });
  });
  it("all = the versions still to review, approving only", () => {
    expect(decideTargets(versions, "all", "approved")).toEqual({ platforms: ["linkedin"] });
    expect(decideTargets(versions, "all", "changes")).toEqual({ error: "decision" });
  });
  it("a platform the post doesn't have", () => {
    expect(decideTargets(versions, "tiktok", "approved")).toEqual({ error: "platform" });
  });
});

describe("Round B2: staleVersions", () => {
  const versions = [
    { platform: "instagram", updated_at: "2026-12-14T10:00:00.123+00:00" },
    { platform: "x", updated_at: "2026-12-14T11:00:00+00:00" },
  ];
  it("the same moment written either way is fresh", () => {
    expect(
      staleVersions(versions, ["instagram", "x"], {
        instagram: "2026-12-14T10:00:00.123Z",
        x: "2026-12-14T11:00:00+00:00",
      }),
    ).toEqual([]);
  });
  it("changed since, never seen, or gone is stale", () => {
    expect(
      staleVersions(versions, ["instagram", "x", "tiktok"], {
        instagram: "2026-12-14T09:59:00Z",
        tiktok: "2026-12-14T09:00:00Z",
      }),
    ).toEqual(["instagram", "x", "tiktok"]);
  });
  it("only the versions decided on are checked", () => {
    expect(staleVersions(versions, ["x"], { x: versions[1].updated_at })).toEqual([]);
  });
});

describe("Polish round: TikTok's sound", () => {
  const base = {
    format: "video",
    caption: null,
    media: null,
    poll: null,
    thread: [],
    link: null,
  };
  it("a changed sound is a change (it sends an approval back to review)", () => {
    expect(versionChanged({ ...base, sound: null }, { ...base, sound: "Song A" })).toBe(true);
    expect(versionChanged({ ...base, sound: "Song A" }, { ...base, sound: "Song B" })).toBe(true);
    expect(versionChanged({ ...base, sound: "Song A" }, { ...base, sound: "Song A" })).toBe(false);
    // Rows saved before the column: no sound either way.
    expect(versionChanged(base, { ...base, sound: null })).toBe(false);
  });
});
