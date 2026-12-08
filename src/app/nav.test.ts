import { describe, expect, it } from "vitest";
import { platformsWithAccounts } from "../lib/platforms";
import {
  mobileTabs,
  navEntries,
  platformOfPath,
  platformsOpen,
  socialTabTarget,
  visibleNavSections,
} from "./nav";

const comp = (o: Record<string, string | null>) => ({
  instagram_handle: null,
  tiktok_handle: null,
  linkedin_url: null,
  facebook_url: null,
  ...o,
});

describe("platforms with accounts (Slice 16b)", () => {
  it("only platforms at least one competitor has a handle / page for, in order", () => {
    expect(
      platformsWithAccounts([
        comp({ instagram_handle: "ro.co" }),
        comp({ facebook_url: "https://www.facebook.com/weightwatchers", tiktok_handle: "ww" }),
      ]),
    ).toEqual(["instagram", "tiktok", "facebook"]);
    expect(platformsWithAccounts([])).toEqual([]);
  });
  it("not loaded (or failed) → everything, so nothing disappears", () => {
    expect(platformsWithAccounts(null)).toEqual([
      "instagram",
      "tiktok",
      "linkedin",
      "facebook",
      "x",
      "youtube",
    ]);
  });
});

describe("nav (Slice 16b)", () => {
  it("sidebar / rail hide platform pages nobody has an account on; other items stay", () => {
    const [research, plan] = visibleNavSections(["instagram", "facebook"]);
    expect(research.items.map((i) => i.label)).toEqual([
      "Overview",
      "Instagram",
      "Facebook",
      "Competitors",
    ]);
    expect(plan.items.map((i) => i.label)).toEqual(["Calendar", "Idea board"]);
  });
  it("Engage (Community) comes after Create; phones reach it through More (Slice 19)", () => {
    const labels = visibleNavSections([]).map((s) => s.label);
    expect(labels.slice(-2)).toEqual(["Create", "Engage"]);
    expect(
      visibleNavSections([])
        .at(-1)
        ?.items.map((i) => i.to),
    ).toEqual(["/community"]);
    expect(mobileTabs).toHaveLength(5);
    expect(mobileTabs.at(-1)?.match).toContain("/community");
  });
  it("Social tab opens the first visible platform", () => {
    expect(socialTabTarget(["linkedin", "facebook"])).toBe("/linkedin");
    expect(socialTabTarget([])).toBe("/instagram");
  });
  it("platformOfPath", () => {
    expect(platformOfPath("/facebook")).toBe("facebook");
    expect(platformOfPath("/tiktok")).toBe("tiktok");
    expect(platformOfPath("/overview")).toBeUndefined();
    expect(platformOfPath("/competitors")).toBeUndefined();
  });
});

describe("Platforms group (3 Dec)", () => {
  it("one group where the platform pages were; none when no platform is visible", () => {
    const [research] = visibleNavSections(["instagram", "facebook"]);
    expect(
      navEntries(research.items).map((e) =>
        e.kind === "item" ? e.item.label : `Platforms(${e.items.map((i) => i.label).join(",")})`,
      ),
    ).toEqual(["Overview", "Platforms(Instagram,Facebook)", "Competitors"]);
    const [none] = visibleNavSections([]);
    expect(navEntries(none.items).map((e) => e.kind)).toEqual(["item", "item"]);
  });
  it("closed by default, open on a platform page, the person's toggle wins where it was made", () => {
    expect(platformsOpen(false, "/c/obu/overview", null)).toBe(false);
    expect(platformsOpen(true, "/c/obu/tiktok", null)).toBe(true);
    expect(platformsOpen(true, "/c/obu/tiktok", { open: false, at: "/c/obu/tiktok" })).toBe(false);
    // Closed on TikTok, then another platform page: open again by itself.
    expect(platformsOpen(true, "/c/obu/instagram", { open: false, at: "/c/obu/tiktok" })).toBe(
      true,
    );
    // Opened on Overview: stays open on Calendar.
    expect(platformsOpen(false, "/c/obu/calendar", { open: true, at: "/c/obu/overview" })).toBe(
      true,
    );
  });
});
