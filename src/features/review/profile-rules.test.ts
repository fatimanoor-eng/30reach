import { describe, expect, it } from "vitest";
import {
  BIO_LIMIT,
  bioFor,
  itemTitle,
  hasBanner,
  partImage,
  partLabel,
  partName,
  profileChecks,
  partsIn,
  partsLine,
  profileLine,
  profileTitle,
  PROFILE_PARTS,
} from "./profile-rules";

const image = (width: number, height: number, type = "image") => ({ type, width, height });

describe("profile parts", () => {
  it("Instagram and TikTok take a profile picture and a bio, no banner", () => {
    expect(PROFILE_PARTS.instagram).toEqual(["avatar", "bio"]);
    expect(PROFILE_PARTS.tiktok).toEqual(["avatar", "bio"]);
  });
  it("Facebook, X and LinkedIn take all three, banner first", () => {
    for (const p of ["facebook", "x", "linkedin"] as const)
      expect(PROFILE_PARTS[p]).toEqual(["banner", "avatar", "bio"]);
  });
  it("names the banner the way each platform does", () => {
    expect(partName("facebook", "banner")).toBe("cover photo");
    expect(partName("x", "banner")).toBe("header");
    expect(partName("linkedin", "banner")).toBe("banner");
    expect(partLabel("facebook", "banner")).toBe("Cover photo");
    expect(partLabel("instagram", "avatar")).toBe("Profile picture");
    expect(partLabel("tiktok", "bio")).toBe("Bio");
  });
  it("hasBanner: Facebook, X and LinkedIn only", () => {
    expect(hasBanner("linkedin")).toBe(true);
    expect(hasBanner("instagram")).toBe(false);
    expect(hasBanner("tiktok")).toBe(false);
  });
  it("partImage finds the image tagged with the part", () => {
    const media = [
      { part: "banner" as const, n: 1 },
      { part: "avatar" as const, n: 2 },
    ];
    expect(partImage(media, "avatar")?.n).toBe(2);
    expect(partImage([{ part: "banner" as const }], "avatar")).toBeNull();
  });
  it("partsIn: the parts an item changes, in the platform's order", () => {
    expect(partsIn("linkedin", [{ part: "avatar" }, { part: "banner" }], " Bio ")).toEqual([
      "banner",
      "avatar",
      "bio",
    ]);
    expect(partsIn("instagram", [{ part: "avatar" }], "  ")).toEqual(["avatar"]);
    // A banner left in the media isn't an Instagram part.
    expect(partsIn("instagram", [{ part: "banner" }], "Hi")).toEqual(["bio"]);
  });
  it("partsLine: what changes, in words", () => {
    expect(partsLine("facebook", ["banner", "avatar", "bio"])).toBe(
      "Cover photo, profile picture and bio",
    );
    expect(partsLine("x", ["banner"])).toBe("Header");
    expect(partsLine("instagram", ["avatar", "bio"])).toBe("Profile picture and bio");
    expect(partsLine("x", [])).toBe("");
  });
});

describe("titles and lines", () => {
  it("profileTitle: the platform's profile", () => {
    expect(profileTitle("linkedin")).toBe("LinkedIn profile");
    expect(profileTitle("instagram")).toBe("Instagram profile");
    expect(profileTitle(undefined)).toBe("Profile setup");
  });
  it("profileLine stands where a post shows its date", () => {
    expect(profileLine("linkedin")).toBe("Profile setup · LinkedIn");
    expect(profileLine(undefined)).toBe("Profile setup");
  });
  it("itemTitle: own title, else the profile title, else the caption's first line", () => {
    expect(itemTitle({ title: " Mine ", caption: "x", kind: "profile" })).toBe("Mine");
    expect(
      itemTitle({
        title: null,
        caption: "",
        kind: "profile",
        platforms: ["facebook"],
      }),
    ).toBe("Facebook profile");
    expect(itemTitle({ title: null, caption: "First line\nSecond", kind: "post" })).toBe(
      "First line",
    );
  });
});

