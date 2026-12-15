// TikTok (22d / 22e; round 2, 11 Dec; Round D phone kit 8016:141, 15 Dec 2026). Current app: LIVE on the left,
// Following / For You, search on the right; right rail the account's picture (with a red +), like, comment,
// favourite, share (counts grey: we don't have them), the music disc; bottom bar Home, Friends, +, Inbox, Profile.
//   For You: full screen 9:16 under the status bar, the name and caption bottom left, "original sound".
//   Photo carousel (photo mode): the photos swipe full screen, with dots.
//   Profile: name, picture, @handle, Following / Followers / Likes (grey), Follow, bio, 3:4 tiles with play counts.
import {
  Bookmark,
  Grid3x3,
  Heart,
  Home,
  Inbox,
  MessageCircle,
  Music2,
  Plus,
  Search,
  Send,
  User,
  Users,
} from "lucide-react";
import { useIdentity } from "../identity";
import { BrandAvatar, PhoneFrame, Placeholder } from "../PhoneFrame";
import { NoPins, Shot } from "../PinLayer";
import { useSlide } from "../pin-layer";
import { useProfileGrid } from "../grid-context";
import { CaptionText, Carousel, Dots, NavBar, NavTab, NO_CAPTION, ProfileTiles } from "./parts";
import { Bio, Stat } from "./profile";
import type { ViewProps } from "./types";

export function TikTokNav({ dark }: { dark: boolean }) {
  return (
    <NavBar dark={dark}>
      <NavTab label="Home" active={dark}>
        <Home size={20} />
      </NavTab>
      <NavTab label="Friends">
        <Users size={20} />
      </NavTab>
      <NavTab>
        {/* The create button: TikTok's cyan and red edges around the + */}
        <span className="relative mt-0.5 inline-flex h-6.5 w-10">
          <span className="absolute inset-y-0 left-0 w-9.5 rounded-control bg-tiktok-cyan" />
          <span className="absolute inset-y-0 right-0 w-9.5 rounded-control bg-tiktok-red" />
          <span
            className={`absolute inset-y-0 left-0.75 flex w-8.5 items-center justify-center rounded-control ${
              dark ? "bg-white text-ink" : "bg-ink text-white"
            }`}
          >
            <Plus size={16} strokeWidth={3} />
          </span>
        </span>
      </NavTab>
      <NavTab label="Inbox">
        <Inbox size={20} />
      </NavTab>
      <NavTab label="Profile" active={!dark}>
        <User size={20} />
      </NavTab>
    </NavBar>
  );
}

/** For You, full screen (or a photo carousel in photo mode). */
export function TikTokPost({ caption, media, format, sound }: ViewProps) {
  const who = useIdentity("tiktok");
  const photos = format === "photo";
  const [at] = useSlide(media.length);
  const text = caption.trim();
  const count = (Icon: typeof Heart, fill = true) => (
    <span className="flex flex-col items-center gap-0.5">
      <Icon size={28} className={fill ? "fill-white" : ""} />
      <Placeholder dark className="h-1.5 w-5" />
    </span>
  );
  return (
    <PhoneFrame
      label={`TikTok ${photos ? "photo carousel" : "For You"}`}
      dark
      bleed
      bottom={<TikTokNav dark />}
    >
      <div className="absolute inset-0">
        {photos ? (
          <Carousel media={media} className="size-full" counter={false} />
        ) : (
          <Shot media={media.slice(0, 1)} className="size-full" sound="top" />
        )}
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-11.5 z-10 flex items-center justify-between px-3.5 pt-1 text-white drop-shadow"
      >
        <span className="rounded-xs border border-white/80 px-1 text-phone-sm leading-tight font-semibold">
          LIVE
        </span>
        <span className="flex gap-4 text-body-sm font-semibold">
          <span className="text-white/60">Following</span>
          <span className="flex flex-col items-center gap-1">
            For You
            <span className="h-0.5 w-6.5 rounded-full bg-white" />
          </span>
        </span>
        <Search size={20} />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-1.5 bottom-6 z-10 flex flex-col items-center gap-3 text-white drop-shadow"
      >
        <span className="relative mb-2">
          <BrandAvatar who={who} className="size-10.5" />
          <span className="absolute -bottom-2 left-1/2 inline-flex size-4.5 -translate-x-1/2 items-center justify-center rounded-full bg-tiktok-red">
            <Plus size={11} strokeWidth={3} />
          </span>
        </span>
        {count(Heart)}
        {count(MessageCircle)}
        {count(Bookmark)}
        {count(Send, false)}
        <span className="mt-4 inline-flex size-8.5 items-center justify-center rounded-full border-6 border-sidebar-2 bg-ink">
          <Music2 size={10} />
        </span>
      </div>
      <div className="absolute inset-x-0 bottom-0 z-10 max-h-3/5 overflow-y-auto bg-gradient-to-t from-ink/80 to-transparent px-3 pt-10 pr-14 pb-2.5 text-white">
        {photos && media.length > 1 && (
          <div className="mb-2 flex justify-center">
            <Dots count={media.length} at={at} light />
          </div>
        )}
        <p className="text-body-sm font-semibold">{who.name}</p>
        <p className="mt-0.5 text-phone break-words whitespace-pre-line">
          {!text ? (
            <span className="text-white/70">{NO_CAPTION}</span>
          ) : (
            <CaptionText text={text} max={80} lines={2} more=" … more" moreClass="font-semibold" />
          )}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-phone-sm">
          <Music2 size={11} aria-hidden="true" className="shrink-0" />
          <span data-testid="tiktok-sound" className="truncate">
            {sound?.trim() || `original sound · ${who.name}`}
          </span>
        </p>
      </div>
    </PhoneFrame>
  );
}

export function TikTokProfile({ media }: ViewProps) {
  const who = useIdentity("tiktok");
  const followers = useProfileGrid()?.followers;
  return (
    <PhoneFrame label="TikTok profile" bottom={<TikTokNav dark={false} />}>
      <NoPins>
        <p className="pt-1 pb-3 text-center text-body font-semibold">{who.name}</p>
        <div className="flex flex-col items-center gap-2 px-3">
          <BrandAvatar who={who} className="size-21" />
          <span className="text-small font-semibold">@{who.handle}</span>
          <div aria-hidden="true" className="flex w-full justify-around pt-1">
            <Stat label="Following" />
            <Stat label="Followers" value={followers} />
            <Stat label="Likes" />
          </div>
          <div aria-hidden="true" className="flex gap-1.5 pt-2">
            <span className="flex h-9.5 w-37.5 items-center justify-center rounded-xs bg-tiktok-red text-small font-semibold text-white">
              Follow
            </span>
            <span className="flex size-9.5 w-11 items-center justify-center rounded-xs bg-soft">
              <Send size={16} />
            </span>
          </div>
          <Bio who={who} platform="tiktok" className="w-full text-center text-phone" />
        </div>
        <div aria-hidden="true" className="mt-3 flex justify-center border-b border-line">
          <span className="flex flex-col items-center gap-2 pt-1">
            <Grid3x3 size={16} />
            <span className="h-0.5 w-15 bg-ink" />
          </span>
        </div>
        <ProfileTiles current={media[0]} views />
      </NoPins>
    </PhoneFrame>
  );
}
