import { describe, expect, it } from "vitest";
import {
  actorName,
  groupByDay,
  isFromBlip,
  noteLine,
  type NotificationRow,
  rowText,
  targetOf,
  timeLabel,
} from "./notify-format";

const base: NotificationRow = {
  id: "n1",
  type: "mention",
  actor_id: "u1",
  client_id: "c1",
  card_id: "k1",
  idea_id: null,
  comment_id: null,
  title: "Holiday eating, no guilt",
  detail: null,
  link: "/calendar?date=2026-12-01&card=k1",
  read_at: null,
  created_at: "2026-11-30T10:00:00Z",
  actor: { full_name: "Ryan Lee", email: "ryan@example.com" },
};

describe("row text (20a)", () => {
  it("names the person and what it's about", () => {
    expect(rowText(base)).toBe("Ryan mentioned you on Holiday eating, no guilt");
    expect(
      rowText({ ...base, type: "comment", idea_id: "i1", card_id: null, title: "Myth vs fact" }),
    ).toBe("Ryan commented on your idea Myth vs fact");
    expect(rowText({ ...base, type: "reply" })).toBe(
      "Ryan replied to your comment on Holiday eating, no guilt",
    );
    expect(rowText({ ...base, type: "card_sent", title: "Holiday code #2" })).toBe(
      "Ryan sent you Holiday code #2 to check",
    );
    expect(
      rowText({ ...base, type: "card_sent", title: "Holiday code #2", detail: "approve" }),
    ).toBe("Ryan sent you Holiday code #2 to approve");
  });

  it("review flow: the requester's note, and the reviewer's answer with theirs", () => {
    const post = {
      ...base,
      type: "card_sent" as const,
      card_id: null,
      title: "Myth post",
      link: "/studio/v1",
    };
    expect(rowText({ ...post, detail: "approve", note: "Check  the cover" })).toBe(
      "Ryan sent you the Studio post Myth post to approve “Check the cover”",
    );
    expect(rowText({ ...post, detail: "approved", note: "Love it" })).toBe(
      "Ryan approved Myth post “Love it”",
    );
    expect(rowText({ ...post, detail: "changes", note: "Darker cover" })).toBe(
      "Ryan asked for changes on Myth post “Darker cover”",
    );
    expect(rowText({ ...post, detail: "withdrawn" })).toBe(
      "Ryan deleted the Studio post Myth post (review cancelled)",
    );
    expect(noteLine({ type: "card_sent", note: " " })).toBeNull();
    expect(noteLine({ type: "comment", note: "x" })).toBeNull();
    expect(rowText({ ...post, type: "comment", link: "/studio/v1?comment=c1" })).toBe(
      "Ryan commented on the Studio post Myth post",
    );
  });

  it("Blip notices: title, then the detail", () => {
    const n = {
      ...base,
      type: "pull_finished" as const,
      actor_id: null,
      actor: null,
      title: "Your pull finished",
      detail: "214 posts from 6 brands, 71 credits",
    };
    expect(rowText(n)).toBe("Your pull finished: 214 posts from 6 brands, 71 credits");
    expect(isFromBlip(n)).toBe(true);
    expect(isFromBlip(base)).toBe(false);
  });

  it("falls back for missing names", () => {
    expect(actorName({ full_name: null, email: "sara@x.com" })).toBe("Sara");
    expect(actorName(null)).toBe("Someone");
  });
});

describe("time and groups", () => {
  const now = new Date(2026, 10, 30, 15, 0);
  it("short mono times", () => {
    expect(timeLabel(new Date(2026, 10, 30, 14, 48).toISOString(), now)).toBe("12 min");
    expect(timeLabel(new Date(2026, 10, 30, 11, 0).toISOString(), now)).toBe("4 h");
    expect(timeLabel(new Date(2026, 10, 29, 23, 0).toISOString(), now)).toBe("Yesterday");
    expect(timeLabel(new Date(2026, 10, 28, 9, 0).toISOString(), now)).toBe("2 days ago");
    expect(timeLabel(new Date(2026, 10, 14, 9, 0).toISOString(), now)).toBe("14 Nov");
  });
  it("today first, then earlier; empty groups dropped", () => {
    const rows = [
      { created_at: new Date(2026, 10, 30, 9).toISOString() },
      { created_at: new Date(2026, 10, 29, 9).toISOString() },
    ];
    expect(groupByDay(rows, now).map((g) => [g.label, g.rows.length])).toEqual([
      ["Today", 1],
      ["Earlier", 1],
    ]);
    expect(groupByDay(rows.slice(1), now).map((g) => g.label)).toEqual(["Earlier"]);
  });
});

describe("where a row goes", () => {
  const slugs = (id: string) => (id === "c1" ? "abcu" : undefined);
  it("its own client", () => {
    expect(targetOf(base, slugs, "other")).toBe("/c/abcu/calendar?date=2026-12-01&card=k1");
  });
  it("team-wide notices open in the current client", () => {
    expect(targetOf({ client_id: null, link: "/usage" }, slugs, "other")).toBe("/c/other/usage");
  });
  it("never follows links outside the app", () => {
    expect(targetOf({ client_id: "c1", link: "https://evil.test" }, slugs, "x")).toBe(
      "/c/abcu/overview",
    );
    expect(targetOf({ client_id: "c1", link: "//evil.test" }, slugs, "x")).toBe("/c/abcu/overview");
  });
});
