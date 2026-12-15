import { describe, expect, it } from "vitest";
import type { ReviewComment } from "./review-api";
import {
  authorsLine,
  currentRound,
  defaultMessage,
  hideLabel,
  internalState,
  notSentYet,
  placeLine,
  lookName,
  lookOf,
  ordinal,
  railGroups,
  roundName,
  sendSummary,
  sendTitle,
  type RoundLike,
} from "./round-rules";

const R1: RoundLike = { id: "r1", number: 1, kind: "internal" };
const R2: RoundLike = { id: "r2", number: 2, kind: "client" };
const R3: RoundLike = { id: "r3", number: 3, kind: "client" };
const ROUNDS = [R1, R2, R3];
const ME = "me-uid";

let seq = 0;
function note(over: Partial<ReviewComment> = {}): ReviewComment {
  seq += 1;
  return {
    id: `n${seq}`,
    post_id: "p1",
    author_name: "Ryan",
    author_kind: "team",
    body: "Fix this",
    slide: 0,
    pin_x: null,
    pin_y: null,
    box_w: null,
    box_h: null,
    view: null,
    platform: null,
    round_id: "r1",
    parent_id: null,
    hidden_from_client: false,
    mentions: [],
    edited_at: null,
    resolved_at: null,
    created_by: "ryan-uid",
    created_at: `2026-12-15T10:${String(seq).padStart(2, "0")}:00Z`,
    ...over,
  };
}

describe("round labels", () => {
  it("names the round in plain words, with the reviewer (Polish round)", () => {
    expect(roundName(R1, "Doug")).toBe("Internal review");
    expect(roundName(R2, "Doug")).toBe("With Doug");
    expect(roundName(R3, "Doug")).toBe("With Doug · 2nd look");
    expect(roundName({ id: "r4", number: 4, kind: "client" }, "Doug")).toBe("With Doug · 3rd look");
    expect(roundName({ id: "r5", number: 5, kind: "client" }, "Doug")).toBe("With Doug · 4th look");
    expect(roundName(R2, null)).toBe("With the client");
    expect(roundName(R2, "  ")).toBe("With the client");
  });

  it("counts looks from the first client round", () => {
    expect(lookOf(R1)).toBe(1);
    expect(lookOf(R2)).toBe(1);
    expect(lookOf(R3)).toBe(2);
    expect(lookName(2)).toBe("First look");
    expect(lookName(3)).toBe("2nd look");
    expect(lookName(4)).toBe("3rd look");
  });

  it("writes ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
      "101st",
      "111th",
    ]);
  });

  it("finds the link's current round", () => {
    expect(currentRound({ current_round_id: "r2" }, ROUNDS)).toBe(R2);
    expect(currentRound({ current_round_id: null }, ROUNDS)).toBeNull();
    expect(currentRound({ current_round_id: "r9" }, ROUNDS)).toBeNull();
    expect(currentRound(null, ROUNDS)).toBeNull();
  });
});

describe("Ready (no unresolved internal notes)", () => {
  const post = { id: "p1", status: "in_review" as const };

  it("is Ready with no notes, or only resolved ones", () => {
    expect(internalState(post, [], ROUNDS)).toBe("ready");
    expect(internalState(post, [note({ resolved_at: "2026-12-15T11:00:00Z" })], ROUNDS)).toBe(
      "ready",
    );
  });

  it("isn't Ready with an open internal note, a note on a draft (no round) counts too", () => {
    expect(internalState(post, [note()], ROUNDS)).toBe("open_notes");
    expect(internalState(post, [note({ round_id: null })], ROUNDS)).toBe("open_notes");
  });

  it("ignores client notes, replies and other posts' notes", () => {
    const parent = note({ resolved_at: "2026-12-15T11:00:00Z" });
    expect(
      internalState(
        post,
        [
          note({ round_id: "r2", author_kind: "client" }),
          parent,
          note({ parent_id: parent.id }),
          note({ post_id: "p2" }),
        ],
        ROUNDS,
      ),
    ).toBe("ready");
  });

  it("a saved draft is Draft", () => {
    expect(internalState({ id: "p1", status: "draft" }, [], ROUNDS)).toBe("draft");
  });
});

