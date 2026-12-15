import { describe, expect, it } from "vitest";
import { deleteDescription, deleteLabel } from "./delete-rules";

describe("delete wording (overnight 1.2)", () => {
  it("names what's deleted", () => {
    expect(deleteLabel({ kind: "post" })).toBe("Delete post");
    expect(deleteLabel({ kind: "profile" })).toBe("Delete profile setup");
  });
  it("says the client stops seeing it only when it was sent", () => {
    expect(
      deleteDescription({ kind: "post", status: "in_review", sent_at: "2026-12-14T12:00:00Z" }),
    ).toBe(
      "The client stops seeing it on the link. Its images, video and notes are deleted too. This can’t be undone.",
    );
    expect(deleteDescription({ kind: "post", status: "draft", sent_at: null })).toBe(
      "Its images, video and notes are deleted too. This can’t be undone.",
    );
    expect(deleteDescription({ kind: "profile", status: "in_review", sent_at: null })).toBe(
      "Its images, bio and notes are deleted too. This can’t be undone.",
    );
  });
});
