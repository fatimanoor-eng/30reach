// Round B2 (14 Dec 2026): the team's preview of a profile setup item, the same page the client sees (Figma 23e
// "How your page looks on LinkedIn", Desktop / Phone), in the card where a post shows its preview.
import { useState } from "react";
import { SegmentedControl } from "../../components/SegmentedControl";
import type { PreviewMedia } from "./identity";
import { PLATFORM_LOGO } from "./PlatformChips";
import type { ProfilePart } from "./profile-rules";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";
import { type PageView, ProfilePage } from "./views/profile-page";

export function ProfilePreview({
  platform,
  part,
  image,
  bio,
}: {
  platform: ReviewPlatform;
  part: ProfilePart;
  image: PreviewMedia | null;
  bio: string;
}) {
  const [view, setView] = useState<PageView>("desktop");
  const Logo = PLATFORM_LOGO[platform];
  return (
    <section
      aria-label="Preview"
      className="flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-body-sm text-muted">
          <span aria-hidden="true" className="text-ink">
            <Logo size={18} />
          </span>
          How the page looks on {REVIEW_PLATFORM_NAME[platform]}
        </p>
        <SegmentedControl
          label="Page view"
          value={view}
          onChange={setView}
          options={[
            { value: "desktop", label: "Desktop" },
            { value: "phone", label: "Phone" },
          ]}
        />
      </div>
      <div className={view === "phone" ? "mx-auto w-full max-w-75" : "w-full"}>
        <ProfilePage platform={platform} part={part} image={image} bio={bio} view={view} />
      </div>
    </section>
  );
}
