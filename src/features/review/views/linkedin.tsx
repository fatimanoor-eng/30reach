// LinkedIn (22d; round 2, 11 Dec; Round D phone kit 8014:245, 15 Dec 2026). Current app: your picture, search and
// messaging on top; bottom bar Home, Video, Network, Post, Alerts, Jobs (labelled, a line over the active one);
// a company's square logo; reactions and "comments · reposts" (grey: we don't have them); Like, Comment, Repost, Send.
//   Text · Image · Images (one big, up to three under, "+N") · Document (the PDF's pages, swipeable, "1 / 12")
//   Video · Poll ("The author can see how you vote", "0 votes • 1w left"; no media) · Link (card)
//   Profile: the company page (cover, logo, name, bio, Follow / Visit website, Posts tab) with this post outlined.
//   Opened: "Post", the whole text with its hashtags.
import {
  Archive,
  Bell,
  ChevronLeft,
  Globe,
  Home,
  MessageCircle,
  MessageSquare,
  Plus,
  Repeat2,
  Search,
  Send,
  SquarePlay,
  ThumbsUp,
  Users,
} from "lucide-react";
import { type Identity, type PreviewMedia, useIdentity } from "../identity";
import { BrandAvatar, PhoneFrame, Placeholder } from "../PhoneFrame";
import { NoPins, Shot } from "../PinLayer";
import { pollFooter } from "../review-formats";
import { DocumentView, LinkCard, PollBox } from "./formats";
import { useProfileGrid } from "../grid-context";
import { CaptionText, GridPosts, NavBar, NavTab, NO_CAPTION, ThisPost } from "./parts";
import { Bio, Cover, Stat } from "./profile";
import { singleAspect } from "./shape";
import type { ViewProps } from "./types";

const LiNav = () => (
  <NavBar>
    {(
      [
        [Home, "Home"],
        [SquarePlay, "Video"],
        [Users, "Network"],
        [Plus, "Post"],
        [Bell, "Alerts"],
        [Archive, "Jobs"],
      ] as const
    ).map(([Icon, label], i) => (
      <NavTab key={label} label={label} active={i === 0} bar>
        <Icon size={20} />
      </NavTab>
    ))}
  </NavBar>
);

