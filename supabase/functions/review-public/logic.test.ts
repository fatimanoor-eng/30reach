import { describe, expect, it } from "vitest";
import {
  byGoLive,
  canChangeNote,
  keyHash,
  markMine,
  cleanBox,
  clientNotes,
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
  withClient,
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
      noteKey: null,
    });
    for (const token of ["", "short", "a".repeat(42), `${"a".repeat(42)}!`, 12, null])
      expect(parseRequest({ action: "load", token })).toEqual({
        error: "bad_request",
        field: "token",
      });
  });

  it("Round F: profile needs a token and one of the five platforms", () => {
    expect(parseRequest({ action: "profile", token: TOKEN, platform: "tiktok" })).toEqual({
      action: "profile",
      token: TOKEN,
      platform: "tiktok",
      preview: false,
    });
    expect(
      parseRequest({ action: "profile", token: TOKEN, platform: "x", preview: true }),
    ).toMatchObject({ preview: true });
    for (const platform of [undefined, "", "youtube", "all", 3])
      expect(parseRequest({ action: "profile", token: TOKEN, platform })).toEqual({
        error: "bad_request",
        field: "platform",
      });
    expect(parseRequest({ action: "profile", token: "bad", platform: "x" })).toEqual({
      error: "bad_request",
      field: "token",
    });
  });

  it("reads the opened mark, the name and the preview flag on load", () => {
    expect(
      parseRequest({ action: "load", token: TOKEN, opened: true, name: "  Doug ", preview: true }),
    ).toEqual({
      action: "load",
      token: TOKEN,
      opened: true,
      name: "Doug",
      preview: true,
      noteKey: null,
    });
    // Only a real `true` counts; a bad or too long name is dropped, not an error.
    expect(
      parseRequest({
        action: "load",
        token: TOKEN,
        opened: "yes",
        name: "x".repeat(61),
        preview: 1,
      }),
    ).toEqual({
      action: "load",
      token: TOKEN,
      opened: false,
      name: null,
      preview: false,
      noteKey: null,
    });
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
      box: null,
      view: null,
      platform: null,
      trap: false,
      noteKey: null,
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

// ───────────────────────────────────────────── Round C
describe("Round C: boxes and views", () => {
  const comment = (over: Record<string, unknown>) =>
    parseRequest({
      action: "comment",
      token: TOKEN,
      post_id: POST,
      name: "D",
      body: "Hi",
      ...over,
    });

  it("a box: the pin is its top-left corner, w and h in %", () => {
    expect(comment({ pin_x: 10, pin_y: 20, box_w: 30.456, box_h: 15, view: "feed" })).toMatchObject(
      {
        pin: { x: 10, y: 20 },
        box: { w: 30.46, h: 15 },
        view: "feed",
      },
    );
  });
  it("both sides or neither, on a pin", () => {
    expect(comment({ pin_x: 10, pin_y: 20, box_w: 30 })).toEqual({
      error: "bad_request",
      field: "box",
    });
    expect(comment({ box_w: 30, box_h: 30 })).toEqual({ error: "bad_request", field: "box" });
    expect(comment({ pin_x: 10, pin_y: 20, box_w: "30", box_h: 3 })).toEqual({
      error: "bad_request",
      field: "box",
    });
  });
  it("at least 1 % each way, and inside the media", () => {
    expect(cleanBox({ x: 10, y: 10 }, 0.5, 20)).toBeUndefined();
    expect(cleanBox({ x: 80, y: 10 }, 25, 20)).toBeUndefined();
    expect(cleanBox({ x: 10, y: 90 }, 20, 10.5)).toBeUndefined();
    expect(cleanBox({ x: 80, y: 90 }, 20, 10)).toEqual({ w: 20, h: 10 });
    expect(cleanBox({ x: 1, y: 1 }, null, undefined)).toBeNull();
  });
  it("a view is one of the screens, or none", () => {
    expect(comment({ view: "page_desktop" })).toMatchObject({ view: "page_desktop" });
    expect(comment({ view: "timeline" })).toEqual({ error: "bad_request", field: "view" });
  });
  it("decide carries the box and view of its note", () => {
    expect(
      parseRequest({
        action: "decide",
        token: TOKEN,
        post_id: POST,
        name: "D",
        decision: "changes",
        note: "Brighter",
        platform: "instagram",
        seen: {},
        pin_x: 5,
        pin_y: 5,
        box_w: 10,
        box_h: 10,
        view: "post",
      }),
    ).toMatchObject({ box: { w: 10, h: 10 }, view: "post" });
  });
});

describe("Round C: the notes the client may see", () => {
  const R1 = { id: "r1", number: 1, kind: "internal" as const };
  const R2 = { id: "r2", number: 2, kind: "client" as const };
  const R3 = { id: "r3", number: 3, kind: "client" as const };
  const note = (id: string, round_id: string | null, over: Record<string, unknown> = {}) => ({
    id,
    round_id,
    parent_id: null as string | null,
    hidden_from_client: false,
    body: id,
    ...over,
  });

  it("never an internal round's notes, resolved or not", () => {
    const notes = [note("a", "r1"), note("b", "r1", { resolved_at: "2026-12-10T00:00:00Z" })];
    expect(clientNotes(notes, [R1, R2], "r2")).toEqual([]);
  });
  it("the current client round's notes, marked current, without the team's flags", () => {
    expect(clientNotes([note("a", "r2")], [R1, R2], "r2")).toEqual([
      { id: "a", parent_id: null, body: "a", round: 2, current: true },
    ]);
  });
  it("earlier client rounds stay, read-only (current: false)", () => {
    const out = clientNotes([note("a", "r2"), note("b", "r3")], [R1, R2, R3], "r3");
    expect(out.map((n) => [n.id, n.round, n.current])).toEqual([
      ["a", 2, false],
      ["b", 3, true],
    ]);
  });
  it("never a hidden note, nor a reply under one", () => {
    const notes = [
      note("a", "r2", { hidden_from_client: true }),
      note("a1", "r2", { parent_id: "a" }),
      note("b", "r2"),
      note("b1", "r2", { parent_id: "b", hidden_from_client: true }),
      note("b2", "r2", { parent_id: "b" }),
    ];
    expect(clientNotes(notes, [R1, R2], "r2").map((n) => n.id)).toEqual(["b", "b2"]);
  });
  it("a reply under an internal note never shows", () => {
    const notes = [note("a", "r1"), note("a1", "r2", { parent_id: "a" })];
    expect(clientNotes(notes, [R1, R2], "r2")).toEqual([]);
  });
  it("a draft's notes (no round) never show", () => {
    expect(clientNotes([note("a", null)], [R1, R2], "r2")).toEqual([]);
  });
  it("a link still in its internal round shows nothing", () => {
    expect(clientNotes([note("a", "r2")], [R1, R2], "r1")).toEqual([]);
    expect(clientNotes([note("a", "r2")], [R1, R2], null)).toEqual([]);
  });
  it("a note from a later round than the current one never shows", () => {
    expect(clientNotes([note("a", "r3")], [R1, R2, R3], "r2")).toEqual([]);
  });
});

describe("Round C: the client writes only while the link is with them", () => {
  const R1 = { id: "r1", number: 1, kind: "internal" as const };
  const R2 = { id: "r2", number: 2, kind: "client" as const };
  it("a client round: yes", () => {
    expect(withClient([R1, R2], "r2")).toBe(true);
  });
  it("still in Round 1 (internal), no round, or a round that isn't the link's: no", () => {
    expect(withClient([R1], "r1")).toBe(false);
    expect(withClient([R1, R2], "r1")).toBe(false);
    expect(withClient([R1, R2], null)).toBe(false);
    expect(withClient([R1], "r2")).toBe(false);
    expect(withClient([], "r2")).toBe(false);
  });
  it("15 Dec: a note left in Round 1 would never be shown, so the write must be refused first", () => {
    // What made "changes" + a note answer 500 after saving: the note lands in Round 1, clientNotes drops it.
    const note = { id: "n", round_id: "r1", parent_id: null, hidden_from_client: false };
    expect(clientNotes([note], [R1], "r1")).toEqual([]);
    expect(withClient([R1], "r1")).toBe(false);
  });
});

describe("Polish round: the client's own notes", () => {
  const KEY = "k".repeat(43);
  const NOTE = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

  it("reads a device key on load, comment and decide; a bad one is dropped", () => {
    expect(parseRequest({ action: "load", token: TOKEN, note_key: KEY })).toMatchObject({
      noteKey: KEY,
    });
    for (const bad of ["short", "k".repeat(65), `${"k".repeat(40)}!!!`, 5, null])
      expect(parseRequest({ action: "load", token: TOKEN, note_key: bad })).toMatchObject({
        noteKey: null,
      });
    expect(
      parseRequest({
        action: "comment",
        token: TOKEN,
        post_id: POST,
        name: "D",
        body: "Hi",
        note_key: KEY,
      }),
    ).toMatchObject({ noteKey: KEY });
    expect(
      parseRequest({
        action: "decide",
        token: TOKEN,
        post_id: POST,
        name: "D",
        decision: "approved",
        platform: "instagram",
        seen: { instagram: "2026-12-16T09:00:00+00:00" },
        note_key: KEY,
      }),
    ).toMatchObject({ noteKey: KEY });
  });

  it("edit_note needs the note, the key and the new words", () => {
    expect(
      parseRequest({
        action: "edit_note",
        token: TOKEN,
        note_id: NOTE,
        note_key: KEY,
        body: " New ",
      }),
    ).toEqual({ action: "edit_note", token: TOKEN, noteId: NOTE, noteKey: KEY, body: "New" });
    expect(
      parseRequest({
        action: "edit_note",
        token: TOKEN,
        note_id: "nope",
        note_key: KEY,
        body: "x",
      }),
    ).toEqual({ error: "bad_request", field: "note_id" });
    expect(
      parseRequest({
        action: "edit_note",
        token: TOKEN,
        note_id: NOTE,
        note_key: "short",
        body: "x",
      }),
    ).toEqual({ error: "bad_request", field: "note_key" });
    expect(
      parseRequest({ action: "edit_note", token: TOKEN, note_id: NOTE, note_key: KEY, body: "  " }),
    ).toEqual({ error: "bad_request", field: "body" });
  });

  it("delete_note needs the note and the key", () => {
    expect(
      parseRequest({ action: "delete_note", token: TOKEN, note_id: NOTE, note_key: KEY }),
    ).toEqual({ action: "delete_note", token: TOKEN, noteId: NOTE, noteKey: KEY, body: "" });
    expect(parseRequest({ action: "delete_note", token: TOKEN, note_id: NOTE })).toEqual({
      error: "bad_request",
      field: "note_key",
    });
  });

  it("hashes the key to 64 hex characters, the same each time", async () => {
    const a = await keyHash(KEY);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await keyHash(KEY)).toBe(a);
    expect(await keyHash("j".repeat(43))).not.toBe(a);
  });

  it("never sends the hash; marks the device's own notes", () => {
    const note = { id: "n", body: "Hi", client_key_hash: "abc" };
    expect(markMine(note, "abc")).toEqual({ id: "n", body: "Hi", mine: true });
    expect(markMine(note, "other")).toEqual({ id: "n", body: "Hi", mine: false });
    expect(markMine(note, null)).toEqual({ id: "n", body: "Hi", mine: false });
    expect(markMine({ id: "t", client_key_hash: null }, null)).toEqual({ id: "t", mine: false });
  });

  it("only its own open note, in this round, until the team replies", () => {
    const mine = {
      author_kind: "client" as const,
      client_key_hash: "h",
      round_id: "r2",
      parent_id: null,
      resolved_at: null,
    };
    expect(canChangeNote(mine, "h", "r2", [])).toBe("ok");
    expect(canChangeNote(mine, "h", "r2", [{ author_kind: "client" }])).toBe("ok");
    expect(canChangeNote(mine, "other", "r2", [])).toBe("not_yours");
    expect(canChangeNote({ ...mine, client_key_hash: null }, "h", "r2", [])).toBe("not_yours");
    expect(canChangeNote({ ...mine, author_kind: "team" }, "h", "r2", [])).toBe("not_yours");
    expect(canChangeNote({ ...mine, parent_id: "p" }, "h", "r2", [])).toBe("not_yours");
    expect(canChangeNote(mine, "h", "r3", [])).toBe("locked");
    expect(canChangeNote(mine, "h", null, [])).toBe("locked");
    expect(canChangeNote({ ...mine, resolved_at: "2026-12-16T09:00:00Z" }, "h", "r2", [])).toBe(
      "locked",
    );
    expect(canChangeNote(mine, "h", "r2", [{ author_kind: "team" }])).toBe("locked");
  });

  it("TikTok's sound comes from its version", () => {
    const row = (platform: string, sound: string | null): VersionRow =>
      ({
        platform,
        format: "video",
        caption: null,
        media: null,
        poll: null,
        thread: [],
        link: null,
        sound,
        status: "to_review",
        decided_by_name: null,
        decided_at: null,
        changed_after_approval: false,
        position: 0,
        updated_at: "2026-12-16T09:00:00+00:00",
      }) as VersionRow;
    expect(postFromVersions([row("instagram", null), row("tiktok", "Song A")]).sound).toBe(
      "Song A",
    );
    expect(postFromVersions([row("instagram", null)]).sound).toBeNull();
  });
});
