// Facebook (22d; round 2, 11 Dec; Round D phone kit 8012:210, 15 Dec 2026). Current app: "facebook" top left with
// create, search and Messenger in grey circles; bottom bar Home, Reels, Friends, Menu, Notifications, the page's
// picture; post header with "…" and a close X; reactions, "comments · shares", Like / Comment / Share.
//   Text · Photo · Photos (one alone; two side by side; three or more = one over two, "+N" on the last)
//   Video · Reel (feed card; full screen with the right rail) · Story (stories row; full screen) · Link (card)
//   Profile: the page (cover, picture, name, bio, Follow / Message, Posts tab) with this post outlined.
//   Opened: the post on its own, the whole caption, every photo, "Write a comment…".
import {
  Bell,
  ChevronLeft,
  Globe,
  Heart,
  Home,
  LayoutGrid,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Plus,
  Search,
  Send,
  SquarePlay,
  ThumbsUp,
  Users,
  X,
} from "lucide-react";
import { type Identity, type PreviewMedia, useIdentity } from "../identity";
import { BrandAvatar, MediaView, PhoneFrame, Placeholder } from "../PhoneFrame";
import { NoPins, Shot } from "../PinLayer";
import { useSlide } from "../pin-layer";
import { LinkCard } from "./formats";
import { useProfileGrid } from "../grid-context";
import {
  CaptionText,
  FrameButtons,
  GridPosts,
  NavBar,
  NavTab,
  NO_CAPTION,
  StoryBars,
  ThisPost,
} from "./parts";
import { Bio, Cover, Stat } from "./profile";
import { fbCollage, singleAspect } from "./shape";
import type { ViewProps } from "./types";

function FbNav({ dark = false }: { dark?: boolean }) {
  const who = useIdentity("facebook");
  return (
    <NavBar dark={dark}>
      <NavTab>
        <Home size={22} className={dark ? "" : "text-fb-blue"} />
      </NavTab>
      <NavTab>
        <SquarePlay size={22} />
      </NavTab>
      <NavTab>
        <Users size={22} />
      </NavTab>
      <NavTab>
        <LayoutGrid size={22} />
      </NavTab>
      <NavTab>
        <Bell size={22} />
      </NavTab>
      <NavTab>
        <BrandAvatar who={who} className="size-5.5" />
      </NavTab>
    </NavBar>
  );
}

/** The feed's top bar: the wordmark, then create, search and Messenger. */
function FbTop() {
  return (
    <div className="flex h-11 items-center justify-between px-3">
      <span className="text-heading font-bold tracking-tight text-fb-blue">facebook</span>
      <span aria-hidden="true" className="flex gap-2">
        {[Plus, Search, MessageCircle].map((Icon, i) => (
          <span
            key={i}
            className="inline-flex size-7 items-center justify-center rounded-full bg-fb-soft"
          >
            <Icon size={16} />
          </span>
        ))}
      </span>
    </div>
  );
}

/** "‹ OBU Health" with search on the right (the page, an opened post). */
function FbBack({ who, search = false }: { who: Identity; search?: boolean }) {
  return (
    <div className="flex h-11 items-center gap-2.5 border-b border-line px-2.5">
      <ChevronLeft size={22} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-body font-semibold">{who.name}</span>
      {search && <Search size={20} aria-hidden="true" />}
    </div>
  );
}

const Separator = () => <div aria-hidden="true" className="h-1.5 bg-fb-soft" />;

function FbHeader({ who, close = true }: { who: Identity; close?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 px-3 pt-3">
      <BrandAvatar who={who} className="size-9" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small font-semibold">{who.name}</span>
        <span className="flex items-center gap-1 text-phone-sm text-muted">
          Just now · <Globe size={11} aria-hidden="true" />
        </span>
      </span>
      <span aria-hidden="true" className="flex items-center gap-3 text-muted-strong">
        <MoreHorizontal size={18} />
        {close && <X size={18} />}
      </span>
    </div>
  );
}

