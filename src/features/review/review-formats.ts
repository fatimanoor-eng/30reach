// Review, round 2 (11 Dec 2026): a "Format" per platform, picked from the media and changeable in the composer,
// per-platform captions, polls, X threads, link cards, and the checks under the preview (which follow the format).
// Pure rules, tested in review-formats.test.ts.
//
//   Instagram  Post (1 image) · Carousel (2–20) · Reel (video) · Story (images or a video). Needs media.
//   Facebook   Text · Photo · Photos (2+) · Video · Reel · Story · Link
//   X          Text · Images (1–4 show) · Video · Poll · Thread · Link
//   LinkedIn   Text · Image · Images (2+) · Document (PDF) · Video · Poll · Link
//   TikTok     Video · Photo carousel. Needs media.
import {
  CAPTION_LIMIT,
  charCount,
  MAX_IMAGES,
  MAX_PDF_PAGES,
  type MediaType,
  ratioLabel,
  REVIEW_PLATFORM_NAME,
  REVIEW_PLATFORMS,
  type ReviewPlatform,
} from "./review-rules";

export type FormatId =
  | "post"
  | "carousel"
  | "reel"
  | "story"
  | "text"
  | "photo"
  | "photos"
  | "image"
  | "images"
  | "video"
  | "document"
  | "poll"
  | "thread"
  | "link";

/** Each platform's formats, in the order they're picked automatically (the first that fits the media wins). */
export const FORMATS: Record<ReviewPlatform, readonly FormatId[]> = {
  instagram: ["post", "carousel", "reel", "story"],
  facebook: ["text", "photo", "photos", "video", "reel", "story", "link"],
  x: ["text", "images", "video", "poll", "thread", "link"],
  linkedin: ["text", "image", "images", "document", "video", "poll", "link"],
  tiktok: ["video", "photo"],
};

const LABEL: Record<FormatId, string> = {
  post: "Post",
  carousel: "Carousel",
  reel: "Reel",
  story: "Story",
  text: "Text",
  photo: "Photo",
  photos: "Photos",
  image: "Image",
  images: "Images",
  video: "Video",
  document: "Document",
  poll: "Poll",
  thread: "Thread",
  link: "Link",
};

export const formatLabel = (platform: ReviewPlatform, format: FormatId) =>
  platform === "tiktok" && format === "photo" ? "Photo carousel" : LABEL[format];

export type Formats = Partial<Record<ReviewPlatform, FormatId>>;

type MediaLike = { type: MediaType; width?: number | null; height?: number | null };

/** What the post holds: nothing, 1 image, 2+ images, a video or a PDF. */
export type MediaKind = "none" | "image" | "images" | "video" | "pdf";
export function mediaKind(media: readonly MediaLike[]): MediaKind {
  if (!media.length) return "none";
  if (media[0].type === "video") return "video";
  if (media[0].type === "pdf") return "pdf";
  return media.length === 1 ? "image" : "images";
}

/** Can the platform take this post at all? null = yes, else why not (shown under the chips). */
export function platformBlocked(
  platform: ReviewPlatform,
  media: readonly MediaLike[],
): string | null {
  const kind = mediaKind(media);
  if (kind === "pdf" && platform !== "linkedin")
    return "A PDF posts to LinkedIn only (as a document).";
  if (kind === "none" && platform === "instagram") return "Instagram needs a photo or a video.";
  if (kind === "none" && platform === "tiktok") return "TikTok needs a video or photos.";
  return null;
}

/** Round B1 (14 Dec): media a version has of its own ("Its own media"); a platform not in it uses the main media. */
export type OwnMedia<M = MediaLike> = Partial<Record<ReviewPlatform, readonly M[]>>;

/** The media a platform's version shows: its own, else the main media. */
export const mediaFor = <M>(platform: ReviewPlatform, media: readonly M[], own: OwnMedia<M> = {}) =>
  own[platform] ?? media;

/** The ticked platforms that can take their version (its own media or the main media), in the usual order. */
export function normalizePlatforms(
  platforms: readonly ReviewPlatform[],
  media: readonly MediaLike[],
  own: OwnMedia = {},
): ReviewPlatform[] {
  return REVIEW_PLATFORMS.filter(
    (p) => platforms.includes(p) && !platformBlocked(p, mediaFor(p, media, own)),
  );
}

