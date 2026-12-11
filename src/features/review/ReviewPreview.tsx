// The right card of 22d: platform tabs (only the ticked platforms, with their logos), the View toggle, the phone,
// and the checks under it. Updates as the person types, reorders or uploads.
// Round 2 (11 Dec): the toggle follows the format (Feed / Profile grid / Opened; Feed / Full screen for a Story or
// Reel), "Edit for this platform" under the tabs (its own caption, "Edited", "Use main caption"), and checks for
// the format on the tab.
import { CircleAlert, CircleCheck, CircleDashed, PenLine } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "../../components/SegmentedControl";
import type { PreviewMedia } from "./identity";
import { PLATFORM_LOGO } from "./PlatformChips";
import { PlatformView } from "./PlatformViews";
import {
  captionFor,
  type Captions,
  type Formats,
  hasCaption,
  type LinkCard,
  pickView,
  type Poll,
  type PreviewView,
  previewViews,
  type ReviewCheck,
  reviewChecks,
} from "./review-formats";
import {
  CAPTION_LIMIT,
  charCount,
  REVIEW_PLATFORM_NAME,
  type ReviewPlatform,
} from "./review-rules";
import type { PreviewThreadPart } from "./views/types";

const VIEW_LABEL: Record<PreviewView, string> = {
  feed: "Feed",
  grid: "Profile grid",
  opened: "Opened",
  full: "Full screen",
};

export function ReviewPreview({
  platforms,
  formats,
  caption,
  captions,
  onCaption,
  media,
  others,
  goesLiveAt,
  poll,
  thread,
  link,
}: {
  platforms: ReviewPlatform[];
  formats: Formats;
  caption: string;
  captions: Captions;
  /** A platform's own caption; undefined = use the main caption. */
  onCaption: (platform: ReviewPlatform, caption: string | undefined) => void;
  media: PreviewMedia[];
  others: PreviewMedia[];
  goesLiveAt: string | null;
  poll: Poll | null;
  thread: PreviewThreadPart[];
  link: LinkCard | null;
}) {
  const [picked, setPicked] = useState<ReviewPlatform | null>(null);
  const [chosenView, setView] = useState<PreviewView>("feed");
  const platform = picked && platforms.includes(picked) ? picked : (platforms[0] ?? null);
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
            onChange={setPicked}
            className="max-w-full overflow-x-auto"
            options={platforms.map((p) => {
              const Logo = PLATFORM_LOGO[p];
              return {
                value: p,
                label: (
                  <span className="flex items-center gap-1.5">
                    <Logo size={14} />
                    {REVIEW_PLATFORM_NAME[p]}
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

      {platform && hasCaption(format) && (
        <PlatformCaption
          key={platform}
          platform={platform}
          main={caption}
          own={captions[platform]}
          onChange={(c) => onCaption(platform, c)}
        />
      )}

      <div className="rounded-card bg-soft px-4 py-6 md:px-8 md:py-8">
        {platform ? (
          <PlatformView
            platform={platform}
            view={view}
            format={format}
            caption={captionFor(platform, caption, captions)}
            media={media}
            others={others}
            goesLiveAt={goesLiveAt}
            poll={poll}
            thread={thread}
            link={link}
          />
        ) : (
          <p className="mx-auto max-w-60 py-24 text-center text-body-sm text-muted">
            {media.length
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

/** "Edit for this platform": the platform's own caption, with "Edited" and "Use main caption". */
function PlatformCaption({
  platform,
  main,
  own,
  onChange,
}: {
  platform: ReviewPlatform;
  main: string;
  own: string | undefined;
  onChange: (caption: string | undefined) => void;
}) {
  const name = REVIEW_PLATFORM_NAME[platform];
  if (own === undefined)
    return (
      <button
        type="button"
        onClick={() => onChange(main)}
        className="inline-flex min-h-11 items-center gap-1.5 self-start text-small font-medium text-muted-strong hover:text-ink md:min-h-8"
      >
        <PenLine size={14} aria-hidden="true" />
        Edit for this platform
      </button>
    );
  const count = charCount(own);
  const limit = CAPTION_LIMIT[platform];
  const id = `caption-${platform}`;
  return (
    <div className="rounded-control border border-line p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <label htmlFor={id} className="text-small font-medium">
            {name} caption
          </label>
          <span className="rounded-full bg-flash px-2 text-small text-ink">Edited</span>
        </span>
        <span className="flex items-center gap-3">
          <span
            className={`font-mono text-small ${count > limit ? "text-spark-text" : "text-muted"}`}
          >
            {count.toLocaleString("en-US")} / {limit.toLocaleString("en-US")}
          </span>
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="inline-flex min-h-11 items-center text-small font-medium text-muted-strong underline underline-offset-2 hover:text-ink md:min-h-8"
          >
            Use main caption
          </button>
        </span>
      </div>
      <textarea
        id={id}
        rows={3}
        value={own}
        onChange={(e) => onChange(e.target.value)}
        className={`block w-full resize-y rounded-control border bg-surface px-3 py-2.5 text-body-sm outline-none focus:border-ink ${count > limit ? "border-spark" : "border-line"}`}
      />
    </div>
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