/** Facebook's photo collage (fbCollage): one, two side by side, or one over two with "+N". */
export function FbPhotos({ media }: { media: PreviewMedia[] }) {
  const { shown, more } = fbCollage(media.length);
  if (!shown) return null;
  if (shown === 1) return <Shot media={media} className="bg-soft" style={singleAspect(media[0])} />;
  if (shown === 2)
    return (
      <div data-testid="fb-collage" className="grid aspect-[286/240] grid-cols-2 gap-0.5">
        <Shot media={media} index={0} className="bg-soft" />
        <Shot media={media} index={1} className="bg-soft" />
      </div>
    );
  return (
    <div
      data-testid="fb-collage"
      className="grid aspect-[286/312] grid-cols-2 grid-rows-[19fr_12fr] gap-0.5"
    >
      <Shot media={media} index={0} className="col-span-2 bg-soft" />
      <Shot media={media} index={1} className="bg-soft" />
      <div className="relative">
        <Shot media={media} index={2} className="size-full bg-soft" />
        {more > 0 && (
          <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-ink/45 text-heading font-semibold text-white">
            +{more}
          </span>
        )}
      </div>
    </div>
  );
}

/** The opened post: every photo, one under the other, each its own shape. */
function FbStack({ media }: { media: PreviewMedia[] }) {
  return (
    <div className="flex flex-col gap-0.5">
      {media.map((m, i) => (
        <Shot key={m.key} media={media} index={i} className="bg-soft" style={singleAspect(m)} />
      ))}
    </div>
  );
}

/** Reactions (like, love) and the counts we don't have; Like / Comment / Share. */
function FbActions() {
  return (
    <div aria-hidden="true" className="px-3 text-phone text-muted">
      <div className="flex items-center justify-between py-2">
        <span className="flex items-center gap-1.5">
          <span className="flex">
            <span className="inline-flex size-4 items-center justify-center rounded-full bg-fb-blue text-white ring-2 ring-surface">
              <ThumbsUp size={9} className="fill-white" />
            </span>
            <span className="-ml-1 inline-flex size-4 items-center justify-center rounded-full bg-fb-love text-white ring-2 ring-surface">
              <Heart size={9} className="fill-white" />
            </span>
          </span>
          <Placeholder className="h-2 w-6" />
        </span>
        <span className="flex items-center gap-1">
          <Stat inline label="comments" /> · <Stat inline label="shares" />
        </span>
      </div>
      <div className="flex justify-around border-t border-line py-2.5 font-semibold">
        <span>Like</span>
        <span>Comment</span>
        <span>Share</span>
      </div>
    </div>
  );
}

function FbBody({
  text,
  media,
  format,
  link,
  opened,
  max = 70,
}: Pick<ViewProps, "media" | "format" | "link"> & { text: string; opened: boolean; max?: number }) {
  return (
    <>
      <p className="px-3 pt-2 pb-2.5 text-small break-words whitespace-pre-line">
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : (
          <CaptionText
            text={text}
            max={max}
            lines={2}
            more="… See more"
            moreClass="font-semibold text-muted"
            opened={opened}
          />
        )}
      </p>
      {format === "link" ? (
        <LinkCard link={link} style="facebook" />
      ) : format === "reel" ? (
        <div className="relative aspect-[4/5] overflow-hidden bg-soft">
          <Shot media={media.slice(0, 1)} className="size-full" />
          <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-full bg-ink/70 px-2 py-0.5 text-phone-sm text-white">
            Reel
          </span>
        </div>
      ) : opened ? (
        <FbStack media={media} />
      ) : (
        <FbPhotos media={media} />
      )}
    </>
  );
}

