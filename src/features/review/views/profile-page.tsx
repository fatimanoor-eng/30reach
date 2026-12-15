// Round B2 (14 Dec 2026, Figma 23e "How your page looks on LinkedIn"): a profile setup item on the platform's page,
// on a computer or a phone. Overnight 1.1 (15 Dec): every part under review (banner, profile picture, bio) is shown
// at once, each outlined in yellow like "This post" on the profile grid; a part that isn't changing shows what we
// know (the logo, the bio from Client settings) or grey bars (the current banner, follower counts).
import { Grid3x3, Heart, Bookmark, Clapperboard, SquareUser } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "../../../components/Avatar";
import { initialsFor } from "../../../lib/auth/domain";
import { type Identity, type PreviewMedia, useIdentity } from "../identity";
import { MediaView, PhoneFrame, Placeholder } from "../PhoneFrame";
import { bioFor } from "../profile-rules";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "../review-rules";
import { IgNav } from "./instagram";
import { TikTokNav } from "./tiktok";

export type PageView = "desktop" | "phone";

type Props = {
  platform: ReviewPlatform;
  /** The new banner (null: it stays as it is). */
  banner: PreviewMedia | null;
  /** The new profile picture (null: it stays as it is). */
  avatar: PreviewMedia | null;
  /** The new bio ("": it stays as it is). */
  bio: string;
  view: PageView;
};

/** The outline on the part being reviewed (the same yellow as "This post" on the grid). */
const NEW = "outline-2 outline-offset-2 outline-flash";

export function ProfilePage(props: Props) {
  const who = useIdentity(props.platform);
  const label = `${REVIEW_PLATFORM_NAME[props.platform]} page, ${props.view === "desktop" ? "on a computer" : "on a phone"}`;
  const body = <PageBody {...props} who={who} />;
  if (props.view === "phone")
    return (
      <PhoneFrame
        label={label}
        bottom={
          props.platform === "instagram" ? (
            <IgNav />
          ) : props.platform === "tiktok" ? (
            <TikTokNav dark={false} />
          ) : undefined
        }
      >
        {body}
      </PhoneFrame>
    );
  return (
    <figure
      aria-label={label}
      className="w-full overflow-hidden rounded-card border border-line bg-surface text-ink shadow-sm"
    >
      {body}
    </figure>
  );
}

function PageBody(p: Props & { who: Identity }) {
  switch (p.platform) {
    case "linkedin":
      return <LinkedInPage {...p} />;
    case "facebook":
      return <FacebookPage {...p} />;
    case "x":
      return <XPage {...p} />;
    case "instagram":
      return <InstagramPage {...p} />;
    case "tiktok":
      return <TikTokPage {...p} />;
  }
}

/** The banner: the new one when it's under review, else a grey band (we don't have the current one). */
function Banner({ p, ratio }: { p: Props; ratio: string }) {
  const isNew = !!p.banner;
  return (
    <div
      data-testid={isNew ? "new-part" : undefined}
      className={`relative w-full overflow-hidden bg-soft ${ratio}`}
    >
      {p.banner && <MediaView media={p.banner} className="absolute inset-0 size-full" />}
      {/* The banner fills its card edge to edge, which clips an outline outside it: drawn inside, over the image. */}
      {isNew && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border-2 border-flash"
        />
      )}
    </div>
  );
}

/** The profile picture: the new one, else the client's logo (or initials). */
function Picture({
  p,
  who,
  size,
  square = false,
  className = "",
}: {
  p: Props;
  who: Identity;
  size: string;
  square?: boolean;
  className?: string;
}) {
  const isNew = !!p.avatar;
  const shape = square ? "rounded-control" : "rounded-full";
  const src = isNew ? p.avatar?.url : who.logo;
  return (
    <span
      data-testid={isNew ? "new-part" : undefined}
      className={`relative inline-flex shrink-0 overflow-hidden border-4 border-surface bg-surface ${shape} ${size} ${isNew ? NEW : ""} ${className}`}
    >
      {src ? (
        <img
          src={src}
          alt=""
          className={`size-full ${isNew ? "object-cover" : "object-contain"}`}
        />
      ) : isNew ? (
        <span className="size-full bg-soft" />
      ) : (
        <span className="flex size-full items-center justify-center">
          <Avatar initials={initialsFor(who.name, "")} tone="user" size="lg" />
        </span>
      )}
    </span>
  );
}

