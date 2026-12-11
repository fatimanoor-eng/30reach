// "Post on" (22d): one chip per platform with its logo (Simple Icons glyphs, components/icons/BrandIcons).
// Ink when on, outlined when off. A chip that can't take the post (Instagram / TikTok with no media, anything
// but LinkedIn with a PDF) is faint, with the reason under the chips.
// Round 2 (11 Dec): under the chips, a small "Format" select per ticked platform, picked from the media and
// changeable; formats that don't fit the media are listed but disabled, with the reason.
import type { ComponentType } from "react";
import {
  FacebookIcon,
  InstagramIcon,
  LinkedInIcon,
  TikTokIcon,
  XIcon,
} from "../../components/icons/BrandIcons";
import {
  FORMATS,
  type FormatId,
  formatLabel,
  formatNeeds,
  formatReason,
  type Formats,
  platformBlocked,
} from "./review-formats";
import {
  type MediaType,
  REVIEW_PLATFORM_NAME,
  REVIEW_PLATFORMS,
  type ReviewPlatform,
} from "./review-rules";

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
  media,
  formats,
  onFormat,
}: {
  value: ReviewPlatform[];
  onChange: (next: ReviewPlatform[]) => void;
  media: readonly { type: MediaType }[];
  /** Resolved formats of the ticked platforms. */
  formats: Formats;
  onFormat: (platform: ReviewPlatform, format: FormatId) => void;
}) {
  const blocked = Object.fromEntries(
    REVIEW_PLATFORMS.map((p) => [p, platformBlocked(p, media)]),
  ) as Record<ReviewPlatform, string | null>;
  const notes = [...new Set(REVIEW_PLATFORMS.map((p) => blocked[p]).filter(Boolean))] as string[];
  return (
    <fieldset>
      <legend className="mb-2.5 text-body-sm font-medium">Post on</legend>
      <div className="flex flex-wrap gap-2">
        {REVIEW_PLATFORMS.map((p) => {
          const Logo = PLATFORM_LOGO[p];
          const off = !!blocked[p];
          const on = !off && value.includes(p);
          return (
            <button
              key={p}
              type="button"
              aria-pressed={on}
              aria-disabled={off || undefined}
              aria-describedby={off ? `platform-note-${notes.indexOf(blocked[p]!)}` : undefined}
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
      {notes.map((note, i) => (
        <p key={note} id={`platform-note-${i}`} className="mt-2 text-small text-muted">
          {note}
        </p>
      ))}

      {value.some((p) => !blocked[p]) && (
        <div className="mt-4">
          <p className="mb-2 text-body-sm font-medium" id="format-label">
            Format
          </p>
          <ul aria-labelledby="format-label" className="flex flex-wrap gap-2">
            {REVIEW_PLATFORMS.filter((p) => value.includes(p) && !blocked[p]).map((p) => (
              <FormatSelect
                key={p}
                platform={p}
                value={formats[p] ?? null}
                media={media}
                onChange={(f) => onFormat(p, f)}
              />
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}

function FormatSelect({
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
      <select
        id={id}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value as FormatId)}
        className="min-h-11 min-w-0 cursor-pointer bg-transparent pr-2 text-small font-medium outline-none md:min-h-9"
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
      </select>
    </li>
  );
}
