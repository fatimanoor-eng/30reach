import { describe, expect, it } from "vitest";
import {
  BIO_LIMIT,
  bioFor,
  itemTitle,
  partFor,
  partLabel,
  partName,
  profileChecks,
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
  it("keeps the part when the new platform takes it, else uses its first", () => {
    expect(partFor("x", "bio")).toBe("bio");
    expect(partFor("instagram", "banner")).toBe("avatar");
    expect(partFor("linkedin", "avatar")).toBe("avatar");
  });
});

describe("titles and lines", () => {
  it("profileTitle: platform and part", () => {
    expect(profileTitle("linkedin", "banner")).toBe("LinkedIn banner");
    expect(profileTitle("instagram", "avatar")).toBe("Instagram profile picture");
    expect(profileTitle(undefined, "bio")).toBe("Profile setup");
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
        profile_part: "banner",
        platforms: ["facebook"],
      }),
    ).toBe("Facebook cover photo");
    expect(itemTitle({ title: null, caption: "First line\nSecond", kind: "post" })).toBe(
      "First line",
    );
  });
});

describe("profileChecks", () => {
  it("a bio needs text", () => {
    expect(profileChecks({ platform: "x", part: "bio", bio: "  ", image: null }).blockers).toEqual([
      "Write the bio.",
    ]);
  });
  it("a bio over the platform's limit blocks saving", () => {
    const bio = "a".repeat(BIO_LIMIT.tiktok + 1);
    const r = profileChecks({ platform: "tiktok", part: "bio", bio, image: null });
    expect(r.blockers).toEqual(["TikTok bios take up to 80 characters. This one has 81."]);
  });
  it("a bio within the limit passes with a check", () => {
    const r = profileChecks({ platform: "instagram", part: "bio", bio: "Hello", image: null });
    expect(r.blockers).toEqual([]);
    expect(r.checks).toEqual([{ ok: true, text: "Bio fits (5 of 150)" }]);
  });
  it("counts emoji as one character", () => {
    const bio = "👋".repeat(80);
    expect(profileChecks({ platform: "tiktok", part: "bio", bio, image: null }).blockers).toEqual(
      [],
    );
  });
  it("a banner or picture needs one image, not a video", () => {
    expect(
      profileChecks({ platform: "facebook", part: "banner", bio: "", image: null }).blockers,
    ).toEqual(["Add the cover photo: one image."]);
    expect(
      profileChecks({
        platform: "x",
        part: "avatar",
        bio: "",
        image: image(400, 400, "video"),
      }).blockers,
    ).toEqual(["The profile picture is one image (not a video or PDF)."]);
  });
  it("a square profile picture passes; a wide one warns without blocking", () => {
    expect(
      profileChecks({ platform: "instagram", part: "avatar", bio: "", image: image(400, 410) })
        .checks,
    ).toEqual([{ ok: true, text: "Profile picture is square" }]);
    const wide = profileChecks({
      platform: "instagram",
      part: "avatar",
      bio: "",
      image: image(800, 400),
    });
    expect(wide.blockers).toEqual([]);
    expect(wide.checks[0].ok).toBe(false);
  });
  it("a banner close to the platform's shape fits; a square one is cropped", () => {
    expect(
      profileChecks({ platform: "linkedin", part: "banner", bio: "", image: image(1128, 191) })
        .checks,
    ).toEqual([{ ok: true, text: "Banner fits 1128 × 191" }]);
    expect(
      profileChecks({ platform: "x", part: "banner", bio: "", image: image(1000, 1000) }).checks,
    ).toEqual([{ ok: false, text: "X crops it to 1500 × 500 (3:1)" }]);
  });
  it("no sizes yet: no checks, no blockers", () => {
    const r = profileChecks({
      platform: "x",
      part: "banner",
      bio: "",
      image: { type: "image", width: null, height: null },
    });
    expect(r).toEqual({ blockers: [], checks: [] });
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
