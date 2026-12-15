import { describe, expect, it } from "vitest";
import type { ReviewPlatform } from "../review-rules";
import type { ClientStatus } from "../review-share";
import {
  approveAllLine,
  approveLabel,
  decidedToast,
  nextStep,
  notApproved,
  tabLabel,
  withDecision,
} from "./decide-rules";
import type { PublicPost } from "./public-api";

type Status = "to_review" | "approved" | "changes";
const v = (platform: ReviewPlatform, status: Status = "to_review") => ({ platform, status });
const post = (id: string, client_status: ClientStatus, versions = [v("instagram")]) => ({
  id,
  client_status,
  versions,
});

describe("tab labels and what's left", () => {
  it("names the tab with its status", () => {
    expect(tabLabel(v("facebook", "approved"))).toBe("Facebook, approved");
    expect(tabLabel(v("x", "changes"))).toBe("X, changes asked");
    expect(tabLabel(v("tiktok"))).toBe("TikTok, to review");
  });
  it("notApproved keeps the platform order and leaves approved ones out", () => {
    expect(
      notApproved([v("x"), v("instagram", "approved"), v("facebook", "changes")]).map(
        (x) => x.platform,
      ),
    ).toEqual(["facebook", "x"]);
  });
});

describe("approveAllLine", () => {
  it("one platform: no line", () => {
    expect(approveAllLine([v("instagram")], "instagram")).toBeNull();
  });
  it("none approved: all N platforms", () => {
    expect(approveAllLine([v("instagram"), v("x"), v("facebook"), v("tiktok")], "x")).toBe(
      "approve all 4 platforms at once",
    );
  });
  it("some approved: the N left", () => {
    expect(
      approveAllLine([v("instagram", "approved"), v("x"), v("facebook"), v("tiktok")], "x"),
    ).toBe("approve the 3 left at once");
  });
  it("Overnight 1.3: a version with changes asked isn't swept up", () => {
    // Changes on Instagram, LinkedIn on screen: only LinkedIn left, and it's the main button.
    expect(approveAllLine([v("instagram", "changes"), v("linkedin")], "linkedin")).toBeNull();
    expect(approveAllLine([v("instagram", "changes"), v("x"), v("facebook")], "x")).toBe(
      "approve the 2 left at once",
    );
  });
  it("the only one left is on screen: no line (the main button does it)", () => {
    expect(approveAllLine([v("instagram", "approved"), v("x")], "x")).toBeNull();
  });
  it("the only one left is another tab: the line still offers it", () => {
    expect(approveAllLine([v("instagram", "approved"), v("x")], "instagram")).toBe(
      "approve the 1 left at once",
    );
  });
  it("all approved: no line", () => {
    expect(approveAllLine([v("instagram", "approved"), v("x", "approved")], "x")).toBeNull();
  });
});

describe("approveLabel", () => {
  it("a post: the platform", () => {
    expect(approveLabel("instagram")).toBe("Approve Instagram");
  });
  it("a profile item: the whole profile", () => {
    expect(approveLabel("linkedin", true)).toBe("Approve the profile");
    expect(approveLabel("instagram", true)).toBe("Approve the profile");
  });
});

describe("nextStep", () => {
  it("goes to this post's next platform still to review, after the one decided", () => {
    const posts = [
      post("a", "waiting", [v("instagram", "approved"), v("facebook"), v("x"), v("linkedin")]),
    ];
    expect(nextStep(posts, "a", "facebook")).toEqual({ to: "platform", platform: "x" });
  });
  it("wraps to the start of the post's platforms", () => {
    const posts = [post("a", "waiting", [v("instagram"), v("x", "approved")])];
    expect(nextStep(posts, "a", "x")).toEqual({ to: "platform", platform: "instagram" });
  });
  it("skips platforms with changes asked", () => {
    const posts = [
      post("a", "changes", [v("instagram", "approved"), v("facebook", "changes")]),
      post("b", "waiting"),
    ];
    expect(nextStep(posts, "a", "instagram")).toEqual({ to: "post", id: "b" });
  });
  it("then the next post still to review, wrapping round", () => {
    const posts = [post("a", "waiting"), post("b", "approved"), post("c", "approved")];
    expect(nextStep(posts, "c", "instagram")).toEqual({ to: "post", id: "a" });
  });
  it("after approving all: no platform of this post, the next post", () => {
    const posts = [
      post("a", "approved", [v("instagram", "approved"), v("x", "approved")]),
      post("b", "waiting"),
    ];
    expect(nextStep(posts, "a", "all")).toEqual({ to: "post", id: "b" });
  });
  it("nothing left: null", () => {
    expect(nextStep([post("a", "approved", [v("instagram", "approved")])], "a", "instagram")).toBe(
      null,
    );
  });
});

describe("decidedToast", () => {
  it("one platform: Approved / Changes asked", () => {
    expect(decidedToast("approved", "instagram", { to: "post", id: "b" }, true)).toBe(
      "Approved. On to the next one.",
    );
    expect(decidedToast("changes", "instagram", null, true)).toBe("Changes asked.");
  });
  it("names the platform when there are several", () => {
    expect(decidedToast("approved", "x", { to: "platform", platform: "facebook" }, false)).toBe(
      "X approved. On to Facebook.",
    );
    expect(decidedToast("changes", "facebook", null, false)).toBe("Changes asked on Facebook.");
  });
  it("approve all, nothing left", () => {
    expect(decidedToast("approved", "all", null, false)).toBe(
      "Every platform approved. That’s every post.",
    );
  });
});

describe("withDecision", () => {
  const base = {
    id: "a",
    client_status: "waiting",
    versions: [
      {
        ...v("instagram"),
        decided_by_name: null,
        decided_at: null,
        changed_after_approval: false,
        updated_at: "t",
      },
      {
        ...v("x"),
        decided_by_name: null,
        decided_at: null,
        changed_after_approval: false,
        updated_at: "t",
      },
    ],
  } as unknown as PublicPost;
  it("one platform approved, the other waiting: still to review", () => {
    const out = withDecision(base, "instagram", "approved");
    expect(out.versions.map((x) => x.status)).toEqual(["approved", "to_review"]);
    expect(out.client_status).toBe("waiting");
  });
  it("changes on one: the post says changes", () => {
    expect(withDecision(base, "x", "changes").client_status).toBe("changes");
  });
  it("approve all: approved", () => {
    expect(withDecision(base, "all", "approved").client_status).toBe("approved");
  });
  it("approve all leaves changes asked alone, like the server", () => {
    const asked = withDecision(base, "x", "changes");
    const out = withDecision(asked, "all", "approved");
    expect(out.versions.map((x) => `${x.platform} ${x.status}`)).toEqual([
      "instagram approved",
      "x changes",
    ]);
    expect(out.client_status).toBe("changes");
  });
});