export function FacebookPost({
  caption,
  media,
  format,
  link,
  opened,
}: ViewProps & { opened: boolean }) {
  const who = useIdentity("facebook");
  const text = caption.trim();
  const kind = format === "reel" ? "reel in the feed" : opened ? "post, opened" : "feed";
  return (
    <PhoneFrame label={`Facebook ${kind}`} bottom={<FbNav />}>
      {opened ? <FbBack who={who} /> : <FbTop />}
      {!opened && <Separator />}
      <FbHeader who={who} close={!opened} />
      <FbBody text={text} media={media} format={format} link={link} opened={opened} />
      <FbActions />
      {opened && (
        <div aria-hidden="true" className="px-3 pb-3">
          <span className="flex h-8.5 items-center rounded-full bg-fb-soft px-3.5 text-phone text-muted">
            Write a comment…
          </span>
        </div>
      )}
    </PhoneFrame>
  );
}

/** The page: cover, picture, name, counts, bio, Follow / Message, tabs; this post first, outlined. */
export function FacebookProfile({ caption, media, format, link }: ViewProps) {
  const who = useIdentity("facebook");
  const followers = useProfileGrid()?.followers;
  return (
    <PhoneFrame label="Facebook page" bottom={<FbNav />}>
      <NoPins>
        <FbBack who={who} search />
        <Cover className="h-27.5" />
        <div className="px-3">
          <span className="-mt-11 inline-flex rounded-full bg-surface p-1">
            <BrandAvatar who={who} className="size-19" />
          </span>
          <p className="pt-1 text-card font-bold">{who.name}</p>
          <p aria-hidden="true" className="flex items-center gap-1 text-phone text-muted">
            <Stat inline label="followers" value={followers} /> · <Stat inline label="following" />
          </p>
          <Bio who={who} platform="facebook" className="pt-1.5 text-phone" />
          <div aria-hidden="true" className="flex gap-1.5 pt-3 text-small font-semibold">
            <span className="flex h-8 flex-1 items-center justify-center rounded-control bg-fb-blue text-white">
              Follow
            </span>
            <span className="flex h-8 flex-1 items-center justify-center rounded-control bg-fb-soft">
              Message
            </span>
          </div>
        </div>
        <div
          aria-hidden="true"
          className="mt-3 flex gap-5 border-t border-line px-3 text-small font-semibold text-muted"
        >
          <span className="border-b-3 border-fb-blue py-2.5 text-fb-blue">Posts</span>
          <span className="py-2.5">About</span>
          <span className="py-2.5">Photos</span>
          <span className="py-2.5">Reels</span>
        </div>
        <Separator />
        <GridPosts who={who}>
          <ThisPost tagClass="top-2.5 right-10">
            <FbHeader who={who} close={false} />
            <FbBody
              text={caption.trim()}
              media={media}
              format={format}
              link={link}
              opened={false}
              max={60}
            />
            <FbActions />
          </ThisPost>
        </GridPosts>
      </NoPins>
    </PhoneFrame>
  );
}

/** A Reel, full screen: right rail (like, comment, share, more), the page and Follow, caption and audio. */
export function FacebookReel({ caption, media }: ViewProps) {
  const who = useIdentity("facebook");
  const text = caption.trim();
  return (
    <PhoneFrame label="Facebook reel, full screen" dark bleed bottom={<FbNav dark />}>
      <Shot media={media.slice(0, 1)} className="absolute inset-0" sound="top" />
      <div className="pointer-events-none absolute inset-x-0 top-11.5 z-10 flex items-center justify-between px-3 text-white drop-shadow">
        <span className="text-body-sm font-semibold">Reels</span>
        <Search size={20} aria-hidden="true" />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-2 bottom-4 z-10 flex flex-col items-center gap-4 text-white drop-shadow"
      >
        <ThumbsUp size={24} />
        <MessageCircle size={24} />
        <Send size={24} />
        <MoreHorizontal size={24} />
      </div>
      <div className="absolute inset-x-0 bottom-0 z-10 max-h-3/5 overflow-y-auto bg-gradient-to-t from-ink/80 to-transparent px-3 pt-10 pr-12 pb-3 text-white">
        <p className="flex items-center gap-2 text-phone font-semibold">
          <BrandAvatar who={who} size="xs" />
          {who.name}
          <span className="text-white/80">· Follow</span>
        </p>
        <p className="mt-1.5 text-phone break-words whitespace-pre-line">
          {!text ? (
            <span className="text-white/70">{NO_CAPTION}</span>
          ) : (
            <CaptionText
              text={text}
              max={60}
              lines={1}
              more="… See more"
              moreClass="font-semibold"
            />
          )}
        </p>
        <p className="mt-1.5 flex items-center gap-1.5 text-phone text-white/90">
          <Music2 size={12} aria-hidden="true" /> {who.name} · Original audio
        </p>
      </div>
    </PhoneFrame>
  );
}