/**
 * Overnight 1.3 (15 Dec 2026): after media is added, if none of the ticked platforms can take it (a PDF on a post
 * ticked for Instagram), tick the ones that can instead (LinkedIn). Otherwise the ticks stay as they are.
 * Polish round (16 Dec): with none ticked yet (a new post), none gets ticked: the team picks.
 */
export function platformsAfterAdd(
  platforms: readonly ReviewPlatform[],
  media: readonly MediaLike[],
  own: OwnMedia = {},
): ReviewPlatform[] {
  if (!platforms.length || normalizePlatforms(platforms, media, own).length) return [...platforms];
  const usable = REVIEW_PLATFORMS.filter((p) => !platformBlocked(p, mediaFor(p, media, own)));
  return usable.length && usable.length < REVIEW_PLATFORMS.length ? usable : [...platforms];
}

/** Does the format fit the media? null = yes, else why not (shown on the greyed-out option). */
export function formatBlocked(
  platform: ReviewPlatform,
  format: FormatId,
  media: readonly MediaLike[],
): string | null {
  const kind = mediaKind(media);
  const images = kind === "image" || kind === "images";
  const NO_MEDIA = "Remove the media first.";
  if (kind === "pdf" && format !== "document") return "A PDF can only be a LinkedIn document.";
  switch (format) {
    case "text":
      return kind === "none" ? null : NO_MEDIA;
    case "link":
      return kind === "none" ? null : "A link post shows the link’s card. Remove the media first.";
    case "poll":
      return kind === "none"
        ? null
        : `${REVIEW_PLATFORM_NAME[platform]} polls can’t have images or video.`;
    case "post":
    case "photo":
    case "image":
      return kind === "image" ? null : "Needs exactly one image.";
    case "carousel":
    case "photos":
      return kind === "images" ? null : "Needs 2 or more images.";
    case "images":
      if (platform === "x") return images ? null : "Needs 1–4 images.";
      return kind === "images" ? null : "Needs 2 or more images.";
    case "reel":
    case "video":
      return kind === "video" ? null : "Needs a video.";
    case "story":
      return images || kind === "video" ? null : "Needs images or a video.";
    case "document":
      return kind === "pdf" ? null : "Needs a PDF.";
    case "thread":
      return null;
  }
  return null;
}

/** TikTok's "photo" is the photo carousel: any number of images. */
function fits(platform: ReviewPlatform, format: FormatId, media: readonly MediaLike[]) {
  if (platform === "tiktok" && format === "photo") {
    const kind = mediaKind(media);
    return kind === "image" || kind === "images";
  }
  return !formatBlocked(platform, format, media);
}

/** What a format needs, short, for the greyed-out options in the Format select ("Reel (needs video)"). */
export const FORMAT_NEEDS: Record<FormatId, string> = {
  post: "1 image",
  carousel: "2+ images",
  reel: "video",
  story: "photos or video",
  text: "no media",
  photo: "1 image",
  photos: "2+ images",
  image: "1 image",
  images: "images",
  video: "video",
  document: "PDF",
  poll: "no media",
  thread: "no PDF",
  link: "no media",
};
export const formatNeeds = (platform: ReviewPlatform, format: FormatId) =>
  platform === "tiktok" && format === "photo" ? "photos" : FORMAT_NEEDS[format];

/** Why a format can't be picked for this media (the TikTok photo carousel included). */
export function formatReason(
  platform: ReviewPlatform,
  format: FormatId,
  media: readonly MediaLike[],
): string | null {
  if (platform === "tiktok" && format === "photo")
    return fits(platform, format, media) ? null : "Needs photos.";
  return formatBlocked(platform, format, media);
}

/** The format picked from the media: the first of the platform's formats that fits, or null. */
export function autoFormat(platform: ReviewPlatform, media: readonly MediaLike[]): FormatId | null {
  return FORMATS[platform].find((f) => fits(platform, f, media)) ?? null;
}

/** The chosen format if it still fits the media, else the automatic one. */
export function resolveFormat(
  platform: ReviewPlatform,
  chosen: FormatId | undefined,
  media: readonly MediaLike[],
): FormatId | null {
  if (chosen && FORMATS[platform].includes(chosen) && fits(platform, chosen, media)) return chosen;
  return autoFormat(platform, media);
}

/** Every ticked platform's format, resolved (what's saved). */
export function resolveFormats(
  platforms: readonly ReviewPlatform[],
  chosen: Formats,
  media: readonly MediaLike[],
  own: OwnMedia = {},
): Formats {
  const out: Formats = {};
  for (const p of platforms) {
    const f = resolveFormat(p, chosen[p], mediaFor(p, media, own));
    if (f) out[p] = f;
  }
  return out;
}

