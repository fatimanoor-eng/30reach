// TikTok (22d / 22e; round 2, 11 Dec). Current app: LIVE on the left, Following / For You, search on the right;
// right rail avatar (with +), like, comment, favourite, share, the music disc; bottom bar Home, Friends, +, Inbox,
// Profile.
//   Video        full screen 9:16, caption bottom left; profile grid of 3:4 tiles
//   Photo carousel (photo mode)  the photos swipe full screen, with dots
import {
  Bookmark,
  Grid3x3,
  Heart,
  Home,
  MessageCircle,
  MessageSquare,
  Music2,
  Plus,
  Search,
  Share,
  User,
  Users,
} from "lucide-react";
import { useState } from "react";
import { useIdentity } from "../identity";
import { BrandAvatar, MediaView, PhoneFrame, Placeholder } from "../PhoneFrame";
import { CaptionText, Carousel, Dots, NavBar, NO_CAPTION, ProfileTiles } from "./parts";
import type { ViewProps } from "./types";

export const TikTokNav = ({ dark }: { dark: boolean }) => (
  <NavBar dark={dark}>
    <Home size={20} />
    <Users size={20} />
    <span className="rounded-control bg-current px-2.5 py-0.5">
      <Plus size={14} className={dark ? "text-ink" : "text-white"} />
    </span>
    <MessageSquare size={20} />
    <User size={20} />
  </NavBar>
);

export function TikTokPost({ caption, media, format, opened }: ViewProps & { opened: boolean }) {
  const who = useIdentity("tiktok");
  const [slide, setSlide] = useState(0);
  const photos = format === "photo";
  const at = Math.min(slide, Math.max(0, media.length - 1));
  const text = caption.trim();
  return (
    <PhoneFrame
      label={`TikTok ${photos ? "photo carousel" : opened ? "post, opened" : "feed"}`}
      dark
      bottom={<TikTokNav dark />}
    >
      <div className="absolute inset-0">
        {photos ? (
          <Carousel
            media={media}
            at={at}
            onSlide={setSlide}
            className="size-full"
            counter={false}
          />
        ) : (
          <MediaView media={media[0]} className="size-full" />
        )}
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 flex items-center justify-between px-3 pt-2 text-small text-white drop-shadow"
      >
        <span className="rounded-xs border border-white/80 px-1 text-label font-medium">LIVE</span>
        <span className="flex gap-3">
          <span className="text-white/70">Following</span>
          <span className="border-b-2 border-white font-medium">For You</span>
        </span>
        <Search size={18} />
      </div>
      <div
        aria-hidden="true"
        className="absolute right-2 bottom-4 flex flex-col items-center gap-4 text-white drop-shadow"
      >
        <span className="relative">
          <BrandAvatar who={who} size="sm" />
          <span className="absolute -bottom-1.5 left-1/2 inline-flex size-4 -translate-x-1/2 items-center justify-center rounded-full bg-spark">
            <Plus size={10} />
          </span>
        </span>
        <Heart size={24} className="fill-white" />
        <MessageCircle size={24} className="fill-white" />
        <Bookmark size={24} className="fill-white" />
        <Share size={24} />
        <span className="inline-flex size-7 items-center justify-center rounded-full border-4 border-sidebar-2 bg-ink">
          <Music2 size={10} />
        </span>
      </div>
      <div className="absolute inset-x-0 bottom-0 max-h-3/5 overflow-y-auto bg-gradient-to-t from-ink/80 to-transparent px-3 pt-10 pr-14 pb-3 text-white">
        {photos && media.length > 1 && (
          <div className="mb-2 flex justify-center">
            <Dots count={media.length} at={at} light />
          </div>
        )}
        <p className="text-body-sm font-medium">@{who.handle}</p>
        <p className="mt-1 text-small break-words whitespace-pre-line">
          {!text ? (
            <span className="text-white/70">{NO_CAPTION}</span>
          ) : (
            <CaptionText
              text={text}
              max={80}
              lines={2}
              more=" … more"
              moreClass="font-medium"
              opened={opened}
            />
          )}
        </p>
      </div>
    </PhoneFrame>
  );
}

export function TikTokGrid({ media, others }: ViewProps) {
  const who = useIdentity("tiktok");
  return (
    <PhoneFrame label="TikTok profile grid" bottom={<TikTokNav dark={false} />}>
      <p className="px-3 pt-1 pb-3 text-center text-body-sm font-medium">{who.name}</p>
      <div className="flex flex-col items-center gap-2 px-3">
        <BrandAvatar who={who} size="lg" />
        <span className="text-body-sm font-medium">@{who.handle}</span>
        <div aria-hidden="true" className="flex gap-6 pt-1">
          {["Following", "Followers", "Likes"].map((l) => (
            <span key={l} className="flex flex-col items-center gap-1">
              <Placeholder className="h-3 w-8" />
              <span className="text-small text-muted">{l}</span>
            </span>
          ))}
        </div>
        <span
          aria-hidden="true"
          className="mt-1 rounded-control bg-spark px-8 py-1.5 text-small font-medium text-white"
        >
          Follow
        </span>
      </div>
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
      <ProfileTiles current={media[0]} others={others} video />
    </PhoneFrame>
  );
}
