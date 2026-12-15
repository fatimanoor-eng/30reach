// Instagram (22d / 22e; round 2, 11 Dec; Round D phone kit 8009:221, 15 Dec 2026). Since August 2026: the new
// wordmark (src/assets/platforms, the official file), "+" (create) at the top left next to it, and the bottom bar
// Home, Reels, DMs (centre), Search, Profile (the account's picture).
//   Post / Carousel  feed (4:5, "1/6", dots, "… more" opens the caption in place), profile, opened ("Posts")
//   Reel             feed (4:5 crop, Reel mark), profile, full screen (9:16, right rail, audio row)
//   Story            feed (the stories tray, this account first), full screen (progress bars, "Send message")
import wordmark from "../../../assets/platforms/instagram-wordmark.svg";
import {
  Bookmark,
  Camera,
  ChevronLeft,
  Clapperboard,
  Grid3x3,
  Heart,
  Home,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Plus,
  Repeat2,
  Search,
  Send,
  SquarePlay,
  SquareUser,
  X,
} from "lucide-react";
import { type Identity, useIdentity } from "../identity";
import { BrandAvatar, PhoneFrame, Placeholder } from "../PhoneFrame";
import { NoPins, Shot } from "../PinLayer";
import { useSlide } from "../pin-layer";
import { etDay } from "../review-rules";
import { useProfileGrid } from "../grid-context";
import {
  CaptionText,
  Carousel,
  Dots,
  FrameButtons,
  NavBar,
  NavTab,
  NO_CAPTION,
  ProfileTiles,
  StoryBars,
} from "./parts";
import { Bio, Stat } from "./profile";
import type { ViewProps } from "./types";

export function IgNav({ dark = false }: { dark?: boolean }) {
  const who = useIdentity("instagram");
  return (
    <NavBar dark={dark}>
      <NavTab>
        <Home size={22} />
      </NavTab>
      <NavTab>
        <SquarePlay size={22} />
      </NavTab>
      <NavTab>
        <Send size={22} />
      </NavTab>
      <NavTab>
        <Search size={22} />
      </NavTab>
      <NavTab>
        <BrandAvatar who={who} className="size-4.5" ring />
      </NavTab>
    </NavBar>
  );
}

/** The feed's top bar: "+" and the wordmark on the left, notifications on the right. */
function IgTop() {
  return (
    <div className="flex h-10 items-center justify-between px-3">
      <span className="flex items-center gap-2.5">
        <Plus size={22} aria-hidden="true" />
        <img src={wordmark} alt="Instagram" className="h-6 w-auto" />
      </span>
      <Heart size={22} aria-hidden="true" />
    </div>
  );
}

function StoriesTray({ who, highlight = false }: { who: Identity; highlight?: boolean }) {
  return (
    <div aria-hidden="true" className="flex gap-2 overflow-hidden px-3 pb-2.5">
      <span className="flex w-15 shrink-0 flex-col items-center gap-1">
        <span className="size-13.5 rounded-full bg-soft" />
        <span className="w-full truncate text-center text-phone-sm text-muted">Your story</span>
      </span>
      <span
        className={`flex w-15 shrink-0 flex-col items-center gap-1 ${highlight ? "rounded-tile outline-3 outline-offset-2 outline-flash" : ""}`}
      >
        <BrandAvatar who={who} className="size-12.5" ring />
        <span className="w-full truncate text-center text-phone-sm">{who.handle}</span>
      </span>
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex w-15 shrink-0 flex-col items-center gap-1.5">
          <span className="size-13.5 rounded-full bg-soft" />
          <Placeholder className="h-2 w-9" />
        </span>
      ))}
    </div>
  );
}

function IgHeader({ who, reel = false }: { who: Identity; reel?: boolean }) {
  return (
    <div className="flex h-12 items-center gap-2 px-3">
      <BrandAvatar who={who} className="size-6.5" ring />
      <span className="min-w-0 flex-1 truncate text-small font-semibold">{who.handle}</span>
      {reel && <Clapperboard size={16} aria-label="Reel" />}
      <MoreHorizontal size={18} aria-hidden="true" />
    </div>
  );
}

