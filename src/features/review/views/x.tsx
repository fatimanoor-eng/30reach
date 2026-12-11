// X (22d; round 2, 11 Dec). Current app: avatar left, the X logo centre, "For you / Following" under it; bottom
// bar Home, Search, Grok, Notifications, Chat; actions reply, repost, like, views, bookmark, share.
//   Text · Images (X's 1–4 grid; more than 4 is flagged under the preview) · Video
//   Poll (outlined options, "0 votes · N days left"; no media) · Thread (connected posts) · Link (card)
// The part of a caption over 280 shows in red.
import {
  BarChart2,
  Bell,
  Bookmark,
  ChevronLeft,
  Heart,
  Home,
  Mail,
  MessageCircle,
  Repeat2,
  Search,
  Share,
  SquareSlash,
} from "lucide-react";
import type { ReactNode } from "react";
import { type Identity, type PreviewMedia, useIdentity } from "../identity";
import { BrandAvatar, MediaView, PhoneFrame } from "../PhoneFrame";
import { pollFooter } from "../review-formats";
import { CAPTION_LIMIT, goesLiveLabel, splitAtLimit, xGrid } from "../review-rules";
import { XIcon } from "../../../components/icons/BrandIcons";
import { LinkCard, PollBox } from "./formats";
import { NavBar, NO_CAPTION, Rich } from "./parts";
import { singleAspect } from "./shape";
import type { ViewProps } from "./types";

function XMedia({ media }: { media: PreviewMedia[] }) {
  const shown = media.slice(0, 4);
  const cells = xGrid(shown.length);
  if (shown.length === 1)
    return (
      <div
        className="mt-2.5 overflow-hidden rounded-tile border border-line bg-soft"
        style={singleAspect(shown[0])}
      >
        <MediaView media={shown[0]} className="size-full" />
      </div>
    );
  if (!shown.length) return null;
  return (
    <div className="mt-2.5 grid aspect-video grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-tile border border-line">
      {shown.map((m, i) => (
        <div
          key={m.key}
          className="overflow-hidden bg-soft"
          style={{ gridColumn: cells[i].col, gridRow: cells[i].row }}
        >
          <MediaView media={m} className="size-full" />
        </div>
      ))}
    </div>
  );
}

function XText({ text, big }: { text: string; big: boolean }) {
  const [fits, over] = splitAtLimit(text, CAPTION_LIMIT.x);
  return (
    <p className={`break-words whitespace-pre-line ${big ? "text-body" : "text-small"}`}>
      {!text ? (
        <span className="text-muted">{NO_CAPTION}</span>
      ) : (
        <>
          <Rich text={fits} />
          {over && (
            <mark
              className="bg-spark-tint text-spark-text"
              title={`${Array.from(over).length} characters over X’s 280`}
            >
              {over}
            </mark>
          )}
        </>
      )}
    </p>
  );
}

function XActions() {
  return (
    <div aria-hidden="true" className="mt-2.5 flex items-center justify-between text-muted">
      <MessageCircle size={15} />
      <Repeat2 size={15} />
      <Heart size={15} />
      <BarChart2 size={15} />
      <span className="flex gap-3">
        <Bookmark size={15} />
        <Share size={15} />
      </span>
    </div>
  );
}

const XNav = () => (
  <NavBar>
    <Home size={20} />
    <Search size={20} />
    <SquareSlash size={20} />
    <Bell size={20} />
    <Mail size={20} />
  </NavBar>
);

/** One post in a row: avatar column (with the thread line under it when `joined`), name, body, actions. */
function XRow({
  who,
  children,
  joined = false,
}: {
  who: Identity;
  children: ReactNode;
  joined?: boolean;
}) {
  return (
    <div className="flex gap-2.5 px-3 pt-3">
      <div className="flex flex-col items-center">
        <BrandAvatar who={who} />
        {joined && <span data-testid="thread-line" className="mt-1 w-0.5 flex-1 bg-line" />}
      </div>
      <div className="min-w-0 flex-1 pb-3">
        <p className="truncate text-small">
          <span className="font-medium">{who.name}</span>{" "}
          <span className="text-muted">@{who.handle} · now</span>
        </p>
        <div className="mt-0.5">{children}</div>
        <XActions />
      </div>
    </div>
  );
}

export function XPost({
  caption,
  media,
  goesLiveAt,
  format,
  poll,
  thread,
  link,
  opened,
}: ViewProps & { opened: boolean }) {
  const who = useIdentity("x");
  const text = caption.trim();
  const body = (big: boolean) => (
    <>
      <XText text={text} big={big} />
      {format === "poll" ? (
        poll && <PollBox poll={poll} question={text} footer={pollFooter("x", poll)} style="x" />
      ) : format === "link" ? (
        <div className="mt-2.5">
          <LinkCard link={link} style="x" />
        </div>
      ) : (
        <XMedia media={media} />
      )}
    </>
  );
  const label = format === "thread" ? "X thread" : `X ${opened ? "post, opened" : "feed"}`;
  return (
    <PhoneFrame label={label} bottom={<XNav />}>
      {opened ? (
        <div className="relative flex items-center justify-center border-b border-line px-3 pt-1 pb-2.5">
          <ChevronLeft size={20} aria-hidden="true" className="absolute left-3" />
          <span className="text-body-sm font-medium">Post</span>
        </div>
      ) : (
        <div className="border-b border-line">
          <div className="relative flex items-center justify-center px-3 pt-1 pb-2">
            <span aria-hidden="true" className="absolute left-3 size-6 rounded-full bg-soft" />
            <XIcon size={18} />
          </div>
          <div aria-hidden="true" className="grid grid-cols-2 text-center text-small">
            <span className="mx-auto border-b-2 border-blue pb-2 font-medium">For you</span>
            <span className="pb-2 text-muted">Following</span>
          </div>
        </div>
      )}
      {format === "thread" ? (
        <ol aria-label="Thread">
          <li>
            <XRow who={who} joined={thread.length > 0}>
              {body(false)}
            </XRow>
          </li>
          {thread.map((part, i) => (
            <li key={i}>
              <XRow who={who} joined={i < thread.length - 1}>
                <XText text={part.text.trim()} big={false} />
                <XMedia media={part.media} />
              </XRow>
            </li>
          ))}
        </ol>
      ) : opened ? (
        <div className="px-3 pt-3 pb-4">
          <div className="flex items-center gap-2.5">
            <BrandAvatar who={who} />
            <span className="min-w-0">
              <span className="block truncate text-small font-medium">{who.name}</span>
              <span className="block truncate text-small text-muted">@{who.handle}</span>
            </span>
          </div>
          <div className="mt-2.5">{body(true)}</div>
          <p className="mt-2.5 text-small text-muted">
            {goesLiveAt ? goesLiveLabel(goesLiveAt) : "Just now"}
          </p>
          <div className="border-t border-line">
            <XActions />
          </div>
        </div>
      ) : (
        <XRow who={who}>{body(false)}</XRow>
      )}
    </PhoneFrame>
  );
}