/** Formats with no caption on the platform (a Story has none). */
export const hasCaption = (format: FormatId | null | undefined) => format !== "story";

// ───────────────────────────────────────────── captions

export type Captions = Partial<Record<ReviewPlatform, string>>;

/** The caption a platform shows: its own edit, else the main caption. */
export const captionFor = (platform: ReviewPlatform, main: string, captions: Captions) =>
  captions[platform] ?? main;

/** Platforms whose caption is over their limit (each counted with its own caption), with by how much. */
export function overLimitPer(
  platforms: readonly ReviewPlatform[],
  main: string,
  captions: Captions,
  formats: Formats = {},
): { platform: ReviewPlatform; by: number }[] {
  return platforms
    .filter((p) => hasCaption(formats[p]))
    .map((platform) => ({
      platform,
      by: charCount(captionFor(platform, main, captions)) - CAPTION_LIMIT[platform],
    }))
    .filter((o) => o.by > 0);
}

/** The ticked platforms that use the main caption (the counter under it measures against these). */
export const mainCaptionPlatforms = (
  platforms: readonly ReviewPlatform[],
  captions: Captions,
  formats: Formats = {},
) => platforms.filter((p) => captions[p] === undefined && hasCaption(formats[p]));

// ───────────────────────────────────────────── polls

export const POLL_OPTION_MAX: Record<"x" | "linkedin", number> = { x: 25, linkedin: 30 };
export const POLL_MIN = 2;
export const POLL_MAX = 4;
export const X_POLL_DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const LINKEDIN_POLL = ["1d", "3d", "1w", "2w"] as const;
export type LinkedInPollLength = (typeof LINKEDIN_POLL)[number];
export const LINKEDIN_POLL_LABEL: Record<LinkedInPollLength, string> = {
  "1d": "1 day",
  "3d": "3 days",
  "1w": "1 week",
  "2w": "2 weeks",
};

export type Poll = { options: string[]; x_days: number; linkedin: LinkedInPollLength };
export const blankPoll = (): Poll => ({ options: ["", ""], x_days: 1, linkedin: "1w" });

/** The poll's footer on the phone: X "0 votes · 7 days left", LinkedIn "0 votes • 1w left". */
export function pollFooter(platform: "x" | "linkedin", poll: Poll): string {
  if (platform === "x")
    return `0 votes · ${poll.x_days} ${poll.x_days === 1 ? "day" : "days"} left`;
  return `0 votes • ${poll.linkedin} left`;
}

/** Problems with the poll for the platforms that post it (options counted, lengths per platform). */
export function pollProblems(
  poll: Poll | null,
  platforms: readonly ("x" | "linkedin")[],
): { count: string | null; length: string | null } {
  const filled = (poll?.options ?? []).filter((o) => o.trim());
  const count =
    filled.length < POLL_MIN || filled.length > POLL_MAX
      ? `Poll needs ${POLL_MIN}–${POLL_MAX} options (has ${filled.length})`
      : null;
  let length: string | null = null;
  for (const p of platforms) {
    const i = (poll?.options ?? []).findIndex((o) => charCount(o.trim()) > POLL_OPTION_MAX[p]);
    if (i >= 0) {
      length = `Option ${i + 1} is over ${REVIEW_PLATFORM_NAME[p]}’s ${POLL_OPTION_MAX[p]}`;
      break;
    }
  }
  return { count, length };
}

// ───────────────────────────────────────────── X threads

export type ThreadPart<M = { type: MediaType }> = { text: string; media: M[] };
export const X_THREAD_MAX_PARTS = 25;

/** Media a thread part can take: up to 4 images or one video. null = fine. */
export function partMediaProblem(media: readonly { type: MediaType }[]): string | null {
  if (media.some((m) => m.type === "pdf")) return "X can’t post a PDF.";
  const videos = media.filter((m) => m.type === "video").length;
  if (videos && media.length > 1) return "One video, or up to 4 images, per part.";
  if (media.length > 4) return "Up to 4 images per part.";
  return null;
}

