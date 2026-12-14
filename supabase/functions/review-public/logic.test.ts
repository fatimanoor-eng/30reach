import { describe, expect, it } from "vitest";
import {
  byGoLive,
  cleanName,
  cleanPin,
  linkOpen,
  mediaPaths,
  overLimit,
  parseRequest,
  postFromVersions,
  publicMedia,
  shouldStampOpened,
  type VersionRow,
  versionPaths,
} from "./logic.ts";

const TOKEN = "a".repeat(43);
const POST = "3f2b8a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

describe("review-public requests", () => {
  it("needs a token that looks like one", () => {
    expect(parseRequest({ action: "load", token: TOKEN })).toEqual({
      action: "load",
      token: TOKEN,
      opened: false,
      name: null,
      preview: false,
    });
    for (const token of ["", "short", "a".repeat(42), `${"a".repeat(42)}!`, 12, null])
      expect(parseRequest({ action: "load", token })).toEqual({
        error: "bad_request",
        field: "token",
      });
  });

  it("reads the opened mark, the name and the preview flag on load", () => {
    expect(
      parseRequest({ action: "load", token: TOKEN, opened: true, name: "  Doug ", preview: true }),
    ).toEqual({ action: "load", token: TOKEN, opened: true, name: "Doug", preview: true });
    // Only a real `true` counts; a bad or too long name is dropped, not an error.
    expect(
      parseRequest({
        action: "load",
        token: TOKEN,
        opened: "yes",
        name: "x".repeat(61),
        preview: 1,
      }),
    ).toEqual({ action: "load", token: TOKEN, opened: false, name: null, preview: false });
  });

  it("reads a comment, with or without a pin", () => {
    expect(
      parseRequest({
        action: "comment",
        token: TOKEN,
        post_id: POST,
        name: "  Doug  ",
        body: " Could it say “appetite”? ",
        slide: 2,
        pin_x: 41.234,
        pin_y: 12,
      }),
    ).toEqual({
      action: "comment",
      token: TOKEN,
      postId: POST,
      name: "Doug",
      body: "Could it say “appetite”?",
      slide: 2,
      pin: { x: 41.23, y: 12 },
      platform: null,
      trap: false,
    });
    const plain = parseRequest({
      action: "comment",
      token: TOKEN,
      post_id: POST,
      name: "D",
      body: "Hi",
    });
    expect(plain).toMatchObject({ slide: 0, pin: null });
  });

  it("refuses bad comments", () => {
    const base = { action: "comment", token: TOKEN, post_id: POST, name: "Doug", body: "Hi" };
    expect(parseRequest({ ...base, post_id: "1" })).toMatchObject({ field: "post_id" });
    expect(parseRequest({ ...base, name: "  " })).toMatchObject({ field: "name" });
    expect(parseRequest({ ...base, name: "x".repeat(61) })).toMatchObject({ field: "name" });
    expect(parseRequest({ ...base, body: "" })).toMatchObject({ field: "body" });
    expect(parseRequest({ ...base, body: "x".repeat(2001) })).toMatchObject({ field: "body" });
    expect(parseRequest({ ...base, slide: -1 })).toMatchObject({ field: "slide" });
    expect(parseRequest({ ...base, slide: 1.5 })).toMatchObject({ field: "slide" });
    expect(parseRequest({ ...base, pin_x: 120, pin_y: 3 })).toMatchObject({ field: "pin" });
    expect(parseRequest({ ...base, pin_x: 20 })).toMatchObject({ field: "pin" });
    expect(parseRequest({ ...base, action: "delete" })).toMatchObject({ field: "action" });
  });

  it("marks the hidden field", () => {
    expect(
      parseRequest({
        action: "comment",
        token: TOKEN,
        post_id: POST,
        name: "Bot",
        body: "Buy now",
        website: "http://spam.test",
      }),
    ).toMatchObject({ trap: true });
  });

  it("approves without a note, asks for changes only with one", () => {
    const base = {
      action: "decide",
      token: TOKEN,
      post_id: POST,
      name: "Doug",
      platform: "instagram",
      seen: { instagram: "2026-12-14T10:00:00.123456+00:00" },
    };
    expect(parseRequest({ ...base, decision: "approved" })).toMatchObject({
      decision: "approved",
      note: "",
    });
    expect(parseRequest({ ...base, decision: "changes" })).toMatchObject({ field: "note" });
    expect(parseRequest({ ...base, decision: "changes", note: "   " })).toMatchObject({
      field: "note",
    });
    expect(
      parseRequest({
        ...base,
        decision: "changes",
        note: "Say appetite",
        slide: 1,
        pin_x: 5,
        pin_y: 6,
      }),
    ).toMatchObject({ decision: "changes", note: "Say appetite", slide: 1, pin: { x: 5, y: 6 } });
    expect(parseRequest({ ...base, decision: "maybe" })).toMatchObject({ field: "decision" });
  });

  it("Round B2: a decision names its platform (or all, approving only) and what the client saw", () => {
    const base = {
      action: "decide",
      token: TOKEN,
      post_id: POST,
      name: "Doug",
      decision: "approved",
    };
    const seen = { instagram: "2026-12-14T10:00:00.123456+00:00", x: "2026-12-14T11:00:00Z" };
    expect(parseRequest({ ...base, platform: "x", seen })).toMatchObject({
      platform: "x",
      seen,
    });
    expect(parseRequest({ ...base, platform: "all", seen })).toMatchObject({ platform: "all" });
    expect(parseRequest({ ...base, seen })).toMatchObject({ field: "platform" });
    expect(parseRequest({ ...base, platform: "myspace", seen })).toMatchObject({
      field: "platform",
    });
    expect(
      parseRequest({ ...base, decision: "changes", note: "Shorter", platform: "all", seen }),
    ).toMatchObject({ field: "decision" });
    expect(parseRequest({ ...base, platform: "x" })).toMatchObject({ field: "seen" });
    expect(parseRequest({ ...base, platform: "x", seen: [] })).toMatchObject({ field: "seen" });
    expect(parseRequest({ ...base, platform: "x", seen: { myspace: seen.x } })).toMatchObject({
      field: "seen",
    });
    expect(parseRequest({ ...base, platform: "x", seen: { x: "yesterday" } })).toMatchObject({
      field: "seen",
    });
    expect(parseRequest({ ...base, platform: "x", seen: {} })).toMatchObject({ platform: "x" });
  });

  it("Round B2: a comment may say which platform tab it was left on", () => {
    const base = { action: "comment", token: TOKEN, post_id: POST, name: "Doug", body: "Hi" };
    expect(parseRequest(base)).toMatchObject({ platform: null });
    expect(parseRequest({ ...base, platform: "linkedin" })).toMatchObject({ platform: "linkedin" });
    expect(parseRequest({ ...base, platform: "myspace" })).toMatchObject({ field: "platform" });
  });
});

