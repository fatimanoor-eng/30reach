// Review v2, Round B2 (14 Dec 2026, Figma 23e; decision 6 and Fatima's answer 2): profile setup items.
// Overnight 1.1 (15 Dec 2026): one item holds the whole profile of one platform, every part at once: Instagram and
// TikTok a profile picture and a bio; Facebook (cover photo), X (header) and LinkedIn (banner) also a banner. The
// banner and profile picture are images in the main media, each tagged with its `part`; the bio is the main caption.
// A part left empty stays as it is on the platform; at least one is needed. The client approves the profile as a
// whole. No goes-live date: it goes live when the client approves.
// The database checks the same rules (20261227220000_review_profile_parts.sql).
import {
  firstLine,
  REVIEW_PLATFORM_NAME,
  type ReviewMedia,
  type ReviewPlatform,
} from "./review-rules";

export type ProfilePart = "banner" | "avatar" | "bio";
/** The parts that are images (tagged on the media). */
export type ProfileImagePart = Exclude<ProfilePart, "bio">;
export type PostKind = "post" | "profile";

/** The parts each platform takes, in the order the editor shows them. */
export const PROFILE_PARTS: Record<ReviewPlatform, readonly ProfilePart[]> = {
  instagram: ["avatar", "bio"],
  tiktok: ["avatar", "bio"],
  facebook: ["banner", "avatar", "bio"],
  x: ["banner", "avatar", "bio"],
  linkedin: ["banner", "avatar", "bio"],
};

/** Does the platform show a banner (cover photo, header)? */
export const hasBanner = (platform: ReviewPlatform) => PROFILE_PARTS[platform].includes("banner");

/** A profile item's image for one part (null: that part isn't changing). */
export function partImage<T extends Pick<ReviewMedia, "part">>(
  media: readonly T[],
  part: ProfileImagePart,
): T | null {
  return media.find((m) => m.part === part) ?? null;
}

/** The parts a profile item changes, in the platform's order: images by their tag, the bio when it has text. */
export function partsIn(
  platform: ReviewPlatform,
  media: readonly Pick<ReviewMedia, "part">[],
  bio: string,
): ProfilePart[] {
  return PROFILE_PARTS[platform].filter((p) =>
    p === "bio" ? !!bio.trim() : media.some((m) => m.part === p),
  );
}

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

/** The item's title when the team left it empty: "LinkedIn profile". */
export function profileTitle(platform: ReviewPlatform | undefined) {
  if (!platform) return "Profile setup";
  return `${REVIEW_PLATFORM_NAME[platform]} profile`;
}

/** "Profile setup · LinkedIn" (the line where a post shows its date). */
export const profileLine = (platform: ReviewPlatform | undefined) =>
  platform ? `Profile setup · ${REVIEW_PLATFORM_NAME[platform]}` : "Profile setup";

/** "Banner, profile picture and bio" (what a profile item changes; "" when nothing yet). */
export function partsLine(platform: ReviewPlatform, parts: readonly ProfilePart[]): string {
  const names = parts.map((p) => partName(platform, p));
  if (!names.length) return "";
  const text =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return text[0].toUpperCase() + text.slice(1);
}

/** Any post or profile item's title: its own, else (profile) "LinkedIn profile", else the caption's first line. */
export function itemTitle(post: {
  title: string | null;
  caption: string;
  kind?: PostKind;
  platforms?: readonly ReviewPlatform[];
}): string {
  const own = post.title?.trim();
  if (own) return own;
  if (post.kind === "profile") return profileTitle(post.platforms?.[0]);
  return firstLine(post.caption, 60);
}

export type ProfileCheck = { ok: boolean; text: string };

type CheckImage = { type: string; width: number | null; height: number | null };

/**
 * What saving needs (blockers) and how the parts will look (checks), for the editor:
 * - at least one part; a bio within the platform's limit; each image a photo;
 * - checks: a banner close to the platform's shape, a square profile picture, the bio's length.
 */
export function profileChecks(input: {
  platform: ReviewPlatform;
  bio: string;
  banner: CheckImage | null;
  avatar: CheckImage | null;
}): { blockers: string[]; checks: ProfileCheck[] } {
  const { platform, bio } = input;
  const banner = hasBanner(platform) ? input.banner : null;
  const name = REVIEW_PLATFORM_NAME[platform];
  const blockers: string[] = [];
  const checks: ProfileCheck[] = [];
  const length = Array.from(bio.trim()).length;
  const limit = BIO_LIMIT[platform];
  if (!length && !banner && !input.avatar)
    blockers.push(
      hasBanner(platform)
        ? `Add at least one part: the ${partName(platform, "banner")}, profile picture or bio.`
        : "Add at least one part: the profile picture or bio.",
    );
  for (const [part, image] of [
    ["banner", banner],
    ["avatar", input.avatar],
  ] as const) {
    if (!image) continue;
    const what = partName(platform, part);
    if (image.type !== "image") {
      blockers.push(`The ${what} is one image (not a video or PDF).`);
      continue;
    }
    if (!image.width || !image.height) continue;
    const shape = image.width / image.height;
    if (part === "avatar") {
      const square = Math.abs(shape - 1) <= 0.05;
      checks.push(
        square
          ? { ok: true, text: "Profile picture is square" }
          : {
              ok: false,
              text: "Profile picture isn’t square: the sides are cut off in the circle",
            },
      );
    } else {
      const want = BANNER_RATIO[platform];
      if (want) {
        const fits = Math.abs(shape / want.ratio - 1) <= 0.1;
        checks.push(
          fits
            ? { ok: true, text: `${partLabel(platform, part)} fits ${want.label}` }
            : { ok: false, text: `${name} crops the ${what} to ${want.label}` },
        );
      }
    }
  }
  if (length > limit)
    blockers.push(`${name} bios take up to ${limit} characters. This one has ${length}.`);
  else if (length) checks.push({ ok: true, text: `Bio fits (${length} of ${limit})` });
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