/** The whole thread: part 1 is X's caption with the post's media, then the parts. */
export function threadCheck(
  first: string,
  parts: readonly ThreadPart[],
): { ok: boolean; label: string } {
  const all = [first, ...parts.map((p) => p.text)];
  const n = all.length;
  const label = `Thread: ${n} ${n === 1 ? "part" : "parts"}`;
  const empty = all.findIndex((t, i) => !t.trim() && !(i > 0 && parts[i - 1].media.length));
  if (n < 2) return { ok: false, label: `${label}, add a second` };
  if (empty >= 0) return { ok: false, label: `Thread part ${empty + 1} is empty` };
  const long = all.findIndex((t) => charCount(t) > CAPTION_LIMIT.x);
  if (long >= 0) return { ok: false, label: `Thread part ${long + 1} is over 280` };
  const media = parts.findIndex((p) => partMediaProblem(p.media));
  if (media >= 0) return { ok: false, label: `Thread part ${media + 2}: too much media` };
  return { ok: true, label };
}

// ───────────────────────────────────────────── links

export type LinkCard = { url: string; domain: string; title: string | null; image: string | null };

/** "example.com/a" → "https://example.com/a"; null if it isn't a web address. */
export function normalizeUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** "https://www.example.com/a" → "example.com". */
export const domainOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

// ───────────────────────────────────────────── checks under the preview

export type ReviewCheck = {
  id: string;
  /** true = fine, false = needs a look, null = nothing to check yet. */
  ok: boolean | null;
  label: string;
};

type CheckInput = {
  /** The platform on the preview tab (the format checks are for it). */
  platform: ReviewPlatform | null;
  platforms: readonly ReviewPlatform[];
  caption: string;
  captions?: Captions;
  formats?: Formats;
  /** The main media; a platform in `own` shows its own instead. */
  media: readonly (MediaLike & { pages?: number | null })[];
  own?: OwnMedia<MediaLike & { pages?: number | null }>;
  poll?: Poll | null;
  thread?: readonly ThreadPart[];
  link?: LinkCard | null;
};

const NOUN: Partial<Record<FormatId, string>> = { reel: "Reel", story: "Story", video: "Video" };

/** Photos: the cover's shape (4:5 fills Instagram's feed) and how many there are (X shows 4). */
function stillChecks(
  platform: ReviewPlatform,
  media: readonly MediaLike[],
  ratio: string | null,
): ReviewCheck[] {
  const ideal = platform === "instagram" ? "4:5" : null;
  const out: ReviewCheck[] = [
    !ratio
      ? { id: "cover", ok: null, label: "Cover size unknown" }
      : !ideal || ratio === ideal
        ? { id: "cover", ok: true, label: `Cover is ${ratio}` }
        : { id: "cover", ok: false, label: `Cover is ${ratio}, ${ideal} fills the screen` },
  ];
  if (platform === "x")
    out.push(
      media.length > 4
        ? { id: "slides", ok: false, label: `X shows 4 of ${media.length} images, use a Thread` }
        : { id: "slides", ok: true, label: `${media.length} of 4 images` },
    );
  else if (media.length > 1)
    out.push({
      id: "slides",
      ok: media.length <= MAX_IMAGES,
      label: `${media.length} of ${MAX_IMAGES} slides`,
    });
  return out;
}

