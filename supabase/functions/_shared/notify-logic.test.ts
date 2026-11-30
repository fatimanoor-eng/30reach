import { describe, expect, it } from "vitest";
import {
  creditsLowDetail,
  creditsLowThreshold,
  dedupeKey,
  pullFinishedDetail,
} from "./notify-logic.ts";

describe("notifications N1", () => {
  it("credits low at 20% and 10% of the plan, never with a dishonest total", () => {
    expect(creditsLowThreshold(250, 1000)).toBeNull();
    expect(creditsLowThreshold(200, 1000)).toBe(20);
    expect(creditsLowThreshold(120, 1000)).toBe(20);
    expect(creditsLowThreshold(100, 1000)).toBe(10);
    expect(creditsLowThreshold(0, 1000)).toBe(10);
    expect(creditsLowThreshold(5000, 1000)).toBeNull(); // extra credits: plan < remaining
    expect(creditsLowThreshold(10, 0)).toBeNull();
    expect(creditsLowDetail(120, "2026-12-05T10:00:00Z")).toBe("120 left until 5 Dec");
    expect(creditsLowDetail(1200, null)).toBe("1,200 left this month");
  });
  it("pull finished says what it got", () => {
    expect(pullFinishedDetail({ status: "done", posts: 214, brands: 6, credits: 71 })).toBe(
      "214 posts from 6 brands, 71 credits",
    );
    expect(pullFinishedDetail({ status: "partial", posts: 1, brands: 1, credits: 1 })).toBe(
      "1 post from 1 brand, 1 credit; some platforms had problems",
    );
    expect(pullFinishedDetail({ status: "failed", posts: 0, brands: 0, credits: 3 })).toBe(
      "nothing could be pulled this time (3 credits)",
    );
  });
  it("one key per event", () => {
    expect(dedupeKey.pullFinished("p-1")).toBe("pull_finished:p-1");
    expect(dedupeKey.creditsLow("2026-11-17T10:11:51Z", 20)).toBe("credits_low:2026-11-17:20");
    expect(dedupeKey.creditsLow(null, 10)).toBe("credits_low:month:10");
  });
});