describe("Not sent yet", () => {
  it("is a post in review the client hasn't had, while the link is with the client", () => {
    expect(notSentYet({ status: "in_review", sent_at: null }, R2)).toBe(true);
    expect(notSentYet({ status: "in_review", sent_at: "2026-12-15T10:00:00Z" }, R2)).toBe(false);
    expect(notSentYet({ status: "draft", sent_at: null }, R2)).toBe(false);
    // In the internal round nothing has been sent: the whole link is "Not sent to Doug yet".
    expect(notSentYet({ status: "in_review", sent_at: null }, R1)).toBe(false);
    expect(notSentYet({ status: "in_review", sent_at: null }, null)).toBe(false);
  });
});

describe("authorsLine", () => {
  it("says 'you' last, and each name once", () => {
    expect(authorsLine([], ME)).toBe("");
    expect(authorsLine([{ author_name: "Fatima", created_by: ME }], ME)).toBe("you");
    expect(
      authorsLine(
        [
          { author_name: "Ryan", created_by: "x" },
          { author_name: "Fatima", created_by: ME },
          { author_name: "Ryan", created_by: "x" },
        ],
        ME,
      ),
    ).toBe("Ryan and you");
    expect(
      authorsLine(
        [
          { author_name: "Ryan Reyes", created_by: "x" },
          { author_name: "Sam Lee", created_by: "y" },
          { author_name: "F", created_by: ME },
        ],
        ME,
      ),
    ).toBe("Ryan, Sam and you");
  });
});

describe("Send to client (24d)", () => {
  const posts = [
    {
      id: "p1",
      status: "in_review" as const,
      versions: [1, 2],
      name: "Your first weeks, explained",
    },
    { id: "p2", status: "in_review" as const, versions: [1], name: "Meet the team" },
    { id: "p3", status: "in_review" as const, versions: [1, 2, 3], name: "Ask a nurse" },
    { id: "p4", status: "in_review" as const, versions: [1], name: "FAQ" },
    { id: "p5", status: "draft" as const, versions: [1], name: "Draft" },
  ];
  const base = {
    link: { expires_at: "2027-01-08T12:00:00Z" },
    posts,
    rounds: ROUNDS,
    me: ME,
    title: (p: (typeof posts)[number]) => p.name,
  };

  it("lists the frame's lines", () => {
    const s = sendSummary({
      ...base,
      notes: [
        note({ post_id: "p1" }),
        note({ post_id: "p2", resolved_at: "x", created_by: ME, author_name: "Fatima" }),
        note({ post_id: "p3", resolved_at: "x" }),
      ],
    });
    expect(s.postsLine).toBe("4 posts, each with its platform versions");
    expect(s.versions).toBe(7);
    expect(s.hiddenLine).toBe("3 internal notes from Ryan and you will be hidden");
    expect(s.untilLine).toBe("Link stays open until 8 Jan");
    expect(s.warning).toBe(
      "1 post still has an unresolved internal note: “Your first weeks, explained”",
    );
    expect(s.drafts).toBe(1);
  });

  it("doesn't count notes on drafts that aren't going, and has no hidden line with none", () => {
    const s = sendSummary({ ...base, notes: [note({ post_id: "p5" })] });
    expect(s.hidden).toBe(0);
    expect(s.hiddenLine).toBeNull();
    expect(s.warning).toBeNull();
  });

  it("names every post with an unresolved internal note", () => {
    const two = sendSummary({ ...base, notes: [note({ post_id: "p1" }), note({ post_id: "p1" })] });
    expect(two.warning).toBe(
      "1 post still has unresolved internal notes: “Your first weeks, explained”",
    );
    const many = sendSummary({
      ...base,
      notes: [note({ post_id: "p1" }), note({ post_id: "p4" })],
    });
    expect(many.warning).toBe(
      "2 posts still have unresolved internal notes: “Your first weeks, explained”, “FAQ”",
    );
  });

  it("one post", () => {
    expect(sendSummary({ ...base, posts: [posts[1]], notes: [] }).postsLine).toBe("1 post");
    expect(sendSummary({ ...base, posts: [posts[0]], notes: [] }).postsLine).toBe(
      "1 post, with its 2 platform versions",
    );
  });

  it("the title and message", () => {
    expect(sendTitle("Week 4", "Doug", false)).toBe("Send Week 4 to Doug?");
    expect(sendTitle("Week 4", null, false)).toBe("Send Week 4 to the client?");
    expect(sendTitle("Week 4", "Doug", true)).toBe("Send Week 4 to Doug again?");
    expect(defaultMessage("Week 4", "Doug")).toBe(
      "Hi Doug, here’s Week 4. Approve each post or leave a note right on it. Takes about 5 minutes.",
    );
    expect(defaultMessage("Week 4", null)).toMatch(/^Here’s Week 4\./);
  });
});