function IgActions({ count }: { count: number }) {
  const [at] = useSlide(count);
  return (
    <div aria-hidden="true" className="grid grid-cols-[1fr_auto_1fr] items-center px-3 pt-2.5">
      <span className="flex gap-3.5">
        <Heart size={22} />
        <MessageCircle size={22} />
        <Send size={22} />
      </span>
      <Dots count={count} at={at} />
      <Bookmark size={22} className="justify-self-end" />
    </div>
  );
}

export function InstagramPost({
  caption,
  media,
  goesLiveAt,
  format,
  opened,
}: ViewProps & { opened: boolean }) {
  const who = useIdentity("instagram");
  const text = caption.trim();
  const reel = format === "reel";
  const shown = reel ? media.slice(0, 1) : media;
  return (
    <PhoneFrame
      label={`Instagram ${reel ? "reel in the feed" : opened ? "post, opened" : "feed"}`}
      bottom={<IgNav />}
    >
      {opened ? (
        <div className="relative flex h-11 flex-col items-center justify-center border-b border-line">
          <ChevronLeft size={22} aria-hidden="true" className="absolute left-2.5" />
          <span className="text-phone-sm leading-none text-muted uppercase">{who.handle}</span>
          <span className="text-body-sm leading-tight font-semibold">Posts</span>
        </div>
      ) : (
        <IgTop />
      )}
      <IgHeader who={who} reel={reel} />
      <Carousel media={shown} className="aspect-[4/5]" />
      <IgActions count={shown.length} />
      <p aria-hidden="true" className="flex items-center gap-1 px-3 pt-2 text-phone">
        Liked by <Placeholder className="h-2 w-14" /> and <Placeholder className="h-2 w-10" />
      </p>
      <p className="px-3 pt-1 pb-3 text-phone break-words whitespace-pre-line">
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : (
          <>
            <span className="font-semibold">{who.handle}</span>{" "}
            <CaptionText text={text} max={90} lines={2} more="… more" opened={opened} />
          </>
        )}
      </p>
      {opened && (
        <p className="px-3 pb-4 text-phone-sm text-muted">
          {goesLiveAt ? etDay(goesLiveAt, true) : "Just now"}
        </p>
      )}
    </PhoneFrame>
  );
}

export function InstagramProfile({ media, format }: ViewProps) {
  const who = useIdentity("instagram");
  const followers = useProfileGrid()?.followers;
  return (
    <PhoneFrame label="Instagram profile" bottom={<IgNav />}>
      <NoPins>
        <div className="flex h-10 items-center justify-between px-3">
          <span className="min-w-0 truncate text-card font-semibold">{who.handle}</span>
          <span aria-hidden="true" className="flex items-center gap-4">
            <Plus size={22} />
            <Menu size={22} />
          </span>
        </div>
        {/* Round E: the stage's phones can be ~230 px wide; the avatar shrinks with the row so the counts fit. */}
        <div className="flex items-center gap-2.5 px-3 pt-1">
          <BrandAvatar
            who={who}
            className="aspect-square w-full"
            ring
            ringClassName="w-[23%] max-w-19"
          />
          <div aria-hidden="true" className="flex min-w-0 flex-1 justify-between gap-0.5">
            <Stat label="posts" />
            <Stat label="followers" value={followers} />
            <Stat label="following" />
          </div>
        </div>
        <div className="flex flex-col gap-0.5 px-3 pt-2.5 text-phone">
          <p className="font-semibold">{who.name}</p>
          <Placeholder className="my-0.5 h-2 w-28" />
          <Bio who={who} platform="instagram" />
          {who.website && <p className="truncate font-medium text-blue">{who.website}</p>}
        </div>
        <div aria-hidden="true" className="flex gap-1.5 px-3 pt-3 text-phone font-semibold">
          <span className="flex h-7.5 flex-1 items-center justify-center rounded-control bg-ig-blue text-white">
            Follow
          </span>
          <span className="flex h-7.5 flex-1 items-center justify-center rounded-control bg-soft">
            Message
          </span>
          <span className="flex size-7.5 items-center justify-center rounded-control bg-soft">
            <Plus size={14} />
          </span>
        </div>
        <div aria-hidden="true" className="flex justify-between px-3 pt-3.5">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="flex w-15 flex-col items-center gap-1.5">
              <span className="size-13.5 rounded-full border border-line bg-soft" />
              <Placeholder className="h-2 w-10" />
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="mt-3 grid grid-cols-3 text-muted">
          <span className="flex justify-center border-b border-ink py-2 text-ink">
            <Grid3x3 size={20} />
          </span>
          <span className="flex justify-center border-b border-line py-2">
            <SquarePlay size={20} />
          </span>
          <span className="flex justify-center border-b border-line py-2">
            <SquareUser size={20} />
          </span>
        </div>
        <ProfileTiles current={media[0]} reel={format === "reel"} />
      </NoPins>
    </PhoneFrame>
  );
}

