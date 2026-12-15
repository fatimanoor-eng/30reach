import { describe, expect, it } from "vitest";
import { afterLabel, followerCount, onLabel, pulledLine, showSwitch } from "./grid-rules";

describe("the profile grid switch (Round F, 23c 7972:2)", () => {
  it("On <date> in ET, After all N, only with more than one post on the platform", () => {
    // 12 pm ET on 28 Dec; 11 pm ET on 31 Dec is already 1 Jan in UTC.
    expect(onLabel("2026-12-28T17:00:00Z")).toBe("On 28 Dec");
    expect(onLabel("2027-01-01T04:00:00Z")).toBe("On 31 Dec");
    expect(onLabel(null)).toBe("Today");
    expect(afterLabel(4)).toBe("After all 4");
    expect(showSwitch(1)).toBe(false);
    expect(showSwitch(2)).toBe(true);
  });
});

describe("where the real posts come from", () => {
  const now = Date.parse("2026-12-15T15:00:00Z"); // 10 am ET
  it("today, yesterday, n days ago (ET days)", () => {
    expect(pulledLine("2026-12-15T13:00:00Z", "your", now)).toBe(
      "From your accounts, pulled today",
    );
    // 11 pm ET on the 14th.
    expect(pulledLine("2026-12-15T04:00:00Z", "your", now)).toBe(
      "From your accounts, pulled yesterday",
    );
    expect(pulledLine("2026-12-12T15:00:00Z", "OBU", now)).toBe(
      "From OBU’s accounts, pulled 3 days ago",
    );
    expect(pulledLine(null, "your", now)).toBeNull();
  });
});

describe("followers as the apps write them", () => {
  it("full under 10,000, then compact", () => {
    expect(followerCount(1248)).toBe("1,248");
    expect(followerCount(12_400)).toBe("12.4K");
    expect(followerCount(1_200_000)).toBe("1.2M");
  });
});
