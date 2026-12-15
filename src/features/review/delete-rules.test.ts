import { describe, expect, it } from "vitest";
import { deleteDescription, deleteLabel, deleteLinkText } from "./delete-rules";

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

describe("deleting a link (Polish round)", () => {
  const link = { name: "Week 4" };
  it("says how many posts go with it", () => {
    expect(deleteLinkText(link, 0, false)).toEqual({
      title: "Delete “Week 4”?",
      description: "It has no posts. This can’t be undone.",
      confirm: "Delete link",
    });
    expect(deleteLinkText(link, 1, false).confirm).toBe("Delete link and 1 post");
    expect(deleteLinkText(link, 1, false).description).toMatch(/^Its 1 post goes with it/);
    expect(deleteLinkText(link, 4, false).confirm).toBe("Delete link and 4 posts");
    expect(deleteLinkText(link, 4, false).description).toMatch(/^Its 4 posts go with it/);
  });
  it("says the client's link stops working once it was sent", () => {
    expect(deleteLinkText(link, 2, true).description).toBe(
      "Its 2 posts go with it: their images, videos and notes are deleted too. The client’s link stops working. This can’t be undone.",
    );
    expect(deleteLinkText(link, 2, false).description).not.toMatch(/stops working/);
  });
});
