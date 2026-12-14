// Instagram (22d / 22e; round 2, 11 Dec). Since August 2026: the new wordmark (src/assets/platforms, the official
// file; the app icon didn't change), "+" (create) at the top left next to it, and the bottom bar Home, Reels,
// DMs (centre), Search, Profile.
//   Post / Carousel  feed (4:5, "1/6", dots, "… more" opens the caption in place), opened ("Posts"), profile grid
//   Reel             feed (4:5 crop, Reel mark), full screen (9:16, right rail, audio row), profile grid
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
  MessageCircle,
  MoreHorizontal,
  Music2,
  Plus,
  Repeat2,
  Search,
  Send,
  SquareUser,
  User,
  X,
} from "lucide-react";
import { useState } from "react";
import { type Identity, useIdentity } from "../identity";
import { BrandAvatar, MediaView, PhoneFrame, Placeholder } from "../PhoneFrame";
import { etDay } from "../review-rules";
import {
  CaptionText,
  Carousel,
  Dots,
  FrameButtons,
  NavBar,
  NO_CAPTION,
  ProfileTiles,
  StoryBars,
} from "./parts";
import type { ViewProps } from "./types";

export const IgNav = ({ dark = false }: { dark?: boolean }) => (
  <NavBar dark={dark}>
    <Home size={20} />
    <Clapperboard size={20} />
    <Send size={20} />
    <Search size={20} />
    <User size={20} />
  </NavBar>
);

/** The feed's top bar: "+" and the wordmark on the left, notifications on the right. */
function IgTop() {
  return (
    <div className="flex items-center justify-between px-3 pt-1 pb-2">
      <span className="flex items-center gap-2.5">
        <Plus size={22} aria-hidden="true" />
        <img src={wordmark} alt="Instagram" className="h-6 w-auto" />
      </span>
      <Heart size={20} aria-hidden="true" />
    </div>
  );
}

function StoriesTray({ who, highlight = false }: { who: Identity; highlight?: boolean }) {
  return (
    <div aria-hidden="true" className="flex gap-2 overflow-hidden px-3 pb-2.5">
      <span className="flex w-15 shrink-0 flex-col items-center gap-1">
        <span className="size-12 rounded-full bg-soft" />
        <span className="w-full truncate text-center text-small text-muted">Your story</span>
      </span>
      <span
        className={`flex w-15 shrink-0 flex-col items-center gap-1 ${highlight ? "rounded-tile outline-2 outline-offset-2 outline-flash" : ""}`}
      >
        <span className="inline-flex size-12 items-center justify-center">
          <BrandAvatar who={who} size="sm" ring />
        </span>
        <span className="w-full truncate text-center text-small">{who.handle}</span>
      </span>
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex w-15 shrink-0 flex-col items-center gap-1.5">
          <span className="size-12 rounded-full bg-soft" />
          <Placeholder className="h-2 w-9" />
        </span>
      ))}
    </div>
  );
}

function IgHeader({ who, reel = false }: { who: Identity; reel?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 px-3 py-2">
      <BrandAvatar who={who} size="xs" ring />
      <span className="min-w-0 flex-1 truncate text-small font-medium">{who.handle}</span>
      {reel && <Clapperboard size={16} aria-label="Reel" />}
      <MoreHorizontal size={16} aria-hidden="true" />
    </div>
  );
}

function IgActions({ count, at }: { count: number; at: number }) {
  return (
    <div aria-hidden="true" className="grid grid-cols-[1fr_auto_1fr] items-center px-3 pt-2.5">
      <span className="flex gap-3.5">
        <Heart size={20} />
        <MessageCircle size={20} />
        <Repeat2 size={20} />
        <Send size={20} />
      </span>
      <Dots count={count} at={at} />
      <Bookmark size={20} className="justify-self-end" />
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
  const [slide, setSlide] = useState(0);
  const at = Math.min(slide, Math.max(0, media.length - 1));
  const text = caption.trim();
  const reel = format === "reel";
  return (
    <PhoneFrame
      label={`Instagram ${reel ? "reel in the feed" : opened ? "post, opened" : "feed"}`}
      bottom={<IgNav />}
    >
      {opened ? (
        <div className="relative flex items-center justify-center border-b border-line px-3 py-2.5">
          <ChevronLeft size={20} aria-hidden="true" className="absolute left-3" />
          <span className="text-body-sm font-medium">Posts</span>
        </div>
      ) : (
        <>
          <IgTop />
          <StoriesTray who={who} />
        </>
      )}
      <IgHeader who={who} reel={reel} />
      <Carousel
        media={reel ? media.slice(0, 1) : media}
        at={reel ? 0 : at}
        onSlide={setSlide}
        className="aspect-[4/5]"
      />
      <IgActions count={reel ? 1 : media.length} at={at} />
      <p className="px-3 pt-2 pb-3 text-small break-words whitespace-pre-line">
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : (
          <>
            <span className="font-medium">{who.handle}</span>{" "}
            <CaptionText text={text} max={125} lines={1} more="… more" opened={opened} />
          </>
        )}
      </p>
      {opened && (
        <p className="px-3 pb-4 text-small text-muted">
          {goesLiveAt ? etDay(goesLiveAt, true) : "Just now"}
        </p>
      )}
    </PhoneFrame>
  );
}