/** A Reel, full screen: 9:16, the right rail (like, comment, repost, share, more), caption and audio. */
export function InstagramReel({ caption, media }: ViewProps) {
  const who = useIdentity("instagram");
  const text = caption.trim();
  return (
    <PhoneFrame label="Instagram reel, full screen" dark bleed bottom={<IgNav dark />}>
      <Shot media={media.slice(0, 1)} className="absolute inset-0" sound="top" />
      <div className="pointer-events-none absolute inset-x-0 top-11.5 z-10 flex items-center justify-between px-3 text-white drop-shadow">
        <span className="text-body-sm font-semibold">Reels</span>
        <Camera size={22} aria-hidden="true" />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-2 bottom-4 z-10 flex flex-col items-center gap-4 text-white drop-shadow"
      >
        <Heart size={24} />
        <MessageCircle size={24} />
        <Repeat2 size={24} />
        <Send size={24} />
        <MoreHorizontal size={24} />
        <BrandAvatar who={who} className="size-6" square />
      </div>
      <div className="absolute inset-x-0 bottom-0 z-10 max-h-3/5 overflow-y-auto bg-gradient-to-t from-ink/80 to-transparent px-3 pt-10 pr-12 pb-3 text-white">
        <p className="flex items-center gap-2 text-phone font-semibold">
          <BrandAvatar who={who} size="xs" />
          {who.handle}
          <span className="rounded-control border border-white/70 px-2 py-0.5">Follow</span>
        </p>
        <p className="mt-1.5 text-phone break-words whitespace-pre-line">
          {!text ? (
            <span className="text-white/70">{NO_CAPTION}</span>
          ) : (
            <CaptionText text={text} max={60} lines={1} more="… more" moreClass="text-white/70" />
          )}
        </p>
        <p className="mt-1.5 flex items-center gap-1.5 text-phone text-white/90">
          <Music2 size={12} aria-hidden="true" /> {who.handle} · Original audio
        </p>
      </div>
    </PhoneFrame>
  );
}

/** A Story, full screen: progress bars, the account and time, close; "Send message", like and share below. */
export function InstagramStory({ media }: ViewProps) {
  const who = useIdentity("instagram");
  const [at, setFrame] = useSlide(media.length);
  return (
    <PhoneFrame label="Instagram story, full screen" dark bleed>
      <Shot media={media} index={at} className="absolute inset-0" sound="top" />
      <div className="pointer-events-none absolute inset-x-0 top-11.5 z-10 bg-gradient-to-b from-ink/50 to-transparent pb-6 text-white">
        <StoryBars count={media.length} at={at} />
        <div className="flex items-center gap-2 px-3 pt-2">
          <BrandAvatar who={who} size="xs" />
          <span className="text-phone font-semibold">{who.handle}</span>
          <span className="text-phone text-white/70">now</span>
          <span aria-hidden="true" className="ml-auto flex items-center gap-3">
            <MoreHorizontal size={18} />
            <X size={20} />
          </span>
        </div>
      </div>
      <FrameButtons count={media.length} at={at} onFrame={setFrame} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center gap-3 px-3 pt-6 pb-6 text-white"
      >
        <span className="flex-1 rounded-full border border-white/70 px-3 py-2 text-phone">
          Send message
        </span>
        <Heart size={22} />
        <Send size={22} />
      </div>
    </PhoneFrame>
  );
}

/** A Story in the feed: the stories tray with this account's ring first (marked), the feed under it. */
export function InstagramStoryFeed() {
  const who = useIdentity("instagram");
  return (
    <PhoneFrame label="Instagram stories tray" bottom={<IgNav />}>
      <IgTop />
      <StoriesTray who={who} highlight />
      <div aria-hidden="true" className="flex items-center gap-2.5 px-3 py-2">
        <span className="size-6.5 rounded-full bg-soft" />
        <Placeholder className="h-2.5 w-24" />
      </div>
      <div aria-hidden="true" className="aspect-[4/5] bg-soft" />
    </PhoneFrame>
  );
}