describe("the notes rail (24c)", () => {
  it("puts the current round first, older ones after, newest first, and numbers notes per round", () => {
    const a = note({ round_id: "r1" });
    const b = note({ round_id: "r1", resolved_at: "x", created_by: ME, author_name: "F" });
    const c = note({
      round_id: "r2",
      author_kind: "client",
      author_name: "Doug",
      created_by: null,
    });
    const d = note({
      pin_x: 10,
      pin_y: 10,
      round_id: "r3",
      author_kind: "client",
      author_name: "Doug",
      created_by: null,
    });
    const e = note({
      pin_x: 20,
      pin_y: 20,
      round_id: "r3",
      author_kind: "client",
      author_name: "Doug",
      created_by: null,
    });
    const reply = note({ round_id: "r3", parent_id: d.id, created_by: ME, author_name: "F" });
    const groups = railGroups({
      notes: [e, reply, d, c, b, a],
      rounds: ROUNDS,
      currentRoundId: "r3",
      platform: "instagram",
      me: ME,
      reviewer: "Doug",
    });
    expect(groups.map((g) => g.heading)).toEqual([
      "With Doug · 2nd look",
      "With Doug",
      "Internal review",
    ]);
    expect(groups[0].current).toBe(true);
    expect(groups[0].notes.map((n) => [n.note.id, n.number])).toEqual([
      [d.id, 1],
      [e.id, 2],
    ]);
    expect(groups[0].notes[0].replies).toEqual([reply]);
    expect(groups[0].open).toBe(2);
    expect(groups[2].summary).toBe("Ryan and you · 1 open · 1 resolved · hidden from client");
    expect(groups[1].summary).toBe("Doug · 1 open");
  });

  it("numbers only notes on a spot, as the pins are", () => {
    const [g] = railGroups({
      notes: [
        note({ pin_x: 5, pin_y: 5 }),
        note(),
        note({ pin_x: 50, pin_y: 50, box_w: 10, box_h: 10 }),
      ],
      rounds: ROUNDS,
      currentRoundId: "r1",
      platform: null,
      me: ME,
    });
    expect(g.notes.map((n) => n.number)).toEqual([1, null, 2]);
  });

  it("shows this platform's notes and the whole post's, not another platform's", () => {
    const groups = railGroups({
      notes: [note({ platform: "instagram" }), note({ platform: "linkedin" }), note()],
      rounds: ROUNDS,
      currentRoundId: "r1",
      platform: "instagram",
      me: ME,
    });
    expect(groups[0].notes).toHaveLength(2);
  });

  it("a draft's notes (no round) are internal", () => {
    const [g] = railGroups({
      notes: [note({ round_id: null })],
      rounds: ROUNDS,
      currentRoundId: null,
      platform: null,
      me: ME,
    });
    expect(g.heading).toBe("Internal review");
    expect(g.summary).toMatch(/hidden from client$/);
  });

  it("says where a note is", () => {
    expect(placeLine({ pin_x: null, box_w: null, slide: 0 })).toBe("Note");
    expect(placeLine({ pin_x: 10, box_w: null, slide: 0 })).toBe("Pin · slide 1");
    expect(placeLine({ pin_x: 10, box_w: 20, slide: 1 })).toBe("Box · slide 2");
    expect(placeLine({ pin_x: 10, box_w: null, slide: 0, view: "opened" })).toBe(
      "Pin · slide 1 · Opened",
    );
    expect(placeLine({ pin_x: 10, box_w: 20, slide: 2, view: "full" })).toBe(
      "Box · slide 3 · Full screen",
    );
    expect(placeLine({ pin_x: 10, box_w: null, slide: 0, view: "post" })).toBe("Pin · slide 1");
    expect(hideLabel(false, "Doug")).toBe("Hide from Doug");
    expect(hideLabel(true, null)).toBe("Hidden from the client");
  });
});