/** The caption check (every ticked platform), then one or two checks for the format on the tab. */
export function reviewChecks(input: CheckInput): ReviewCheck[] {
  const { platform, platforms, caption } = input;
  const own = input.own ?? {};
  const media = platform ? mediaFor(platform, input.media, own) : input.media;
  const captions = input.captions ?? {};
  const formats = input.formats ?? {};
  const checks: ReviewCheck[] = [];

  const over = overLimitPer(platforms, caption, captions, formats);
  const counted = platforms.filter((p) => hasCaption(formats[p]));
  checks.push(
    !platforms.length
      ? { id: "caption", ok: null, label: "Pick a platform" }
      : !counted.length
        ? { id: "caption", ok: null, label: "Stories have no caption" }
        : over.length
          ? {
              id: "caption",
              ok: false,
              label: `Caption too long for ${over.map((o) => REVIEW_PLATFORM_NAME[o.platform]).join(", ")}`,
            }
          : {
              id: "caption",
              ok: true,
              label:
                counted.length === 1
                  ? `Caption fits on ${REVIEW_PLATFORM_NAME[counted[0]]}`
                  : counted.length === 2
                    ? "Caption fits on both"
                    : `Caption fits on all ${counted.length}`,
            },
  );
  if (!platform) {
    checks.push({
      id: "media",
      ok: null,
      label: media.length ? "Pick a platform" : "No media yet",
    });
    return checks;
  }

  const format = resolveFormat(platform, formats[platform], media);
  const cover = media[0];
  const ratio = cover?.width && cover.height ? ratioLabel(cover.width, cover.height) : null;
  const tall = (noun: string): ReviewCheck =>
    !cover
      ? { id: "shape", ok: null, label: "No media yet" }
      : !ratio
        ? { id: "shape", ok: null, label: `${noun} size unknown` }
        : ratio === "9:16"
          ? { id: "shape", ok: true, label: `${noun} is 9:16` }
          : { id: "shape", ok: false, label: `${noun} is ${ratio}, 9:16 fills the screen` };

  switch (format) {
    case null:
      checks.push({ id: "media", ok: null, label: "No media yet" });
      break;
    case "text":
      checks.push({ id: "format", ok: true, label: "Text post" });
      break;
    case "story":
    case "reel":
      checks.push(tall(NOUN[format]!));
      if (format === "story" && media.length > 1)
        checks.push({ id: "frames", ok: true, label: `${media.length} story frames` });
      break;
    case "video":
      if (platform === "tiktok") checks.push(tall("Video"));
      else
        checks.push(
          ratio
            ? { id: "shape", ok: true, label: `Video is ${ratio}` }
            : { id: "shape", ok: null, label: "Video size unknown" },
        );
      break;
    case "photo":
      if (platform === "tiktok") {
        checks.push(tall("Cover"));
        checks.push({
          id: "slides",
          ok: media.length <= 35,
          label: `${media.length} of 35 photos`,
        });
        break;
      }
      checks.push(...stillChecks(platform, media, ratio));
      break;
    case "post":
    case "carousel":
    case "photos":
    case "image":
    case "images":
      checks.push(...stillChecks(platform, media, ratio));
      break;
    case "document": {
      const pages = cover?.pages ?? null;
      checks.push(
        pages == null
          ? { id: "document", ok: null, label: "Document pages unknown" }
          : pages > MAX_PDF_PAGES
            ? {
                id: "document",
                ok: false,
                label: `Document has ${pages} pages, LinkedIn takes 300`,
              }
            : {
                id: "document",
                ok: true,
                label: `Document: ${pages} ${pages === 1 ? "page" : "pages"}`,
              },
      );
      break;
    }
    case "poll": {
      const pollOn = platforms.filter(
        (p): p is "x" | "linkedin" =>
          (p === "x" || p === "linkedin") &&
          resolveFormat(p, formats[p], mediaFor(p, input.media, own)) === "poll",
      );
      const problems = pollProblems(input.poll ?? null, pollOn);
      const filled = (input.poll?.options ?? []).filter((o) => o.trim()).length;
      checks.push(
        problems.count
          ? { id: "poll", ok: false, label: problems.count }
          : { id: "poll", ok: true, label: `Poll has ${filled} options` },
      );
      checks.push(
        problems.length
          ? { id: "options", ok: false, label: problems.length }
          : { id: "options", ok: filled ? true : null, label: "Options fit" },
      );
      break;
    }
    case "thread": {
      const t = threadCheck(captionFor("x", caption, captions), input.thread ?? []);
      checks.push({ id: "thread", ...t });
      break;
    }
    case "link": {
      const link = input.link ?? null;
      checks.push(
        !link
          ? { id: "link", ok: false, label: "Add the link" }
          : link.title
            ? { id: "link", ok: true, label: `Link card: ${link.domain}` }
            : { id: "link", ok: null, label: `No preview for ${link.domain}, shows the domain` },
      );
      break;
    }
  }
  return checks;
}

/**
 * What the formats still need before "Add to review link" (after uploads, platforms and link), in the order they're
 * listed: every ticked platform's caption must fit, and each format must have what it needs. [] = nothing.
 */
export function formatProblems(input: Omit<CheckInput, "platform">): string[] {
  const { platforms, caption, media } = input;
  const captions = input.captions ?? {};
  const formats = input.formats ?? {};
  const resolved = (p: ReviewPlatform) =>
    resolveFormat(p, formats[p], mediaFor(p, media, input.own ?? {}));
  const on = (f: FormatId) => platforms.filter((p) => resolved(p) === f);
  const out: string[] = [];

  for (const o of overLimitPer(platforms, caption, captions, formats))
    out.push(
      `Caption is over ${REVIEW_PLATFORM_NAME[o.platform]}’s ${CAPTION_LIMIT[o.platform].toLocaleString("en-US")} limit`,
    );
  if (on("link").length && !input.link) out.push("Add the link");
  const polls = on("poll") as ("x" | "linkedin")[];
  if (polls.length) {
    const { count, length } = pollProblems(input.poll ?? null, polls);
    if (count) out.push(count);
    if (length) out.push(length);
    if (!captionFor(polls[0], caption, captions).trim())
      out.push("Write the poll question in the caption");
  }
  if (on("thread").length) {
    const t = threadCheck(captionFor("x", caption, captions), input.thread ?? []);
    if (!t.ok) out.push(t.label);
  }
  const textOnly = platforms.filter((p) => resolved(p) === "text");
  if (textOnly.some((p) => !captionFor(p, caption, captions).trim()))
    out.push("Write the caption for the text post");
  return out;
}

