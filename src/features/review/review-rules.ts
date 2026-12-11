// Review, Part 1 (Figma 22d / 22e, 10 Dec): pure rules for the composer and the preview. Tested in
// review-rules.test.ts.
// - caption limits per platform (the strictest one ticked counts; the platforms over it are named);
// - media: images (a carousel, ≤ 10) or one video (≤ 50 MB), never both; TikTok only with a video;
// - "Goes live" is Eastern Time (America/New_York), stored as an instant;
// - the three checks under the preview: caption fits, cover ratio, slide count.

export type ReviewPlatform = "instagram" | "facebook" | "x" | "linkedin" | "tiktok";
export const REVIEW_PLATFORMS: readonly ReviewPlatform[] = [
  "instagram",
  "facebook",
  "x",
  "linkedin",
  "tiktok",
];
export const REVIEW_PLATFORM_NAME: Record<ReviewPlatform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  x: "X",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
};

/** Caption limits in characters. TikTok's is 4,000 (raised from 2,200 in 2023). */
export const CAPTION_LIMIT: Record<ReviewPlatform, number> = {
  x: 280,
  instagram: 2200,
  linkedin: 3000,
  tiktok: 4000,
  facebook: 63206,
};

/** Characters as people count them (an emoji is one), not UTF-16 units. */
export const charCount = (s: string) => Array.from(s).length;

/** The strictest limit among the ticked platforms, or null when none is ticked. */
export function strictestLimit(
  platforms: readonly ReviewPlatform[],
): { platform: ReviewPlatform; limit: number } | null {
  let best: { platform: ReviewPlatform; limit: number } | null = null;
  for (const p of REVIEW_PLATFORMS)
    if (platforms.includes(p) && (!best || CAPTION_LIMIT[p] < best.limit))
      best = { platform: p, limit: CAPTION_LIMIT[p] };
  return best;
}

/** The ticked platforms the caption is too long for, with by how much. */
export function overLimit(
  caption: string,
  platforms: readonly ReviewPlatform[],
): { platform: ReviewPlatform; by: number }[] {
  const n = charCount(caption);
  return REVIEW_PLATFORMS.filter((p) => platforms.includes(p) && n > CAPTION_LIMIT[p]).map(
    (platform) => ({ platform, by: n - CAPTION_LIMIT[platform] }),
  );
}