/** A Story, full screen: progress bars, page and time, close; "Send message" and reactions below. */
export function FacebookStory({ media }: ViewProps) {
  const who = useIdentity("facebook");
  const [at, setFrame] = useSlide(media.length);
  return (
    <PhoneFrame label="Facebook story, full screen" dark bleed>
      <Shot media={media} index={at} className="absolute inset-0" sound="top" />
      <div className="pointer-events-none absolute inset-x-0 top-11.5 z-10 bg-gradient-to-b from-ink/50 to-transparent pb-6 text-white">
        <StoryBars count={media.length} at={at} />
        <div className="flex items-center gap-2 px-3 pt-2">
          <BrandAvatar who={who} size="xs" ring />
          <span className="min-w-0 truncate text-phone font-semibold">{who.name}</span>
          <span className="text-phone text-white/70">Just now</span>
          <span aria-hidden="true" className="ml-auto flex items-center gap-3">
            <MoreHorizontal size={18} />
            <X size={20} />
          </span>
        </div>
      </div>
      <FrameButtons count={media.length} at={at} onFrame={setFrame} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center gap-2.5 px-3 pt-6 pb-6 text-white"
      >
        <span className="flex-1 rounded-full border border-white/70 px-3 py-2 text-phone">
          Send message…
        </span>
        <ThumbsUp size={22} />
        <Heart size={22} />
      </div>
    </PhoneFrame>
  );
}

/** A Story in the feed: the stories row ("Create story", then this page's story first). */
export function FacebookStoryFeed({ media }: ViewProps) {
  const who = useIdentity("facebook");
  return (
    <PhoneFrame label="Facebook stories row" bottom={<FbNav />}>
      <FbTop />
      <Separator />
      <div className="flex gap-2 overflow-hidden px-3 py-3">
        <span
          aria-hidden="true"
          className="flex aspect-[9/16] w-20 shrink-0 flex-col justify-end overflow-hidden rounded-tile border border-line bg-soft"
        >
          <span className="bg-surface py-2 text-center text-phone font-semibold">Create story</span>
        </span>
        <span className="relative aspect-[9/16] w-20 shrink-0 overflow-hidden rounded-tile outline-3 outline-offset-2 outline-flash">
          <MediaView media={media[0]} className="size-full" />
          <span className="absolute top-1.5 left-1.5">
            <BrandAvatar who={who} size="xs" ring />
          </span>
          <span className="absolute inset-x-1.5 bottom-1.5 line-clamp-2 text-phone font-semibold text-white drop-shadow">
            {who.name}
          </span>
        </span>
        {[0, 1].map((i) => (
          <span
            key={i}
            aria-hidden="true"
            className="aspect-[9/16] w-20 shrink-0 rounded-tile bg-soft"
          />
        ))}
      </div>
      <Separator />
      <div aria-hidden="true" className="flex items-center gap-2.5 px-3 pt-3">
        <span className="size-9 rounded-full bg-soft" />
        <Placeholder className="h-2.5 w-28" />
      </div>
    </PhoneFrame>
  );
}
