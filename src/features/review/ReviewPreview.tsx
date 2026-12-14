// The right card of 22d: platform tabs (only the ticked platforms, with their logos), the View toggle, the phone,
// and the checks under it. Updates as the person types, reorders or uploads.
// Round 2 (11 Dec): the toggle follows the format (Feed / Profile grid / Opened; Feed / Full screen for a Story or
// Reel) and checks for the format on the tab.
// Round B1 (14 Dec, 24c): the tab is the version being edited (the same as the Versions list), with the client's
// status as a dot; each tab shows that version's own media and caption. "Edit for this platform" moved to the
// version's panel.
import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { useState } from "react";
import type { VersionStatus } from "../../../supabase/functions/_shared/review-versions";
import { SegmentedControl } from "../../components/SegmentedControl";
import type { PreviewMedia } from "./identity";
import { PLATFORM_LOGO } from "./PlatformChips";
import { PlatformView } from "./PlatformViews";
import {
  captionFor,
  type Captions,
  type Formats,
  type LinkCard,
  type OwnMedia,
  pickView,
  type Poll,
  type PreviewView,
  previewViews,
  type ReviewCheck,
  reviewChecks,
} from "./review-formats";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";
import { VERSION_STATUS_DOT, VERSION_STATUS_LABEL } from "./version-rules";
import type { PreviewThreadPart } from "./views/types";

const VIEW_LABEL: Record<PreviewView, string> = {
  feed: "Feed",
  grid: "Profile grid",
  opened: "Opened",
  full: "Full screen",
};

export function ReviewPreview({
  platforms,
  platform: wanted,
  onPlatform,
  statuses = {},
  formats,
  caption,
  captions,
  media,
  own = {},
  others,
  goesLiveAt,
  poll,
  thread,
  link,
}: {
  platforms: ReviewPlatform[];
  /** The version on the tab (the one being edited). */
  platform: ReviewPlatform | null;
  onPlatform: (platform: ReviewPlatform) => void;
  /** The client's decision on each saved version (the dot on its tab). */
  statuses?: Partial<Record<ReviewPlatform, VersionStatus>>;
  formats: Formats;
  caption: string;
  captions: Captions;
  /** The main media; a version in `own` shows its own. */
  media: PreviewMedia[];
  own?: OwnMedia<PreviewMedia>;
  others: PreviewMedia[];
  goesLiveAt: string | null;
  poll: Poll | null;
  thread: PreviewThreadPart[];
  link: LinkCard | null;
}) {
  const [chosenView, setView] = useState<PreviewView>("feed");
  const platform = wanted && platforms.includes(wanted) ? wanted : (platforms[0] ?? null);
  const shown: PreviewMedia[] = platform ? [...(own[platform] ?? media)] : media;
  const format = platform ? (formats[platform] ?? null) : null;
  const view = pickView(chosenView, platform, format);
  const views = previewViews(platform, format);
  const checks = reviewChecks({
    platform,
    platforms,
    caption,
    captions,
    formats,
    media,
    own,
    poll,
    thread,
    link,
  });

  return (
    <section
      aria-label="Preview"
      className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {platforms.length > 0 && platform ? (
          <SegmentedControl
            label="Platform"
            value={platform}
            onChange={onPlatform}
            className="max-w-full overflow-x-auto"
            options={platforms.map((p) => {
              const Logo = PLATFORM_LOGO[p];
              const status = statuses[p];
              return {
                value: p,
                // 23d: the status is in the tab's name, not only its dot ("Facebook, approved").
                ariaLabel: status
                  ? `${REVIEW_PLATFORM_NAME[p]}, ${VERSION_STATUS_LABEL[status].toLowerCase()}`
                  : undefined,
                label: (
                  <span className="flex items-center gap-1.5">
                    <Logo size={14} />
                    {REVIEW_PLATFORM_NAME[p]}
                    {status && (
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full ${VERSION_STATUS_DOT[status]}`}
                      />
                    )}
                  </span>
                ),
              };
            })}
          />
        ) : (
          <span />
        )}
        <SegmentedControl
          label="View"
          value={view}
          onChange={setView}
          options={views.map(({ view: v, enabled }) => ({
            value: v,
            label: VIEW_LABEL[v],
            disabled: !enabled,
            tooltip: enabled ? undefined : "Profile grid is for Instagram and TikTok.",
          }))}
        />
      </div>

      <div className="rounded-card bg-soft px-4 py-6 md:px-8 md:py-8">
        {platform ? (
          <PlatformView
            platform={platform}
            view={view}
            format={format}
            caption={captionFor(platform, caption, captions)}
            media={shown}
            others={others}
            goesLiveAt={goesLiveAt}
            poll={poll}
            thread={thread}
            link={link}
          />
        ) : (
          <p className="mx-auto max-w-60 py-24 text-center text-body-sm text-muted">
            {shown.length
              ? "Pick where it’s posted to see it on the phone."
              : "Add a photo or video, or pick Facebook, X or LinkedIn for a text post."}
          </p>
        )}
      </div>

      <ul aria-label="Checks" className="flex flex-wrap justify-center gap-x-5 gap-y-2">
        {checks.map((c) => (
          <CheckItem key={c.id} check={c} />
        ))}
      </ul>
    </section>
  );
}

function CheckItem({ check }: { check: ReviewCheck }) {
  const Icon = check.ok === true ? CircleCheck : check.ok === false ? CircleAlert : CircleDashed;
  return (
    <li
      data-ok={String(check.ok)}
      className={`flex items-center gap-1.5 text-small ${check.ok === false ? "text-spark-text" : "text-muted"}`}
    >
      <Icon size={16} aria-hidden="true" className={check.ok === true ? "text-fresh" : undefined} />
      {check.label}
    </li>
  );
}
