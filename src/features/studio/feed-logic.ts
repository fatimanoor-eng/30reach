// 19c "In the feed" (4 Dec 2026): the line under the feed mock, "Next to Hims and Ro in the same feed: stands
// out (dark)". From the Brand page's competitor look (pull_looks, made once per pull); no AI here. A post stands
// out when none of the competitors' main colours is the same colour as its background. Pure: feed-logic.test.ts.
import type { LookBrand } from "../brand/look-rules";
import { colourName } from "../brand/look-rules";
import { styleColours } from "./render/spec";
import type { VisualFormat, VisualSpec } from "./visual-spec";

const list = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** Null when there's no competitor look yet (the line is left out). */
export function feedLine(
  spec: Pick<VisualSpec, "brand" | "style" | "bg">,
  brands: readonly LookBrand[] | null | undefined,
): string | null {
  const others = (brands ?? []).filter((b) => b.key !== "client" && b.palette.length);
  if (!others.length) return null;
  const bg = colourName(styleColours(spec.brand.palette, spec.style, spec.bg).bg);
  const like = others.filter((b) => b.palette.slice(0, 2).some((hex) => colourName(hex) === bg));
  const near = list(others.slice(0, 2).map((b) => b.name));
  if (!like.length) return `Next to ${near} in the same feed: stands out (${bg})`;
  return `Next to ${near} in the same feed: blends in with ${list(like.slice(0, 2).map((b) => b.name))} (${bg})`;
}

export type FeedKind = "instagram" | "tiktok" | "story" | "text-first";

/** Which feed a post goes in: its format first (a story), then its platform. */
export function feedKind(
  platform: string | null | undefined,
  format?: VisualFormat | null,
): FeedKind {
  if (format === "story") return "story";
  if (platform === "tiktok" || format === "cover") return "tiktok";
  if (platform === "linkedin" || platform === "facebook" || platform === "x") return "text-first";
  return "instagram";
}

export const FEED_NAME: Record<FeedKind, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  story: "Story",
  "text-first": "LinkedIn",
};