export function InstagramGrid({ media, others, format }: ViewProps) {
  const who = useIdentity("instagram");
  return (
    <PhoneFrame label="Instagram profile grid" bottom={<IgNav />}>
      <div className="flex items-center justify-between px-3 pt-1 pb-2">
        <span className="flex items-center gap-2.5">
          <Plus size={20} aria-hidden="true" />
          <span className="text-card">{who.handle}</span>
        </span>
        <MoreHorizontal size={20} aria-hidden="true" />
      </div>
      <div className="flex items-center gap-4 px-3">
        <BrandAvatar who={who} size="lg" ring />
        <dl className="flex flex-1 justify-around text-center">
          <div>
            <dt className="sr-only">Posts</dt>
            <dd className="text-body-sm font-medium">{others.length + 1}</dd>
            <dd aria-hidden="true" className="text-small text-muted">
              posts
            </dd>
          </div>
          {["followers", "following"].map((l) => (
            <div key={l} aria-hidden="true" className="flex flex-col items-center gap-1">
              <Placeholder className="mt-1 h-3 w-8" />
              <span className="text-small text-muted">{l}</span>
            </div>
          ))}
        </dl>
      </div>
      <div className="px-3 pt-2.5">
        <p className="text-small font-medium">{who.name}</p>
        {who.website && <p className="text-small text-blue">{who.website}</p>}
      </div>
      <div aria-hidden="true" className="flex gap-1.5 px-3 pt-3">
        <span className="flex-1 rounded-control bg-blue py-1.5 text-center text-small font-medium text-white">
          Follow
        </span>
        <span className="flex-1 rounded-control bg-soft py-1.5 text-center text-small font-medium">
          Message
        </span>
      </div>
      <div aria-hidden="true" className="flex gap-3 px-3 pt-3">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="size-12 rounded-full border border-line bg-soft" />
        ))}
      </div>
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
      <ProfileTiles current={media[0]} others={others} reel={format === "reel"} />
    </PhoneFrame>
  );
}

/** A Reel, full screen: 9:16, the right rail (like, comment, repost, share, more), caption and audio. */
export function InstagramReel({ caption, media }: ViewProps) {
  const who = useIdentity("instagram");
  const text = caption.trim();
  return (
    <PhoneFrame label="Instagram reel, full screen" dark bottom={<IgNav dark />}>
      <div className="absolute inset-0">
        <MediaView media={media[0]} className="size-full" />
      </div>
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3 pt-1 text-white drop-shadow">
        <span className="text-body-sm font-medium">Reels</span>
        <Camera size={20} aria-hidden="true" />
      </div>
      <div
        aria-hidden="true"
        className="absolute right-2 bottom-4 flex flex-col items-center gap-4 text-white drop-shadow"
      >
        <Heart size={22} />
        <MessageCircle size={22} />
        <Repeat2 size={22} />
        <Send size={22} />
        <MoreHorizontal size={22} />
        <span className="size-6 overflow-hidden rounded-xs border-2 border-white">
          <BrandAvatar who={who} size="xs" />
        </span>
      </div>
      <div className="absolute inset-x-0 bottom-0 max-h-3/5 overflow-y-auto bg-gradient-to-t from-ink/80 to-transparent px-3 pt-10 pr-12 pb-3 text-white">
        <p className="flex items-center gap-2 text-small font-medium">
          <BrandAvatar who={who} size="xs" />
          {who.handle}
          <span className="rounded-control border border-white/70 px-2 py-0.5">Follow</span>
        </p>
        <p className="mt-1.5 text-small break-words whitespace-pre-line">
          {!text ? (
            <span className="text-white/70">{NO_CAPTION}</span>
          ) : (
            <CaptionText text={text} max={60} lines={1} more="… more" moreClass="text-white/70" />
          )}
        </p>
        <p className="mt-1.5 flex items-center gap-1.5 text-small text-white/90">
          <Music2 size={12} aria-hidden="true" /> {who.handle} · Original audio
        </p>
      </div>
    </PhoneFrame>
  );
}

/** A Story, full screen: progress bars, the account and time, close; "Send message", like and share below. */
export function InstagramStory({ media }: ViewProps) {
  const who = useIdentity("instagram");
  const [frame, setFrame] = useState(0);
  const at = Math.min(frame, Math.max(0, media.length - 1));
  return (
    <PhoneFrame label="Instagram story, full screen" dark>
      <div className="absolute inset-0">
        <MediaView media={media[at]} className="size-full" />
      </div>
      <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-ink/50 to-transparent pb-6 text-white">
        <StoryBars count={media.length} at={at} />
        <div className="flex items-center gap-2 px-3 pt-2">
          <BrandAvatar who={who} size="xs" />
          <span className="text-small font-medium">{who.handle}</span>
          <span className="text-small text-white/70">now</span>
          <span aria-hidden="true" className="ml-auto flex items-center gap-3">
            <MoreHorizontal size={18} />
            <X size={20} />
          </span>
        </div>
      </div>
      <FrameButtons count={media.length} at={at} onFrame={setFrame} />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 flex items-center gap-3 px-3 pt-6 pb-4 text-white"
      >
        <span className="flex-1 rounded-full border border-white/70 px-3 py-2 text-small">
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
        <span className="size-6 rounded-full bg-soft" />
        <Placeholder className="h-2.5 w-24" />
      </div>
      <div aria-hidden="true" className="aspect-[4/5] bg-soft" />
    </PhoneFrame>
  );
}