describe("review-public rules", () => {
  const link = {
    id: "l",
    client_id: "c",
    name: "OBU · Week 3",
    expires_at: "2026-12-24T00:00:00Z",
    revoked_at: null,
  };
  const now = Date.parse("2026-12-11T12:00:00Z");

  it("opens a link until it is revoked or expires", () => {
    expect(linkOpen(link, now)).toBe(true);
    expect(linkOpen(null, now)).toBe(false);
    expect(linkOpen({ ...link, revoked_at: "2026-12-10T00:00:00Z" }, now)).toBe(false);
    expect(linkOpen(link, Date.parse("2026-12-24T00:00:00Z"))).toBe(false);
  });

  it("records the client opening the link, but not a reload or a team preview", async () => {
    let asked = 0;
    const team = (answer: boolean) => async () => {
      asked++;
      return answer;
    };
    expect(await shouldStampOpened({ opened: true, preview: false }, team(true))).toBe(true);
    expect(asked).toBe(0);
    expect(await shouldStampOpened({ opened: false, preview: false }, team(false))).toBe(false);
    expect(await shouldStampOpened({ opened: true, preview: true }, team(true))).toBe(false);
    // Someone who isn't on the team can't hide an open by saying "preview".
    expect(await shouldStampOpened({ opened: true, preview: true }, team(false))).toBe(true);
  });

  it("limits client comments to 10 a minute", () => {
    expect(overLimit(9)).toBe(false);
    expect(overLimit(10)).toBe(true);
  });

  it("cleans names and pins", () => {
    expect(cleanName(" Doug   O ")).toBe("Doug O");
    expect(cleanPin(null, null)).toBe(null);
    expect(cleanPin(0, 100)).toEqual({ x: 0, y: 100 });
    expect(cleanPin(Number.NaN, 2)).toBe(undefined);
  });

  it("gives files without their storage path", () => {
    const m = { path: "c/p/1.jpg", type: "image" as const, width: 1080, height: 1350 };
    expect(publicMedia(m, "p:0", new Map([["c/p/1.jpg", "https://signed"]]))).toEqual({
      key: "p:0",
      type: "image",
      width: 1080,
      height: 1350,
      url: "https://signed",
    });
    expect(mediaPaths({ media: [m], thread: [{ media: [{ ...m, path: "c/p/2.jpg" }] }] })).toEqual([
      "c/p/1.jpg",
      "c/p/2.jpg",
    ]);
  });

  it("orders posts by when they go live", () => {
    const p = (goes_live_at: string | null, created_at: string) => ({ goes_live_at, created_at });
    const list = [
      p(null, "2026-12-01"),
      p("2026-12-30", "2026-12-02"),
      p("2026-12-28", "2026-12-05"),
      p(null, "2026-11-30"),
    ].sort(byGoLive);
    expect(list.map((x) => x.goes_live_at ?? x.created_at)).toEqual([
      "2026-12-28",
      "2026-12-30",
      "2026-11-30",
      "2026-12-01",
    ]);
  });
});