/** The bio: the new one when it's under review, else the one from Client settings, else grey bars. */
function Bio({ p, who, className = "" }: { p: Props; who: Identity; className?: string }) {
  const bio = p.bio.trim();
  if (!bio) {
    const current = bioFor(who.bio, p.platform);
    if (current) return <p className={`break-words whitespace-pre-line ${className}`}>{current}</p>;
    return (
      <span aria-hidden="true" className={`flex flex-col gap-1.5 ${className}`}>
        <Placeholder className="h-2.5 w-4/5" />
        <Placeholder className="h-2.5 w-1/2" />
      </span>
    );
  }
  return (
    <p
      data-testid="new-part"
      className={`rounded-xs break-words whitespace-pre-line ${NEW} ${className}`}
    >
      {bio}
    </p>
  );
}

const Pill = ({ children, tone }: { children: ReactNode; tone: string }) => (
  <span
    aria-hidden="true"
    className={`inline-flex items-center rounded-full px-4 py-1.5 text-small font-medium ${tone}`}
  >
    {children}
  </span>
);

function Tabs({ items, wide }: { items: string[]; wide: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`flex gap-6 border-t border-line text-small text-muted ${wide ? "px-6" : "px-3"}`}
    >
      {items.map((t, i) => (
        <span
          key={t}
          className={`py-3 ${i === 0 ? "border-b-2 border-ink font-medium text-ink" : ""}`}
        >
          {t}
        </span>
      ))}
    </div>
  );
}

function LinkedInPage(p: Props & { who: Identity }) {
  const wide = p.view === "desktop";
  return (
    <div className="pb-1">
      <Banner p={p} ratio="aspect-[1128/191]" />
      <div className={wide ? "px-6" : "px-3"}>
        <Picture
          p={p}
          who={p.who}
          square
          size={wide ? "size-24" : "size-16"}
          className={wide ? "-mt-12" : "-mt-8"}
        />
        <p className={`mt-2 font-medium ${wide ? "text-heading" : "text-card"}`}>{p.who.name}</p>
        <Bio p={p} who={p.who} className={`mt-1 ${wide ? "text-body" : "text-small"}`} />
        {p.who.website && <p className="mt-1.5 text-small text-muted">{p.who.website}</p>}
        <div className="flex gap-2 py-4">
          <Pill tone="bg-blue text-white">+ Follow</Pill>
          <Pill tone="border border-blue text-blue">Visit website</Pill>
        </div>
      </div>
      <Tabs items={["Home", "About", "Posts", "Jobs", "People"]} wide={wide} />
    </div>
  );
}

function FacebookPage(p: Props & { who: Identity }) {
  const wide = p.view === "desktop";
  return (
    <div className="pb-1">
      {/* Facebook shows the cover at 851 × 315 on a computer and crops it to about 16:9 on phones. */}
      <Banner p={p} ratio={wide ? "aspect-[851/315]" : "aspect-video"} />
      <div className={wide ? "px-6" : "px-3"}>
        <Picture
          p={p}
          who={p.who}
          size={wide ? "size-28" : "size-20"}
          className={wide ? "-mt-14" : "-mt-10"}
        />
        <p className={`mt-2 font-medium ${wide ? "text-heading" : "text-card"}`}>{p.who.name}</p>
        <Bio p={p} who={p.who} className={`mt-1.5 ${wide ? "text-body-sm" : "text-small"}`} />
        <div className="flex gap-2 py-4">
          <Pill tone="bg-blue text-white">Follow</Pill>
          <Pill tone="bg-soft text-ink">Message</Pill>
        </div>
      </div>
      <Tabs items={["Posts", "About", "Photos"]} wide={wide} />
    </div>
  );
}

function XPage(p: Props & { who: Identity }) {
  const wide = p.view === "desktop";
  return (
    <div className="pb-1">
      <Banner p={p} ratio="aspect-[3/1]" />
      <div className={wide ? "px-6" : "px-3"}>
        <div className="flex items-end justify-between">
          <Picture
            p={p}
            who={p.who}
            size={wide ? "size-28" : "size-18"}
            className={wide ? "-mt-14" : "-mt-9"}
          />
          <Pill tone="bg-ink text-white">Follow</Pill>
        </div>
        <p className={`mt-2 font-medium ${wide ? "text-heading" : "text-card"}`}>{p.who.name}</p>
        <p className="text-small text-muted">@{p.who.handle}</p>
        <Bio p={p} who={p.who} className={`mt-2 ${wide ? "text-body-sm" : "text-small"}`} />
        {p.who.website && <p className="mt-1.5 pb-3 text-small text-blue">{p.who.website}</p>}
      </div>
      <Tabs items={["Posts", "Replies", "Media"]} wide={wide} />
    </div>
  );
}

function Counts({ labels }: { labels: string[] }) {
  return (
    <div aria-hidden="true" className="flex gap-5">
      {labels.map((l) => (
        <span key={l} className="flex items-center gap-1.5 text-small text-muted">
          <Placeholder className="h-2.5 w-6" />
          {l}
        </span>
      ))}
    </div>
  );
}

