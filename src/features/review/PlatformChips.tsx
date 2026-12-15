// Each platform's logo (Simple Icons glyphs, components/icons/BrandIcons) and its "Format" select: picked from the
// media and changeable; formats that don't fit the media are listed but disabled, with what they need.
// Round B1 (14 Dec): the "Post on" chips became the editor's Versions list (VersionsList.tsx); the Format select
// sits in the version's panel.
import type { ComponentType } from "react";
import {
  FacebookIcon,
  InstagramIcon,
  LinkedInIcon,
  TikTokIcon,
  XIcon,
} from "../../components/icons/BrandIcons";
import { FORMATS, type FormatId, formatLabel, formatNeeds, formatReason } from "./review-formats";
import { type MediaType, REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";
import { NativeSelect } from "../../components/NativeSelect";

export const PLATFORM_LOGO: Record<
  ReviewPlatform,
  ComponentType<{ size?: number | string; className?: string }>
> = {
  instagram: InstagramIcon,
  facebook: FacebookIcon,
  x: XIcon,
  linkedin: LinkedInIcon,
  tiktok: TikTokIcon,
};

export function FormatSelect({
  platform,
  value,
  media,
  onChange,
}: {
  platform: ReviewPlatform;
  value: FormatId | null;
  media: readonly { type: MediaType }[];
  onChange: (f: FormatId) => void;
}) {
  const Logo = PLATFORM_LOGO[platform];
  const id = `format-${platform}`;
  return (
    <li className="flex min-h-11 items-center gap-1.5 rounded-control border border-line bg-surface pl-2.5 focus-within:border-ink md:min-h-9">
      <label htmlFor={id} className="flex items-center gap-1.5 text-small text-muted-strong">
        <Logo size={12} />
        <span className="sr-only">{REVIEW_PLATFORM_NAME[platform]} format</span>
        <span aria-hidden="true">{REVIEW_PLATFORM_NAME[platform]}</span>
      </label>
      <NativeSelect
        id={id}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value as FormatId)}
        chevronSize={14}
        className="min-h-11 bg-transparent text-small font-medium outline-none md:min-h-9"
      >
        {value === null && <option value="">Pick</option>}
        {FORMATS[platform].map((f) => {
          const reason = formatReason(platform, f, media);
          return (
            <option key={f} value={f} disabled={!!reason} title={reason ?? undefined}>
              {formatLabel(platform, f)}
              {reason ? ` (needs ${formatNeeds(platform, f)})` : ""}
            </option>
          );
        })}
      </NativeSelect>
    </li>
  );
}
