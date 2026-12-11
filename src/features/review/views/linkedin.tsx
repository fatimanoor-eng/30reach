// LinkedIn (22d; round 2, 11 Dec). Current app: your avatar, search and messaging on top; bottom bar Home, Video,
// My Network, Post, Notifications, Jobs; actions Like, Comment, Repost, Send.
//   Text · Image · Images (one big, up to three under, "+N") · Document (the PDF's pages, swipeable, "1 / 12")
//   Video · Poll ("The author can see how you vote", "0 votes • 1w left"; no media) · Link (card)
import {
  Bell,
  Briefcase,
  ChevronLeft,
  Globe,
  Home,
  MessageCircle,
  MessageSquareMore,
  Repeat2,
  Search,
  Send,
  SquarePlay,
  SquarePlus,
  ThumbsUp,
  Users,
} from "lucide-react";
import { type PreviewMedia, useIdentity } from "../identity";
import { BrandAvatar, MediaView, PhoneFrame, Placeholder } from "../PhoneFrame";
import { pollFooter } from "../review-formats";
import { DocumentView, LinkCard, PollBox } from "./formats";
import { CaptionText, NavBar, NO_CAPTION } from "./parts";
import { singleAspect } from "./shape";
import type { ViewProps } from "./types";

/** One photo full width; more: the first on top, up to three under it, "+N" on the last. */
function MediaStack({ media }: { media: PreviewMedia[] }) {
  if (!media.length) return null;
  if (media.length === 1)
    return (
      <div className="overflow-hidden bg-soft" style={singleAspect(media[0])}>
        <MediaView media={media[0]} className="size-full" />
      </div>
    );
  const rest = media.slice(1, 4);
  const more = media.length - 4;
  return (
    <div className="grid gap-0.5">
      <div className="aspect-[4/3] overflow-hidden bg-soft">
        <MediaView media={media[0]} className="size-full" />
      </div>
      <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${rest.length}, 1fr)` }}>
        {rest.map((m, i) => (
          <div key={m.key} className="relative aspect-square overflow-hidden bg-soft">
            <MediaView media={m} className="size-full" />
            {i === rest.length - 1 && more > 0 && (
              <span className="absolute inset-0 flex items-center justify-center bg-ink/50 text-card text-white">
                +{more}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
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
  const text = caption.trim();
  return (
    <PhoneFrame
      label={`LinkedIn ${opened ? "post, opened" : "feed"}`}
      bottom={
        <NavBar>
          <Home size={18} />
          <SquarePlay size={18} />
          <Users size={18} />
          <SquarePlus size={18} />
          <Bell size={18} />
          <Briefcase size={18} />
        </NavBar>
      }
    >
      <div className="flex items-center gap-2.5 px-3 pt-1 pb-2">
        {opened ? (
          <ChevronLeft size={20} aria-hidden="true" />
        ) : (
          <span aria-hidden="true" className="size-7 shrink-0 rounded-full bg-soft" />
        )}
        <span
          aria-hidden="true"
          className="flex flex-1 items-center gap-1.5 rounded-control bg-soft px-2.5 py-1.5 text-small text-muted"
        >
          <Search size={14} /> Search
        </span>
        <MessageSquareMore size={20} aria-hidden="true" />
      </div>
      {!opened && <div aria-hidden="true" className="h-2 bg-soft" />}
      <div className="flex items-center gap-2.5 px-3 pt-3">
        <BrandAvatar who={who} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small font-medium">{who.name}</span>
          <Placeholder className="h-2 w-16" />
          <span className="flex items-center gap-1 text-small text-muted">
            Now · <Globe size={11} aria-hidden="true" />
          </span>
        </span>
        <span className="text-small font-medium text-blue">+ Follow</span>
      </div>
      <p className="px-3 pt-2 pb-2.5 text-small break-words whitespace-pre-line">
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : (
          <CaptionText text={text} max={210} lines={3} more="…see more" opened={opened} />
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
      <div
        aria-hidden="true"
        className="mx-3 mt-2 flex items-center justify-around border-t border-line py-2.5 text-small text-muted-strong"
      >
        <span className="flex flex-col items-center gap-0.5">
          <ThumbsUp size={16} /> Like
        </span>
        <span className="flex flex-col items-center gap-0.5">
          <MessageCircle size={16} /> Comment
        </span>
        <span className="flex flex-col items-center gap-0.5">
          <Repeat2 size={16} /> Repost
        </span>
        <span className="flex flex-col items-center gap-0.5">
          <Send size={16} /> Send
        </span>
      </div>
    </PhoneFrame>
  );
}