describe("postFromVersions (Round B1)", () => {
  const v = (platform: string, over: Partial<VersionRow> = {}): VersionRow => ({
    platform,
    format: "carousel",
    caption: null,
    media: null,
    poll: null,
    thread: [],
    link: null,
    status: "to_review",
    decided_by_name: null,
    decided_at: null,
    changed_after_approval: false,
    position: 0,
    updated_at: "2026-12-14T09:00:00+00:00",
    ...over,
  });
  const img = { path: "c/p/3.jpg", type: "image" as const, width: 1, height: 1 };

  it("today's fields from the versions, in the usual order", () => {
    const out = postFromVersions([
      v("x", { format: "thread", caption: "X's own", thread: [{ text: "2", media: [img] }] }),
      v("instagram"),
      v("linkedin", { format: "images", media: [img] }),
    ]);
    expect(out.platforms).toEqual(["instagram", "x", "linkedin"]);
    expect(out.formats).toEqual({ instagram: "carousel", x: "thread", linkedin: "images" });
    expect(out.captions).toEqual({ x: "X's own" });
    expect(out.thread).toEqual([{ text: "2", media: [img] }]);
    expect(out.own).toEqual([{ platform: "linkedin", media: [img] }]);
    expect(versionPaths([v("x", { thread: [{ text: "2", media: [img] }] })])).toEqual([img.path]);
  });

  it("status: waiting until every version is approved; changes wins", () => {
    expect(postFromVersions([v("instagram", { status: "approved" }), v("x")]).client_status).toBe(
      "waiting",
    );
    expect(
      postFromVersions([
        v("instagram", {
          status: "approved",
          decided_by_name: "Doug",
          decided_at: "2026-12-14T10:00:00Z",
        }),
        v("x", { status: "approved", decided_by_name: "Dana", decided_at: "2026-12-14T11:00:00Z" }),
      ]),
    ).toMatchObject({ client_status: "approved", decided_by_name: "Dana" });
    expect(postFromVersions([v("instagram", { status: "changes" })]).client_status).toBe("changes");
  });

  it("Round B2: each version's decision and updated_at, in the usual order", () => {
    const out = postFromVersions([
      v("x", { status: "changes", decided_by_name: "Doug", decided_at: "2026-12-14T10:00:00Z" }),
      v("instagram", { status: "approved", updated_at: "2026-12-14T11:00:00+00:00" }),
    ]);
    expect(out.versions).toEqual([
      {
        platform: "instagram",
        status: "approved",
        decided_by_name: null,
        decided_at: null,
        changed_after_approval: false,
        updated_at: "2026-12-14T11:00:00+00:00",
      },
      {
        platform: "x",
        status: "changes",
        decided_by_name: "Doug",
        decided_at: "2026-12-14T10:00:00Z",
        changed_after_approval: false,
        updated_at: "2026-12-14T09:00:00+00:00",
      },
    ]);
  });

  it("changed after approval only while still to review", () => {
    expect(
      postFromVersions([v("instagram", { changed_after_approval: true })]).changed_after_approval,
    ).toBe(true);
    expect(
      postFromVersions([v("instagram", { status: "approved", changed_after_approval: true })])
        .changed_after_approval,
    ).toBe(false);
  });
});