function Tiles({ cols = 3 }: { cols?: number }) {
  return (
    <div aria-hidden="true" className={`grid gap-px ${cols === 3 ? "grid-cols-3" : "grid-cols-5"}`}>
      {Array.from({ length: cols * 2 }, (_, i) => (
        <span key={i} className="aspect-[3/4] bg-soft" />
      ))}
    </div>
  );
}

function InstagramPage(p: Props & { who: Identity }) {
  const wide = p.view === "desktop";
  const tabs = (
    <div aria-hidden="true" className="mt-3 grid grid-cols-3 border-b border-line text-muted">
      <span className="flex justify-center border-b border-ink py-2 text-ink">
        <Grid3x3 size={18} />
      </span>
      <span className="flex justify-center py-2">
        <Clapperboard size={18} />
      </span>
      <span className="flex justify-center py-2">
        <SquareUser size={18} />
      </span>
    </div>
  );
  if (wide)
    return (
      <div className="px-8 pt-8">
        <div className="flex gap-10">
          <Picture p={p} who={p.who} size="size-36" className="border-line" />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-card">{p.who.handle}</span>
              <Pill tone="bg-blue text-white">Follow</Pill>
              <Pill tone="bg-soft text-ink">Message</Pill>
            </div>
            <Counts labels={["posts", "followers", "following"]} />
            <p className="text-body-sm font-medium">{p.who.name}</p>
            <Bio p={p} who={p.who} className="text-body-sm" />
            {p.who.website && <p className="text-small text-blue">{p.who.website}</p>}
          </div>
        </div>
        {tabs}
        <Tiles />
      </div>
    );
  return (
    <div>
      <p className="px-3 pt-1 pb-2 text-card">{p.who.handle}</p>
      <div className="flex items-center gap-4 px-3">
        <Picture p={p} who={p.who} size="size-20" className="border-line" />
        <Counts labels={["posts", "followers"]} />
      </div>
      <div className="flex flex-col gap-1 px-3 pt-2.5">
        <p className="text-small font-medium">{p.who.name}</p>
        <Bio p={p} who={p.who} className="text-small" />
        {p.who.website && <p className="text-small text-blue">{p.who.website}</p>}
      </div>
      <div className="flex gap-1.5 px-3 pt-3">
        <span
          aria-hidden="true"
          className="flex-1 rounded-control bg-blue py-1.5 text-center text-small font-medium text-white"
        >
          Follow
        </span>
        <span
          aria-hidden="true"
          className="flex-1 rounded-control bg-soft py-1.5 text-center text-small font-medium"
        >
          Message
        </span>
      </div>
      {tabs}
      <Tiles />
    </div>
  );
}

function TikTokPage(p: Props & { who: Identity }) {
  const wide = p.view === "desktop";
  const tabs = (
    <div aria-hidden="true" className="mt-3 grid grid-cols-3 border-b border-line text-muted">
      <span className="flex justify-center border-b-2 border-ink py-2 text-ink">
        <Grid3x3 size={18} />
      </span>
      <span className="flex justify-center py-2">
        <Bookmark size={18} />
      </span>
      <span className="flex justify-center py-2">
        <Heart size={18} />
      </span>
    </div>
  );
  if (wide)
    return (
      <div className="px-8 pt-8">
        <div className="flex gap-6">
          <Picture p={p} who={p.who} size="size-28" className="border-line" />
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <p className="text-heading">{p.who.handle}</p>
            <p className="text-body-sm">{p.who.name}</p>
            <div className="flex gap-2">
              <Pill tone="bg-spark text-white">Follow</Pill>
              <Pill tone="bg-soft text-ink">Message</Pill>
            </div>
            <Counts labels={["Following", "Followers", "Likes"]} />
            <Bio p={p} who={p.who} className="text-body-sm" />
          </div>
        </div>
        {tabs}
        <Tiles cols={5} />
      </div>
    );
  return (
    <div>
      <p className="px-3 pt-1 pb-3 text-center text-body-sm font-medium">{p.who.name}</p>
      <div className="flex flex-col items-center gap-2 px-3">
        <Picture p={p} who={p.who} size="size-20" className="border-line" />
        <span className="text-body-sm font-medium">@{p.who.handle}</span>
        <Counts labels={["Following", "Followers", "Likes"]} />
        <span
          aria-hidden="true"
          className="mt-1 rounded-control bg-spark px-8 py-1.5 text-small font-medium text-white"
        >
          Follow
        </span>
        <Bio p={p} who={p.who} className="w-full text-center text-small" />
      </div>
      {tabs}
      <Tiles />
    </div>
  );
}
