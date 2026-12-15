import { describe, expect, it } from "vitest";
import {
  approvedProgress,
  cleanName,
  dateFromExpiry,
  expiryFromDate,
  linkState,
  nextWaiting,
  pinNumbers,
  postsLine,
  postTitle,
  seenStamp,
  shortAgo,
  unreadCount,
  weekdayDay,
} from "./review-share";

describe("review link: titles and progress", () => {
  it("uses the title, else the caption's first line cut at ~60", () => {
    expect(postTitle({ title: "Hero post", caption: "x" })).toBe("Hero post");
    expect(
      postTitle({ title: "  ", caption: "What if hunger was never really the problem?\nMore" }),
    ).toBe("What if hunger was never really the problem?");
    const long = "a".repeat(80);
    expect(Array.from(postTitle({ title: null, caption: long }))).toHaveLength(60);
    expect(postTitle({ title: null, caption: "" })).toBe("No caption yet");
  });

  it("counts approved posts", () => {
    const p = approvedProgress([
      { client_status: "approved" },
      { client_status: "waiting" },
      { client_status: "changes" },
      { client_status: "approved" },
    ]);
    expect(p).toMatchObject({ done: 2, total: 4, label: "2 of 4 approved", share: 0.5 });
    expect(approvedProgress([]).share).toBe(0);
  });

  it("moves on to the next post still waiting, wrapping round", () => {
    const posts = [
      { id: "a", client_status: "waiting" as const },
      { id: "b", client_status: "approved" as const },
      { id: "c", client_status: "approved" as const },
      { id: "d", client_status: "waiting" as const },
    ];
    expect(nextWaiting(posts, "b")?.id).toBe("d");
    expect(nextWaiting(posts, "d")?.id).toBe("a");
    expect(nextWaiting(posts, "a")?.id).toBe("d");
    expect(nextWaiting([{ id: "a", client_status: "approved" as const }], "a")).toBeNull();
  });
});

describe("review link: comments", () => {
  const c = (id: string, kind: "team" | "client", at: string, pin = false) => ({
    id,
    author_kind: kind,
    created_at: at,
    pin_x: pin ? 10 : null,
  });

  it("counts client comments since I last looked", () => {
    const list = [
      c("1", "client", "2026-12-11T10:00:00Z"),
      c("2", "team", "2026-12-11T11:00:00Z"),
      c("3", "client", "2026-12-11T12:00:00Z"),
    ];
    expect(unreadCount(list, undefined)).toBe(2);
    expect(unreadCount(list, "2026-12-11T11:30:00Z")).toBe(1);
    expect(unreadCount(list, "2026-12-11T12:00:00Z")).toBe(0);
  });

  it("numbers pins in the order they were made", () => {
    const n = pinNumbers([
      c("b", "client", "2026-12-11T12:00:00Z", true),
      c("x", "team", "2026-12-11T11:00:00Z"),
      c("a", "client", "2026-12-11T10:00:00Z", true),
    ]);
    expect([...n]).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });
});

describe("review link: dates and state", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");

  it("knows when a link works", () => {
    expect(linkState({ expires_at: "2026-12-24T00:00:00Z", revoked_at: null }, now)).toBe("open");
    expect(linkState({ expires_at: "2026-12-10T00:00:00Z", revoked_at: null }, now)).toBe(
      "expired",
    );
    expect(
      linkState({ expires_at: "2026-12-24T00:00:00Z", revoked_at: "2026-12-11T00:00:00Z" }, now),
    ).toBe("revoked");
  });

  it("ends a link at the end of the chosen day (ET), and reads it back", () => {
    const winter = expiryFromDate("2026-12-24")!;
    expect(dateFromExpiry(winter)).toBe("2026-12-24");
    expect(winter).toBe("2026-12-25T04:59:00.000Z");
    const summer = expiryFromDate("2027-07-04")!;
    expect(summer).toBe("2027-07-05T03:59:00.000Z");
    expect(dateFromExpiry(summer)).toBe("2027-07-04");
    expect(expiryFromDate("24/12/2026")).toBeNull();
  });

  it("writes the list's dates", () => {
    expect(weekdayDay("2026-12-28T17:00:00Z")).toBe("Mon 28 Dec");
    expect(
      postsLine([
        { goes_live_at: "2027-01-10T17:00:00Z" },
        { goes_live_at: "2026-12-14T17:00:00Z" },
        { goes_live_at: null },
      ]),
    ).toBe("3 posts · 14 Dec to 10 Jan");
    expect(postsLine([{ goes_live_at: null }])).toBe("1 post");
  });

  it("writes comment times like 22a", () => {
    expect(shortAgo("2026-12-11T11:59:30Z", now)).toBe("now");
    expect(shortAgo("2026-12-11T11:40:00Z", now)).toBe("20 min");
    expect(shortAgo("2026-12-11T10:00:00Z", now)).toBe("2 h");
    expect(shortAgo("2026-12-09T12:00:00Z", now)).toBe("2 d");
    expect(shortAgo("2026-11-20T12:00:00Z", now)).toBe("20 Nov");
  });

  it("tidies a typed name", () => {
    expect(cleanName("  Doug   O ")).toBe("Doug O");
    expect(cleanName("x".repeat(70))).toHaveLength(60);
  });
});

describe("seenStamp", () => {
  const now = Date.parse("2026-12-15T09:00:00Z");
  it("is now when every comment is older", () => {
    expect(seenStamp(now, [{ created_at: "2026-12-14T09:00:00Z" }])).toBe(
      "2026-12-15T09:00:00.000Z",
    );
    expect(seenStamp(now, [])).toBe("2026-12-15T09:00:00.000Z");
  });
  it("is the newest comment when the server's clock runs ahead, so it reads as seen", () => {
    const comments = [
      { created_at: "2026-12-15T09:00:04Z" },
      { created_at: "2026-12-15T08:00:00Z" },
    ];
    const at = seenStamp(now, comments);
    expect(at).toBe("2026-12-15T09:00:04.000Z");
    expect(
      unreadCount(
        comments.map((c) => ({ ...c, author_kind: "client" as const })),
        at,
      ),
    ).toBe(0);
  });
});
