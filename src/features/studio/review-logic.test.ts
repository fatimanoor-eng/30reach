import { describe, expect, it } from "vitest";
import { textHash as serverHash } from "../../../supabase/functions/_shared/ai-logic";
import { visualDraft as serverDraft } from "../../../supabase/functions/_shared/visual-check-logic";
import { textHash, type VisualChecks, type VisualReview, visualDraft } from "./review-api";
import {
  altOnEverySlide,
  approvedLine,
  askedLine,
  askedMe,
  changesLine,
  myRequest,
  checksList,
  statusLine,
  waitingOn,
} from "./review-logic";

const names = new Map([
  ["u-ryan", "Ryan"],
  ["u-sherry", "Sherry"],
  ["u-me", "Fatima"],
]);
const review = (reviewer_id: string, o: Partial<VisualReview> = {}): VisualReview => ({
  id: `r-${reviewer_id}`,
  reviewer_id,
  kind: "approve",
  note: null,
  requested_at: "2026-12-03T10:00:00Z",
  done_at: null,
  ...o,
});
const NOW = Date.parse("2026-12-03T12:00:00Z");

describe("status pill (19j / 19k)", () => {
  it("Draft · In review · Ryan · Approved by Ryan · 2 h ago · Posted", () => {
    expect(statusLine("draft", { reviews: [], names })).toBe("Draft");
    expect(statusLine("in_review", { reviews: [review("u-ryan")], names })).toBe(
      "In review · Ryan",
    );
    expect(
      statusLine("in_review", {
        reviews: [review("u-ryan"), review("u-sherry"), review("u-me", { kind: "look" })],
        names,
      }),
    ).toBe("In review · Ryan, Sherry");
    expect(
      statusLine("approved", {
        reviews: [],
        names,
        approvedBy: "u-ryan",
        approvedAt: "2026-12-03T10:00:00Z",
        now: NOW,
      }),
    ).toBe("Approved by Ryan · 2 h ago");
    expect(statusLine("posted", { reviews: [], names })).toBe("Posted");
  });
  it("Approve shows for the person asked, until it's done", () => {
    expect(askedMe([review("u-me")], "u-me")).toBe(true);
    expect(askedMe([review("u-me", { done_at: "2026-12-03T11:00:00Z" })], "u-me")).toBe(false);
    expect(askedMe([review("u-me", { kind: "look" })], "u-me")).toBe(false);
    expect(askedMe([review("u-ryan")], "u-me")).toBe(false);
    expect(waitingOn([review("u-x")], names)).toEqual(["someone"]);
  });
  it("19k line: who approved, their note, and what editing does", () => {
    expect(
      approvedLine({ approvedBy: "u-ryan", note: "Love the dark cover. Good to go.", names }),
    ).toBe(
      "Ryan approved: “Love the dark cover. Good to go.” Editing now makes a new version and asks again.",
    );
    expect(approvedLine({ approvedBy: "u-ryan", note: " ", names })).toBe(
      "Ryan approved. Editing now makes a new version and asks again.",
    );
  });
  it("review flow: the requester's note, changes requested, the reviewer's own request", () => {
    const asked = [
      review("u-ryan", { note: "Check the cover", requested_by: "u-me" }),
      review("u-sherry", { note: "Just the caption", requested_by: "u-me" }),
    ];
    expect(askedLine(asked, names)).toBe("Fatima asked: “Check the cover”");
    expect(askedLine(asked, names, "u-sherry")).toBe("Fatima asked: “Just the caption”");
    expect(askedLine([review("u-ryan")], names)).toBeNull();
    expect(changesLine({ by: "u-ryan", note: "Darker  cover.", names })).toBe(
      "Changes requested by Ryan: “Darker cover.”",
    );
    expect(statusLine("changes_requested", { reviews: [], names, changesBy: "u-ryan" })).toBe(
      "Changes requested · Ryan",
    );
    expect(myRequest([review("u-me", { kind: "look" })], "u-me")?.kind).toBe("look");
    expect(myRequest([review("u-me", { done_at: "2026-12-03T11:00:00Z" })], "u-me")).toBeNull();
  });
});

describe("checks (19b)", () => {
  const ai: VisualChecks = {
    v: 1,
    hash: "x",
    voiceSet: true,
    voice: { status: "ok", issues: [] },
    health: true,
    claims: { status: "flagged", issues: [{ quote: "guaranteed", why: "A promise of results." }] },
    checkedAt: "2026-12-03T10:00:00Z",
  };
  const code = [
    { id: "read" as const, label: "Text is easy to read", ok: true },
    { id: "contrast" as const, label: "Good contrast (AA)", ok: true },
  ];
  it("in 19b's order, with what to look at", () => {
    const rows = checksList({
      brand: "OBU",
      ai,
      running: false,
      failed: false,
      code,
      altOk: false,
    });
    expect(rows.map((r) => [r.label, r.state])).toEqual([
      ["Sounds like OBU", "ok"],
      ["No health claims", "flagged"],
      ["Text is easy to read", "ok"],
      ["Good contrast (AA)", "ok"],
      ["Alt text on every slide", "flagged"],
    ]);
    expect(rows[1].issues).toEqual([{ quote: "guaranteed", why: "A promise of results." }]);
  });
  it("checking, couldn't check, no voice yet, health check off", () => {
    const wait = checksList({
      brand: "OBU",
      ai: null,
      running: true,
      failed: false,
      code,
      altOk: true,
    });
    expect(wait.slice(0, 2).map((r) => r.state)).toEqual(["checking", "checking"]);
    const fail = checksList({
      brand: "OBU",
      ai: null,
      running: false,
      failed: true,
      code,
      altOk: true,
    });
    expect(fail[0].state).toBe("failed");
    const unset = checksList({
      brand: "OBU",
      ai: { ...ai, voiceSet: false, health: false },
      running: false,
      failed: false,
      code,
      altOk: true,
    });
    expect(unset[0]).toMatchObject({ state: "unset" });
    expect(unset.map((r) => r.id)).not.toContain("claims");
    expect(altOnEverySlide([{ alt: "a" }, { alt: " " }])).toBe(false);
  });
});

describe("the app reads the post exactly as check-claims does (so a check runs only when words change)", () => {
  const spec = {
    slides: [
      { layout: "cover" as const, headline: "Myth vs fact", small: "Swipe", alt: "Black slide." },
      { layout: "list" as const, headline: "Three things", items: ["One", "Two"], alt: "" },
      { layout: "number" as const, headline: "weeks", number: "12+", fact: "", alt: "Big 12+" },
    ],
  };
  it("same text and same hash", () => {
    const caption = "Weekly check-ins.  #glp1";
    expect(visualDraft(spec, caption)).toBe(serverDraft(spec, caption));
    expect(textHash(visualDraft(spec, caption))).toBe(serverHash(serverDraft(spec, caption)));
    expect(visualDraft(spec, null)).toBe(serverDraft(spec, null));
  });
});