/** "Over on X by 12 and LinkedIn by 3." or "". */
export function overLine(over: readonly { platform: ReviewPlatform; by: number }[]): string {
  if (!over.length) return "";
  const parts = over.map(
    (o) => `${REVIEW_PLATFORM_NAME[o.platform]} by ${o.by.toLocaleString("en-US")}`,
  );
  const list =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Too long for ${list}.`;
}

/** X shows the part over 280 in red: [the part that fits, the part over]. */
export function splitAtLimit(caption: string, limit: number): [string, string] {
  const chars = Array.from(caption);
  return [chars.slice(0, limit).join(""), chars.slice(limit).join("")];
}

/**
 * A feed caption cut at about `max` characters, at a word break, for "… more". Line breaks count as a
 * cut too: Instagram stops at the first one (`lines` 1); Facebook and LinkedIn after about 3 lines.
 */
export function feedCut(caption: string, max = 125, lines = 1): { text: string; cut: boolean } {
  const text = caption.trim();
  let lineBreak = -1;
  for (let i = 0; i < lines; i++) {
    lineBreak = text.indexOf("\n", lineBreak + 1);
    if (lineBreak === -1) break;
  }
  const chars = Array.from(text);
  if (chars.length <= max && lineBreak === -1) return { text, cut: false };
  let head = chars.slice(0, max).join("");
  if (lineBreak !== -1 && lineBreak < head.length) head = text.slice(0, lineBreak);
  else if (chars.length > max) {
    const space = head.lastIndexOf(" ");
    if (space > max * 0.6) head = head.slice(0, space);
  }
  return { text: head.replace(/[\s.,;:!?…-]+$/u, ""), cut: true };
}

/** The caption in runs, hashtags marked (they show in blue when opened). */
export function captionParts(caption: string): { text: string; tag: boolean }[] {
  const out: { text: string; tag: boolean }[] = [];
  const re = /#[\p{L}\p{N}_]+/gu;
  let at = 0;
  for (const m of caption.matchAll(re)) {
    if (m.index! > at) out.push({ text: caption.slice(at, m.index), tag: false });
    out.push({ text: m[0], tag: true });
    at = m.index! + m[0].length;
  }
  if (at < caption.length) out.push({ text: caption.slice(at), tag: false });
  return out;
}

// ───────────────────────────────────────────── media

export type MediaType = "image" | "video";
/** One file of a post, as saved in review_posts.media (first = cover). */
export type ReviewMedia = {
  path: string;
  type: MediaType;
  width: number | null;
  height: number | null;
};

export const MAX_IMAGES = 10;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 1600;
export const JPEG_QUALITY = 0.85;

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime"];

/** Image, video or neither, by type (or extension: some systems send .mov with no type). */
export function kindOfFile(file: { type: string; name: string }): MediaType | null {
  if (IMAGE_TYPES.includes(file.type)) return "image";
  if (VIDEO_TYPES.includes(file.type)) return "video";
  if (file.type) return null;
  if (/\.(png|jpe?g|webp)$/i.test(file.name)) return "image";
  if (/\.(mp4|mov)$/i.test(file.name)) return "video";
  return null;
}

/** "72 MB" */
export const megabytes = (bytes: number) => `${Math.ceil(bytes / (1024 * 1024))} MB`;

/**
 * Which dropped files can join the post, and why the others can't. A post is images (a carousel, ≤ 10) or
 * one video; never both.
 */
export function checkAdd<F extends { type: string; name: string; size: number }>(
  existing: readonly { type: MediaType }[],
  files: readonly F[],
): { accept: { file: F; type: MediaType }[]; errors: string[] } {
  const errors: string[] = [];
  const known: { file: F; type: MediaType }[] = [];
  for (const file of files) {
    const type = kindOfFile(file);
    if (!type) errors.push(`${file.name} isn’t a PNG, JPG, WebP, MP4 or MOV.`);
    else if (type === "video" && file.size > MAX_VIDEO_BYTES)
      errors.push(
        `${file.name} is ${megabytes(file.size)}. Videos can be up to 50 MB (the Supabase free plan’s limit). Trim or compress it first.`,
      );
    else known.push({ file, type });
  }
  const hasVideo = existing.some((m) => m.type === "video");
  const hasImages = existing.some((m) => m.type === "image");
  const videos = known.filter((k) => k.type === "video");
  const images = known.filter((k) => k.type === "image");
  const MIX =
    "A post is either images (a carousel) or one video, not both. Remove what’s there to switch.";

  if (videos.length && (hasImages || hasVideo || images.length || videos.length > 1)) {
    if (hasVideo || videos.length > 1) errors.push("One video per post.");
    else errors.push(MIX);
    if (hasVideo || hasImages) return { accept: [], errors };
    // Images and a video dropped together on an empty post: keep the images.
    return { accept: images.slice(0, MAX_IMAGES), errors };
  }
  if (images.length && hasVideo) return { accept: [], errors: [...errors, MIX] };

  const room = MAX_IMAGES - existing.length;
  if (images.length > room) {
    errors.push(
      room <= 0
        ? `A carousel holds up to ${MAX_IMAGES} images.`
        : `A carousel holds up to ${MAX_IMAGES} images, so ${images.length - room} weren’t added.`,
    );
    return { accept: [...videos, ...images.slice(0, Math.max(0, room))], errors };
  }
  return { accept: known, errors };
}

/** "6 images · carousel" · "1 image" · "1 video" · "". */
export function mediaSummary(media: readonly { type: MediaType }[]): string {
  if (!media.length) return "";
  if (media[0].type === "video") return "1 video";
  return media.length === 1 ? "1 image" : `${media.length} images · carousel`;
}

/** TikTok needs a video (Part 1: no photo mode). */
export const tiktokAllowed = (media: readonly { type: MediaType }[]) =>
  media.length === 1 && media[0].type === "video";

/** Ticked platforms in the usual order, TikTok dropped when there's no video. */
export function normalizePlatforms(
  platforms: readonly ReviewPlatform[],
  media: readonly { type: MediaType }[],
): ReviewPlatform[] {
  return REVIEW_PLATFORMS.filter(
    (p) => platforms.includes(p) && (p !== "tiktok" || tiktokAllowed(media)),
  );
}

/** Drag to reorder: the item at `from` moves to `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from === to || from < 0 || to < 0 || from >= out.length || to >= out.length) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** {client_id}/{post_id}/{n}.{ext}; n never repeats within a post (files are never overwritten). */
export const mediaPath = (clientId: string, postId: string, n: number, ext: string) =>
  `${clientId}/${postId}/${n}.${ext}`;

