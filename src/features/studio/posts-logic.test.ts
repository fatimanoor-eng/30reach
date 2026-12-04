import { describe, expect, it } from "vitest";
import {
  groupVersions,
  bulkAction,
  bulkConfirm,
  bulkPlan,
  type ClientReview,
  filters,
  inFilter,
  waitingForMe,
} from "./posts-logic";

const ME = "u-me";
const row = (id: string, status: string, o: Record<string, unknown> = {}) =>
  ({ id, status, created_by: "u-other", changes_by: null, ...o }) as never;
const rev = (visual_id: string, o: Partial<ClientReview> = {}): ClientReview => ({
  id: `r-${visual_id}`,
  visual_id,
  reviewer_id: ME,
  kind: "approve",
  note: null,
  requested_by: "u-other",
  requested_at: "2026-12-03T10:00:00Z",
  done_at: null,
  ...o,
});

describe("Posts view filters (review flow)", () => {
  it("waiting for me: asked and not answered, or my post back with changes", () => {
    expect(waitingForMe(row("a", "in_review"), [rev("a")], ME)).toBe(true);
    expect(waitingForMe(row("a", "in_review"), [rev("a", { done_at: "x" })], ME)).toBe(false);
    expect(waitingForMe(row("a", "in_review"), [rev("a", { reviewer_id: "u-x" })], ME)).toBe(false);
    const back = row("b", "changes_requested", { changes_by: "u-hamza" });
    expect(
      waitingForMe(
        back,
        [rev("b", { reviewer_id: "u-hamza", requested_by: ME, done_at: "x" })],
        ME,
      ),
    ).toBe(true);
    expect(
      waitingForMe(
        back,
        [rev("b", { reviewer_id: "u-hamza", requested_by: "u-x", done_at: "x" })],
        ME,
      ),
    ).toBe(false);
    // Nobody sent it (changes asked on a post not sent): its maker.
    expect(
      waitingForMe(row("c", "changes_requested", { created_by: ME, changes_by: "u-h" }), [], ME),
    ).toBe(true);
    // Not the person who asked for the changes.
    expect(
      waitingForMe(row("d", "changes_requested", { created_by: ME, changes_by: ME }), [], ME),
    ).toBe(false);
  });
  it("drafts include posts back with changes", () => {
    expect(inFilter("drafts", row("a", "changes_requested"), [], ME)).toBe(true);
    expect(inFilter("drafts", row("a", "draft"), [], ME)).toBe(true);
    expect(inFilter("drafts", row("a", "approved"), [], ME)).toBe(false);
  });
  it("Waiting for me first when it has posts; counts", () => {
    const rows = [
      row("a", "in_review"),
      row("b", "approved"),
      row("c", "draft"),
      row("d", "in_review"),
    ];
    const withMe = filters(rows, [rev("a")], ME);
    expect(withMe.list.map((f) => `${f.label} ${f.count}`)).toEqual([
      "Waiting for me 1",
      "In review 2",
      "Approved 1",
      "Posted 0",
      "Drafts 1",
    ]);
    expect(withMe.first).toBe("waiting");
    const none = filters(rows, [], ME);
    expect(none.list.at(-1)?.id).toBe("waiting");
    expect(none.first).toBe("in_review");
    expect(filters([], [], ME).first).toBe("drafts");
  });
  it("archived posts leave every list and show only under Archived (4 Dec)", () => {
    const rows = [row("a", "posted", { archived_at: "2026-12-04T10:00:00Z" }), row("b", "posted")];
    expect(inFilter("posted", rows[0], [], ME)).toBe(false);
    expect(inFilter("archived", rows[0], [], ME)).toBe(true);
    const f = filters(rows, [], ME);
    expect(f.list.at(-1)).toMatchObject({ id: "archived", count: 1 });
    expect(f.list.find((x) => x.id === "posted")?.count).toBe(1);
    expect(filters([row("b", "posted")], [], ME).list.map((x) => x.id)).not.toContain("archived");
  });
  it("Select mode: posted ones only archive; your own others delete; the confirm sums it up", () => {
    const rows = [
      row("d1", "draft", { created_by: ME }),
      row("d2", "changes_requested", { created_by: ME }),
      row("p1", "posted"),
      row("o1", "draft"), // someone else's: can't be selected
      row("a1", "posted", { archived_at: "x" }),
    ];
    expect(rows.map((r) => bulkAction(r, ME))).toEqual(["delete", "delete", "archive", null, null]);
    const plan = bulkPlan(rows, ME);
    expect(bulkConfirm(plan)).toEqual({
      title: "Delete 2 drafts and archive 1 posted one?",
      description: "Deleting can’t be undone. Archived posts stay under Archived.",
      action: "Delete and archive",
    });
    const review = bulkConfirm(
      bulkPlan(
        [row("r1", "in_review", { created_by: ME }), row("d1", "draft", { created_by: ME })],
        ME,
      ),
    );
    expect(review.title).toBe("Delete 2 posts?");
    expect(review.description).toMatch(/^1 is in review: the review is cancelled/);
    expect(bulkConfirm(bulkPlan([row("p1", "posted"), row("p2", "posted")], ME))).toMatchObject({
      title: "Archive 2 posted posts?",
      action: "Archive",
    });
  });
});

describe("groupVersions", () => {
  it("puts versions under their original, in list order; orphans stay rows", () => {
    const rows = [
      { id: "v2", parent_id: "o" },
      { id: "o", parent_id: null },
      { id: "x" },
      { id: "v1", parent_id: "o" },
      { id: "lone", parent_id: "gone" },
    ];
    expect(groupVersions(rows).map((g) => [g.row.id, g.versions.map((v) => v.id)])).toEqual([
      ["o", ["v2", "v1"]],
      ["x", []],
      ["lone", []],
    ]);
  });
});