/**
 * Why "Add to review link" and "Save draft" can't be pressed, most important first ([] = they can). A draft only
 * needs finished uploads and something in it; "Add to review link" also needs a platform that can take the post,
 * everything its formats need, and a review link. `ticked` = the platforms as ticked (some may not fit the media).
 */
export function saveBlockers(input: {
  uploading: boolean;
  failed: boolean;
  hasContent: boolean;
  ticked: readonly ReviewPlatform[];
  linkId: string | null;
  format: Omit<CheckInput, "platform">;
}): { add: string[]; draft: string[] } {
  const draft: string[] = [];
  if (input.uploading) draft.push("Wait for uploads to finish");
  if (input.failed) draft.push("Remove the files that didn’t upload");
  // Polish round (16 Dec): nothing is ticked on a new post; every save needs at least one platform.
  if (!input.ticked.length) draft.push("Pick at least one platform");
  if (!input.hasContent) draft.push("Add media or write a caption");

  const add = [...draft];
  const { platforms, media, own } = input.format;
  // Polish round: "Its own media" turned on and left empty (it starts empty now).
  for (const p of input.ticked)
    if (own?.[p] && own[p].length === 0)
      add.push(`Add ${REVIEW_PLATFORM_NAME[p]}’s own media, or switch it to Main media`);
  if (input.hasContent && input.ticked.length && !platforms.length) {
    // Nothing left that can take it: say what the ticked ones are missing, else ask for one.
    const why = input.ticked
      .map((p) => platformBlocked(p, mediaFor(p, media, own ?? {})))
      .filter((r) => r !== null);
    add.push(...(why.length ? why.map((r) => r.replace(/\.$/, "")) : ["Pick a platform"]));
  }
  if (input.hasContent && platforms.length) add.push(...formatProblems(input.format));
  if (!input.linkId) add.push("Pick a review link");
  return { add, draft };
}

// ───────────────────────────────────────────── preview views

/**
 * Feed / Profile / Opened (Round D, phone kits: a profile view on every platform). TikTok: For You / Profile (no
 * opened view: the video is already full screen). A Story: Feed / Full screen (stories aren't on the profile); a
 * Reel: Feed / Full screen, and on Instagram its Profile too.
 */
export type PreviewView = "feed" | "profile" | "opened" | "full";

/** The View toggle's options for a platform and format: every option, and whether it can be picked. */
export function previewViews(
  platform: ReviewPlatform | null,
  format: FormatId | null,
): { view: PreviewView; enabled: boolean }[] {
  const on = (view: PreviewView) => ({ view, enabled: true });
  if (format === "story") return [on("feed"), on("full")];
  if (format === "reel")
    return [on("feed"), ...(platform === "instagram" ? [on("profile")] : []), on("full")];
  if (platform === "tiktok") return [on("feed"), on("profile")];
  return [on("feed"), on("profile"), on("opened")];
}

/** The View toggle's name for a view ("For You" on TikTok). */
export function viewLabel(view: PreviewView, platform: ReviewPlatform | null): string {
  if (view === "feed") return platform === "tiktok" ? "For You" : "Feed";
  return { profile: "Profile", opened: "Opened", full: "Full screen" }[view];
}

/** The view to show: the one picked if this platform and format have it, else its nearest (opened ↔ full). */
export function pickView(
  chosen: PreviewView,
  platform: ReviewPlatform | null,
  format: FormatId | null,
): PreviewView {
  const ok = previewViews(platform, format)
    .filter((v) => v.enabled)
    .map((v) => v.view);
  if (ok.includes(chosen)) return chosen;
  if (chosen === "opened" && ok.includes("full")) return "full";
  if (chosen === "full" && ok.includes("opened")) return "opened";
  return "feed";
}
