import { describe, expect, it } from "vitest";
import { backFrom, backState, pageName } from "./back-nav";

describe("back navigation (4 Dec)", () => {
  it("names the page you came from", () => {
    expect(pageName("/c/obu/studio/posts")).toBe("Posts");
    expect(pageName("/c/obu/studio/chat/123")).toBe("Chat");
    expect(pageName("/c/obu/calendar")).toBe("Calendar");
    expect(pageName("/c/obu/studio")).toBe("Studio");
    expect(pageName("/c/obu/ideas")).toBe("Idea board");
    expect(pageName("/somewhere")).toBe("Back");
  });
  it("carries the filter, and falls back when there's no state", () => {
    expect(backState({ pathname: "/c/obu/studio/posts", search: "?filter=drafts" })).toEqual({
      back: { label: "Posts", to: "/c/obu/studio/posts?filter=drafts" },
    });
    const fb = { label: "Studio", to: "/c/obu/studio" };
    expect(backFrom(null, fb)).toEqual({ back: fb, fromState: false });
    expect(backFrom({ back: { label: "Posts", to: "https://evil.test" } }, fb).back).toBe(fb);
    expect(backFrom({ back: { label: "Posts", to: "/c/obu/studio/posts" } }, fb)).toEqual({
      back: { label: "Posts", to: "/c/obu/studio/posts" },
      fromState: true,
    });
  });
});
