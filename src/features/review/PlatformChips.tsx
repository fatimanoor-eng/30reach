// "Post on" (22d): one chip per platform with its logo (Simple Icons glyphs, components/icons/BrandIcons).
// Ink when on, outlined when off. TikTok is faint until the post is a video, with the design's note under it.
import type { ComponentType } from "react";
import {
  FacebookIcon,
  InstagramIcon,
  LinkedInIcon,
  TikTokIcon,
  XIcon,
} from "../../components/icons/BrandIcons";
import { REVIEW_PLATFORM_NAME, REVIEW_PLATFORMS, type ReviewPlatform } from "./review-rules";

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

export function PlatformChips({
  value,
  onChange,
  tiktokOk,
}: {
  value: ReviewPlatform[];
  onChange: (next: ReviewPlatform[]) => void;
  tiktokOk: boolean;
}) {
  return (
    <fieldset>
      <legend className="mb-2.5 text-body-sm font-medium">Post on</legend>
      <div className="flex flex-wrap gap-2">
        {REVIEW_PLATFORMS.map((p) => {
          const Logo = PLATFORM_LOGO[p];
          const off = p === "tiktok" && !tiktokOk;
          const on = !off && value.includes(p);
          return (
            <button
              key={p}
              type="button"
              aria-pressed={on}
              aria-disabled={off || undefined}
              aria-describedby={off ? "tiktok-note" : undefined}
              onClick={() => {
                if (off) return;
                onChange(on ? value.filter((v) => v !== p) : [...value, p]);
              }}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-body-sm transition-colors md:min-h-9 ${
                on
                  ? "border-ink bg-ink text-white"
                  : off
                    ? "cursor-not-allowed border-line text-muted opacity-60"
                    : "border-line bg-surface text-ink hover:border-ink"
              }`}
            >
              <Logo size={14} />
              {REVIEW_PLATFORM_NAME[p]}
            </button>
          );
        })}
      </div>
      {!tiktokOk && (
        <p id="tiktok-note" className="mt-2.5 text-small text-muted">
          TikTok turns on when you add a video.
        </p>
      )}
    </fieldset>
  );
}