describe("profileChecks", () => {
  const none = { banner: null, avatar: null };
  it("needs at least one part, named per platform", () => {
    expect(profileChecks({ platform: "x", bio: "  ", ...none }).blockers).toEqual([
      "Add at least one part: the header, profile picture or bio.",
    ]);
    expect(profileChecks({ platform: "instagram", bio: "", ...none }).blockers).toEqual([
      "Add at least one part: the profile picture or bio.",
    ]);
  });
  it("one part is enough", () => {
    expect(profileChecks({ platform: "x", bio: "Hi", ...none }).blockers).toEqual([]);
    expect(
      profileChecks({ platform: "x", bio: "", banner: image(1500, 500), avatar: null }).blockers,
    ).toEqual([]);
  });
  it("a bio over the platform's limit blocks saving", () => {
    const bio = "a".repeat(81);
    expect(profileChecks({ platform: "tiktok", bio, ...none }).blockers).toEqual([
      "TikTok bios take up to 80 characters. This one has 81.",
    ]);
  });
  it("counts characters, not UTF-16 units", () => {
    const bio = "🙂".repeat(BIO_LIMIT.tiktok);
    expect(profileChecks({ platform: "tiktok", bio, ...none }).blockers).toEqual([]);
  });
  it("a bio that fits is a check", () => {
    expect(profileChecks({ platform: "instagram", bio: "Hello", ...none }).checks).toEqual([
      { ok: true, text: "Bio fits (5 of 150)" },
    ]);
  });
  it("every part is checked at once", () => {
    const r = profileChecks({
      platform: "linkedin",
      bio: "Hello",
      banner: image(1128, 191),
      avatar: image(400, 300),
    });
    expect(r.blockers).toEqual([]);
    expect(r.checks).toEqual([
      { ok: true, text: "Banner fits 1128 × 191" },
      { ok: false, text: "Profile picture isn’t square: the sides are cut off in the circle" },
      { ok: true, text: "Bio fits (5 of 120)" },
    ]);
  });
  it("a square profile picture passes (5% either way)", () => {
    expect(
      profileChecks({ platform: "instagram", bio: "", banner: null, avatar: image(400, 410) })
        .checks,
    ).toEqual([{ ok: true, text: "Profile picture is square" }]);
  });
  it("a banner far from the platform's shape is a warning", () => {
    expect(
      profileChecks({ platform: "x", bio: "", banner: image(1000, 1000), avatar: null }).checks,
    ).toEqual([{ ok: false, text: "X crops the header to 1500 × 500 (3:1)" }]);
  });
  it("Instagram ignores a banner left in the form", () => {
    expect(
      profileChecks({ platform: "instagram", bio: "", banner: image(1500, 500), avatar: null })
        .blockers,
    ).toEqual(["Add at least one part: the profile picture or bio."]);
  });
  it("a video is refused", () => {
    expect(
      profileChecks({ platform: "x", bio: "", banner: null, avatar: image(400, 400, "video") })
        .blockers,
    ).toEqual(["The profile picture is one image (not a video or PDF)."]);
  });
});

describe("bioFor (Round D: the bio from Client settings, cut per platform)", () => {
  const long = "Our Best Us. Doctor-led weight care, online. ".repeat(4).trim(); // 179 characters
  it("is null with no bio, so the profile shows grey lines", () => {
    expect(bioFor(null, "instagram")).toBeNull();
    expect(bioFor("   ", "x")).toBeNull();
  });
  it("keeps a bio that fits whole", () => {
    expect(bioFor(" Our Best Us. ", "tiktok")).toBe("Our Best Us.");
  });
  it("cuts at each platform's limit with …", () => {
    for (const p of ["instagram", "tiktok", "x", "facebook", "linkedin"] as const) {
      const cut = bioFor(long.slice(0, 150), p)!;
      expect(Array.from(cut).length).toBeLessThanOrEqual(BIO_LIMIT[p]);
      if (BIO_LIMIT[p] < 150) expect(cut.endsWith("…")).toBe(true);
    }
    expect(bioFor(long.slice(0, 150), "instagram")).toBe(long.slice(0, 150));
  });
  it("counts emoji as one character", () => {
    expect(bioFor("👋".repeat(80), "tiktok")).toBe("👋".repeat(80));
    expect(bioFor("👋".repeat(81), "tiktok")).toBe(`${"👋".repeat(79)}…`);
  });
});