/** One photo at its shape; more: the first on top, up to three under it, "+N" on the last. */
function MediaStack({ media }: { media: PreviewMedia[] }) {
  if (!media.length) return null;
  if (media.length === 1)
    return <Shot media={media} className="bg-soft" style={singleAspect(media[0])} />;
  const rest = media.slice(1, 4);
  const more = media.length - 4;
  return (
    <div className="grid gap-0.5">
      <Shot media={media} index={0} className="aspect-[4/3] bg-soft" />
      <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${rest.length}, 1fr)` }}>
        {rest.map((m, i) => (
          <div key={m.key} className="relative aspect-square">
            <Shot media={media} index={i + 1} className="size-full bg-soft" />
            {i === rest.length - 1 && more > 0 && (
              <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-ink/45 text-card text-white">
                +{more}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Your picture (grey: it's the viewer's), search, messaging; `back` for the page. */
function LiTop({ back = false }: { back?: boolean }) {
  return (
    <div aria-hidden="true" className="flex h-11 items-center gap-2.5 px-3">
      {back ? <ChevronLeft size={22} /> : <span className="size-7 shrink-0 rounded-full bg-soft" />}
      <span className="flex h-8 flex-1 items-center gap-1.5 rounded-xs bg-li-soft px-2.5 text-small text-muted">
        <Search size={14} /> Search
      </span>
      <MessageSquare size={20} />
    </div>
  );
}

function LiHeader({ who, follow = true }: { who: Identity; follow?: boolean }) {
  return (
    <div className="flex items-start gap-2 px-3 pt-3">
      <BrandAvatar who={who} className="size-10" square />
      <span className="min-w-0 flex-1 text-phone-sm text-muted">
        <span className="block truncate text-small font-semibold text-ink">{who.name}</span>
        <span aria-hidden="true" className="block">
          <Stat inline label="followers" />
        </span>
        <span className="flex items-center gap-1">
          Now · <Globe size={10} aria-hidden="true" />
        </span>
      </span>
      {follow && (
        <span
          aria-hidden="true"
          className="flex items-center gap-0.5 pt-0.5 text-small font-semibold text-li-blue"
        >
          <Plus size={14} /> Follow
        </span>
      )}
    </div>
  );
}

function LiReactions() {
  return (
    <div aria-hidden="true" className="px-3 text-phone text-muted">
      <div className="flex items-center justify-between py-2">
        <span className="flex items-center gap-1.5">
          <span className="flex">
            {["bg-li-blue", "bg-fresh", "bg-li-amber"].map((c, i) => (
              <span
                key={c}
                className={`size-3.75 rounded-full ring-2 ring-surface ${c} ${i ? "-ml-1" : ""}`}
              />
            ))}
          </span>
          <Placeholder className="h-2 w-5" />
        </span>
        <span className="flex items-center gap-1">
          <Stat inline label="comments" /> · <Stat inline label="reposts" />
        </span>
      </div>
      <div className="flex justify-around border-t border-line py-2 text-phone-sm font-semibold">
        {(
          [
            [ThumbsUp, "Like"],
            [MessageCircle, "Comment"],
            [Repeat2, "Repost"],
            [Send, "Send"],
          ] as const
        ).map(([Icon, label]) => (
          <span key={label} className="flex flex-col items-center gap-1">
            <Icon size={16} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function LiBody({
  text,
  media,
  format,
  poll,
  link,
  opened,
  max = 70,
}: Pick<ViewProps, "media" | "format" | "poll" | "link"> & {
  text: string;
  opened: boolean;
  max?: number;
}) {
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
            more="…more"
            moreClass="text-muted"
            opened={opened}
          />
        )}
      </p>
      {format === "poll" ? (
        poll && (
          <PollBox
            poll={poll}
            question={text.split("\n")[0] ?? ""}
            footer={pollFooter("linkedin", poll)}
            style="linkedin"
          />
        )
      ) : format === "link" ? (
        <LinkCard link={link} style="linkedin" />
      ) : format === "document" ? (
        <DocumentView media={media[0]} />
      ) : (
        <MediaStack media={media} />
      )}
    </>
  );
}

export function LinkedInPost({
  caption,
  media,
  format,
  poll,
  link,
  opened,
}: ViewProps & { opened: boolean }) {
  const who = useIdentity("linkedin");
  return (
    <PhoneFrame label={`LinkedIn ${opened ? "post, opened" : "feed"}`} bottom={<LiNav />}>
      {opened ? (
        <div className="flex h-11 items-center gap-4 border-b border-line px-2.5">
          <ChevronLeft size={22} aria-hidden="true" />
          <span className="text-card font-semibold">Post</span>
        </div>
      ) : (
        <>
          <LiTop />
          <div aria-hidden="true" className="h-1.5 bg-bg" />
        </>
      )}
      <LiHeader who={who} />
      <LiBody
        text={caption.trim()}
        media={media}
        format={format}
        poll={poll}
        link={link}
        opened={opened}
      />
      <LiReactions />
    </PhoneFrame>
  );
}

/** The company page: cover, square logo, name, bio, Follow / Visit website; Posts, with this post outlined. */
export function LinkedInProfile({ caption, media, format, poll, link }: ViewProps) {
  const who = useIdentity("linkedin");
  const followers = useProfileGrid()?.followers;
  return (
    <PhoneFrame label="LinkedIn company page" bottom={<LiNav />}>
      <NoPins>
        <LiTop back />
        <Cover className="h-19" />
        <div className="px-3.5">
          <span className="-mt-9 inline-flex rounded-xs bg-surface p-0.5">
            <BrandAvatar who={who} className="size-16" square />
          </span>
          <p className="pt-1 text-card font-bold">{who.name}</p>
          <Bio who={who} platform="linkedin" className="text-phone" />
          <p aria-hidden="true" className="flex items-center gap-1 pt-0.5 text-phone-sm text-muted">
            <Placeholder className="h-2 w-16" /> ·{" "}
            <Stat inline label="followers" value={followers} />
          </p>
          <div aria-hidden="true" className="flex gap-2 pt-3 text-small font-semibold">
            <span className="flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-li-blue text-white">
              <Plus size={14} /> Follow
            </span>
            <span className="flex h-8 flex-1 items-center justify-center rounded-full border border-li-blue text-li-blue">
              Visit website
            </span>
          </div>
        </div>
        <div
          aria-hidden="true"
          className="mt-3 flex justify-between border-b border-line px-3.5 text-small font-semibold text-muted"
        >
          <span className="py-2">Home</span>
          <span className="py-2">About</span>
          <span className="border-b-2 border-li-green py-2 text-li-green">Posts</span>
          <span className="py-2">Jobs</span>
          <span className="py-2">People</span>
        </div>
        <div aria-hidden="true" className="h-1.5 bg-bg" />
        <GridPosts who={who}>
          <ThisPost>
            {/* On the page itself there's no Follow on its own post (kit 8014:87). */}
            <LiHeader who={who} follow={false} />
            <LiBody
              text={caption.trim()}
              media={media}
              format={format}
              poll={poll}
              link={link}
              opened={false}
              max={60}
            />
            <LiReactions />
          </ThisPost>
        </GridPosts>
      </NoPins>
    </PhoneFrame>
  );
}
