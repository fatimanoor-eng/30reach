// Round D (15 Dec 2026, phone kits): what the profile views share. The page's name, handle, logo, bio and website
// come from Client settings; what we don't have (counts, a cover, highlights, a category) stays grey, never a made-up
// number.
import type { Identity } from "../identity";
import { followerCount } from "../grid-rules";
import { Placeholder } from "../PhoneFrame";
import { bioFor } from "../profile-rules";
import type { ReviewPlatform } from "../review-rules";

/** The bio as this platform cuts it; grey lines when there's none yet. */
export function Bio({
  who,
  platform,
  className = "",
}: {
  who: Identity;
  platform: ReviewPlatform;
  className?: string;
}) {
  const bio = bioFor(who.bio, platform);
  if (!bio)
    return (
      <span aria-hidden="true" className={`flex flex-col gap-1.5 py-0.5 ${className}`}>
        <Placeholder className="h-2 w-11/12" />
        <Placeholder className="h-2 w-2/3" />
      </span>
    );
  return (
    <p data-testid="profile-bio" className={`break-words whitespace-pre-line ${className}`}>
      {bio}
    </p>
  );
}

/** A count we don't have: a grey bar over (or before) its label. */
export function Stat({
  label,
  value,
  inline = false,
  center = true,
}: {
  label: string;
  /** Round F: the real count (followers from the last pull); none → a grey bar. */
  value?: number | null;
  /** "▬ followers" on one line (Facebook, X, LinkedIn). */
  inline?: boolean;
  center?: boolean;
}) {
  const known = value != null;
  if (inline)
    return (
      <span className="inline-flex items-center gap-1">
        {known ? (
          <span data-testid="stat-value" className="font-semibold text-ink">
            {followerCount(value)}
          </span>
        ) : (
          <Placeholder className="h-2 w-6" />
        )}
        <span>{label}</span>
      </span>
    );
  return (
    <span className={`flex flex-col gap-1 ${center ? "items-center" : ""}`}>
      {known ? (
        <span data-testid="stat-value" className="text-phone leading-3 font-semibold">
          {followerCount(value)}
        </span>
      ) : (
        <Placeholder className="h-3 w-8" />
      )}
      <span className="text-phone-sm whitespace-nowrap text-muted">{label}</span>
    </span>
  );
}

/** A cover photo we don't have. */
export function Cover({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`bg-soft ${className}`} />;
}
