// Review v2, Round B2 (14 Dec 2026, Figma 23e; decision 6 and Fatima's answer 2): profile setup items. One
// platform, one part: Instagram and TikTok take a profile picture or a bio; Facebook (cover photo), X (header) and
// LinkedIn (banner) also take a banner. A banner or profile picture is one image (the post's main media), a bio is
// text (the main caption). No goes-live date: it goes live when the client approves.
// The database checks the same rules (20261227180000_review_profile.sql).
import { firstLine, REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";

export type ProfilePart = "banner" | "avatar" | "bio";
export type PostKind = "post" | "profile";

/** The parts each platform takes, in the order the picker shows them. */
export const PROFILE_PARTS: Record<ReviewPlatform, readonly ProfilePart[]> = {
  instagram: ["avatar", "bio"],
  tiktok: ["avatar", "bio"],
  facebook: ["banner", "avatar", "bio"],
  x: ["banner", "avatar", "bio"],
  linkedin: ["banner", "avatar", "bio"],
};

/** What each platform calls the wide image at the top of the page. */
const BANNER_NAME: Partial<Record<ReviewPlatform, string>> = {
  facebook: "cover photo",
  x: "header",
  linkedin: "banner",
};

/** "Cover photo", "Profile picture", "Bio" (labels, sentence case). */
export function partLabel(platform: ReviewPlatform, part: ProfilePart): string {
  const name = partName(platform, part);
  return name[0].toUpperCase() + name.slice(1);
}

/** "cover photo", "profile picture", "bio" (inside a sentence). */
export function partName(platform: ReviewPlatform, part: ProfilePart): string {
  if (part === "avatar") return "profile picture";
  if (part === "bio") return "bio";
  return BANNER_NAME[platform] ?? "banner";
}

/** The part a platform keeps when it's picked: the same one if it takes it, else its first. */
export const partFor = (platform: ReviewPlatform, part: ProfilePart): ProfilePart =>
  PROFILE_PARTS[platform].includes(part) ? part : PROFILE_PARTS[platform][0];

/**
 * Bio limits (characters): Instagram 150, TikTok 80, X 160, Facebook Page bio 101, LinkedIn tagline 120. The
 * platform refuses a longer one, so saving is blocked over it.
 */
export const BIO_LIMIT: Record<ReviewPlatform, number> = {
  instagram: 150,
  tiktok: 80,
  x: 160,
  facebook: 101,
  linkedin: 120,
};

/** Banner shapes (width / height) as each platform shows them on a computer. */
export const BANNER_RATIO: Partial<Record<ReviewPlatform, { ratio: number; label: string }>> = {
  facebook: { ratio: 851 / 315, label: "851 × 315" },
  x: { ratio: 3, label: "1500 × 500 (3:1)" },
  linkedin: { ratio: 1128 / 191, label: "1128 × 191" },
};

/** The item's title when the team left it empty: "LinkedIn banner", "Instagram profile picture". */
export function profileTitle(platform: ReviewPlatform | undefined, part: ProfilePart | null) {
  if (!platform || !part) return "Profile setup";
  return `${REVIEW_PLATFORM_NAME[platform]} ${partName(platform, part)}`;
}

/** "Profile setup · LinkedIn" (the line where a post shows its date). */
export const profileLine = (platform: ReviewPlatform | undefined) =>
  platform ? `Profile setup · ${REVIEW_PLATFORM_NAME[platform]}` : "Profile setup";

/** Any post or profile item's title: its own, else (profile) "LinkedIn banner", else the caption's first line. */
export function itemTitle(post: {
  title: string | null;
  caption: string;
  kind?: PostKind;
  profile_part?: ProfilePart | null;
  platforms?: readonly ReviewPlatform[];
}): string {
  const own = post.title?.trim();
  if (own) return own;
  if (post.kind === "profile") return profileTitle(post.platforms?.[0], post.profile_part ?? null);
  return firstLine(post.caption, 60);
}

export type ProfileCheck = { ok: boolean; text: string };

/**
 * What saving needs (blockers) and how the part will look (checks), for the editor:
 * - a banner or profile picture needs one image; a bio needs text, within the platform's limit;
 * - checks: a banner close to the platform's shape, a square profile picture, the bio's length.
 */
export function profileChecks(input: {
  platform: ReviewPlatform;
  part: ProfilePart;
  bio: string;
  image: { type: string; width: number | null; height: number | null } | null;
}): { blockers: string[]; checks: ProfileCheck[] } {
  const { platform, part, bio, image } = input;
  const name = REVIEW_PLATFORM_NAME[platform];
  const blockers: string[] = [];
  const checks: ProfileCheck[] = [];
  if (part === "bio") {
    const length = Array.from(bio.trim()).length;
    const limit = BIO_LIMIT[platform];
    if (!length) blockers.push("Write the bio.");
    else if (length > limit)
      blockers.push(`${name} bios take up to ${limit} characters. This one has ${length}.`);
    else checks.push({ ok: true, text: `Bio fits (${length} of ${limit})` });
    return { blockers, checks };
  }
  const what = partName(platform, part);
  if (!image) {
    blockers.push(`Add the ${what}: one image.`);
    return { blockers, checks };
  }
  if (image.type !== "image") {
    blockers.push(`The ${what} is one image (not a video or PDF).`);
    return { blockers, checks };
  }
  if (!image.width || !image.height) return { blockers, checks };
  const shape = image.width / image.height;
  if (part === "avatar") {
    const square = Math.abs(shape - 1) <= 0.05;
    checks.push(
      square
        ? { ok: true, text: "Profile picture is square" }
        : { ok: false, text: "Not square: the sides are cut off in the circle" },
    );
  } else {
    const want = BANNER_RATIO[platform];
    if (want) {
      const fits = Math.abs(shape / want.ratio - 1) <= 0.1;
      checks.push(
        fits
          ? { ok: true, text: `${partLabel(platform, part)} fits ${want.label}` }
          : { ok: false, text: `${name} crops it to ${want.label}` },
      );
    }
  }
  return { blockers, checks };
}

/**
 * Round D (15 Dec 2026): the client's bio (typed once in Client settings, up to 150) as a platform shows it: whole
 * when it fits the platform's limit, else cut there with "…". null: no bio (the preview shows grey bars).
 */
export function bioFor(bio: string | null | undefined, platform: ReviewPlatform): string | null {
  const text = bio?.trim();
  if (!text) return null;
  const chars = Array.from(text);
  const limit = BIO_LIMIT[platform];
  if (chars.length <= limit) return text;
  return `${chars
    .slice(0, limit - 1)
    .join("")
    .trimEnd()}…`;
}