/** The next free n for a post, from the paths it has used. */
export function nextMediaNumber(paths: readonly string[]): number {
  let max = 0;
  for (const p of paths) {
    const n = Number(p.split("/").pop()?.split(".")[0]);
    if (Number.isInteger(n) && n > max) max = n;
  }
  return max + 1;
}

export function extensionFor(type: MediaType, file: { type: string; name: string }): string {
  if (type === "image") return "jpg";
  return file.type === "video/quicktime" || /\.mov$/i.test(file.name) ? "mov" : "mp4";
}

/** Common shapes by name ("4:5", "9:16"…), else the ratio to two decimals ("1.33:1"). */
export function ratioLabel(width: number, height: number): string {
  const r = width / height;
  const named: [string, number][] = [
    ["1:1", 1],
    ["4:5", 4 / 5],
    ["3:4", 3 / 4],
    ["9:16", 9 / 16],
    ["16:9", 16 / 9],
    ["4:3", 4 / 3],
    ["1.91:1", 1.91],
    ["2:3", 2 / 3],
    ["3:2", 3 / 2],
  ];
  const hit = named.find(([, v]) => Math.abs(r - v) / v < 0.02);
  return hit ? hit[0] : `${r.toFixed(2)}:1`;
}

export type ReviewCheck = {
  id: "caption" | "cover" | "slides";
  /** true = fine, false = needs a look, null = nothing to check yet. */
  ok: boolean | null;
  label: string;
};

/** The three checks under the preview (22d): caption fits, cover ratio, slide count. */
export function reviewChecks({
  caption,
  platforms,
  media,
}: {
  caption: string;
  platforms: readonly ReviewPlatform[];
  media: readonly { type: MediaType; width: number | null; height: number | null }[];
}): ReviewCheck[] {
  const over = overLimit(caption, platforms);
  const captionCheck: ReviewCheck = !platforms.length
    ? { id: "caption", ok: null, label: "Pick a platform" }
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
            platforms.length === 1
              ? `Caption fits on ${REVIEW_PLATFORM_NAME[platforms[0]]}`
              : platforms.length === 2
                ? "Caption fits on both"
                : `Caption fits on all ${platforms.length}`,
        };

  const cover = media[0];
  let coverCheck: ReviewCheck;
  if (!cover) coverCheck = { id: "cover", ok: null, label: "No cover yet" };
  else if (!cover.width || !cover.height)
    coverCheck = { id: "cover", ok: null, label: "Cover size unknown" };
  else {
    const label = ratioLabel(cover.width, cover.height);
    const tall =
      platforms.includes("tiktok") || (cover.type === "video" && platforms.includes("instagram"));
    const ideal = tall ? "9:16" : platforms.includes("instagram") ? "4:5" : null;
    const noun = cover.type === "video" ? "Video" : "Cover";
    coverCheck =
      !ideal || label === ideal
        ? { id: "cover", ok: true, label: `${noun} is ${label}` }
        : { id: "cover", ok: false, label: `${noun} is ${label}, ${ideal} fills the screen` };
  }

  let slides: ReviewCheck;
  if (!media.length) slides = { id: "slides", ok: null, label: "No media yet" };
  else if (media[0].type === "video") slides = { id: "slides", ok: true, label: "1 video" };
  else if (platforms.includes("x") && media.length > 4)
    slides = { id: "slides", ok: false, label: `X shows 4 of ${media.length} images` };
  else
    slides = {
      id: "slides",
      ok: media.length <= MAX_IMAGES,
      label: `${media.length} of ${MAX_IMAGES} ${media.length === 1 ? "slide" : "slides"}`,
    };
  return [captionCheck, coverCheck, slides];
}

