// The right card of 22d: platform tabs (only the ticked platforms, with their logos), Feed / Profile grid /
// Opened (the grid only for Instagram and TikTok), the phone, and the three checks under it. Updates as the
// person types, reorders or uploads.
import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "../../components/SegmentedControl";
import { PLATFORM_LOGO } from "./PlatformChips";
import type { PreviewMedia } from "./identity";
import { PlatformView, type PreviewView } from "./PlatformViews";
import {
  REVIEW_PLATFORM_NAME,
  type ReviewCheck,
  type ReviewPlatform,
  reviewChecks,
} from "./review-rules";

const GRID_PLATFORMS: ReviewPlatform[] = ["instagram", "tiktok"];

export function ReviewPreview({
  platforms,
  caption,
  media,
  others,
  goesLiveAt,
}: {
  platforms: ReviewPlatform[];
  caption: string;
  media: PreviewMedia[];
  others: PreviewMedia[];
  goesLiveAt: string | null;
}) {
  const [picked, setPicked] = useState<ReviewPlatform | null>(null);
  const [chosenView, setView] = useState<PreviewView>("feed");
  const platform = picked && platforms.includes(picked) ? picked : platforms[0];
  const gridOk = !!platform && GRID_PLATFORMS.includes(platform);
  const view = chosenView === "grid" && !gridOk ? "feed" : chosenView;
  const checks = reviewChecks({ caption, platforms, media });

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
          options={[
            { value: "feed", label: "Feed" },
            {
              value: "grid",
              label: "Profile grid",
              disabled: !gridOk,
              tooltip: gridOk ? undefined : "Profile grid is for Instagram and TikTok.",
            },
            { value: "opened", label: "Opened" },
          ]}
        />
      </div>

      <div className="rounded-card bg-soft px-4 py-6 md:px-8 md:py-8">
        {platform ? (
          <PlatformView
            platform={platform}
            view={view}
            caption={caption}
            media={media}
            others={others}
            goesLiveAt={goesLiveAt}
          />
        ) : (
          <p className="mx-auto max-w-60 py-24 text-center text-body-sm text-muted">
            Pick where it’s posted to see it on the phone.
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