/** X's image grid: how 1–4 images sit (cell spans in a 2 × 2 grid). */
export function xGrid(n: number): { col: string; row: string }[] {
  if (n <= 1) return [{ col: "span 2", row: "span 2" }];
  if (n === 2)
    return [
      { col: "span 1", row: "span 2" },
      { col: "span 1", row: "span 2" },
    ];
  if (n === 3)
    return [
      { col: "span 1", row: "span 2" },
      { col: "span 1", row: "span 1" },
      { col: "span 1", row: "span 1" },
    ];
  return Array.from({ length: 4 }, () => ({ col: "span 1", row: "span 1" }));
}

/** Profile grid (22e): this post, then the link's other posts, then grey placeholders, to fill `size`. */
export function gridTiles<T>(
  current: T,
  others: readonly T[],
  size = 12,
): ({ kind: "current"; item: T } | { kind: "other"; item: T } | { kind: "empty" })[] {
  const tiles: ({ kind: "current"; item: T } | { kind: "other"; item: T } | { kind: "empty" })[] = [
    { kind: "current", item: current },
    ...others.slice(0, size - 1).map((item) => ({ kind: "other" as const, item })),
  ];
  while (tiles.length < size) tiles.push({ kind: "empty" });
  return tiles;
}

// ───────────────────────────────────────────── Goes live (Eastern Time)

export const ET_ZONE = "America/New_York";

/** Minutes the zone is ahead of UTC at an instant (ET: −300 or −240). */
function zoneOffset(ms: number, zone = ET_ZONE): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60_000);
}

/** "2026-12-28T12:00" in ET → an ISO instant ("2026-12-28T17:00:00.000Z"); null if it isn't a date. */
export function etToIso(local: string): string | null {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let ms = guess - zoneOffset(guess) * 60_000;
  ms = guess - zoneOffset(ms) * 60_000; // the right side of a DST change
  return new Date(ms).toISOString();
}

/** An instant → "2026-12-28T12:00" in ET (for the date-time input). */
export function isoToEt(iso: string): string {
  const ms = Date.parse(iso);
  const local = new Date(ms + zoneOffset(ms) * 60_000);
  return local.toISOString().slice(0, 16);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "28 Dec, 12 pm ET" · "28 Dec, 9:30 am ET". */
export function goesLiveLabel(iso: string): string {
  const [date, time] = isoToEt(iso).split("T");
  const [, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  const clock = mi ? `${hour12}:${String(mi).padStart(2, "0")}` : `${hour12}`;
  return `${d} ${MONTHS[mo - 1]}, ${clock} ${h < 12 ? "am" : "pm"} ET`;
}

/** "28 December" (Instagram's opened post), "28 Dec" (short), in ET. */
export function etDay(iso: string, long = false): string {
  const [, mo, d] = isoToEt(iso).slice(0, 10).split("-").map(Number);
  return `${d} ${(long ? MONTHS_LONG : MONTHS)[mo - 1]}`;
}

/** First line of a caption for lists ("Untitled post" when empty). */
export function firstLine(caption: string, max = 80): string {
  const line = caption.trim().split("\n")[0]?.trim() ?? "";
  if (!line) return "No caption yet";
  const chars = Array.from(line);
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : line;
}

/** "just now" · "2 min ago" · "3 h ago" · "28 Dec" (for the status pill: "Draft · saved 2 min ago"). */
export function savedAgo(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return etDay(iso);
}
