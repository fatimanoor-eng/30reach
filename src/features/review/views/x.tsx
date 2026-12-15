// X (22d; round 2, 11 Dec; Round D phone kit 8013:220, 15 Dec 2026). Current app: the account's picture left, the X
// logo centre, "For you / Following" under it; bottom bar Home, Search, Grok, Notifications, Chat; actions reply,
// repost, like, views (their counts are grey: we don't have them), bookmark.
//   Text · Images (X's 1–4 grid; more than 4 is flagged under the preview) · Video
//   Poll (outlined options, "0 votes · N days left"; no media) · Thread · Link (card)
//   Feed: the timeline; a thread shows its first post and "Show this thread". Another account's post under it (grey).
//   Profile: cover, picture, Follow, name, @handle, bio, website, Posts tab; this post pinned and outlined.
//   Opened: the post big, its time, actions; a thread's next posts under it, joined by the line, "2/3".
// The part of a caption over 280 shows in red.
import {
  BarChart2,
  Bell,
  Bookmark,
  CalendarDays,
  ChevronLeft,
  Heart,
  Home,
  Link2,
  Mail,
  MessageCircle,
  Pin,
  Repeat2,
  Search,
  SquareSlash,
} from "lucide-react";
import type { ReactNode } from "react";
import { type Identity, type PreviewMedia, useIdentity } from "../identity";
import { BrandAvatar, PhoneFrame, Placeholder } from "../PhoneFrame";
import { NoPins, Shot } from "../PinLayer";
import { pollFooter } from "../review-formats";
import { CAPTION_LIMIT, goesLiveLabel, splitAtLimit, xGrid } from "../review-rules";
import { XIcon } from "../../../components/icons/BrandIcons";
import { LinkCard, PollBox } from "./formats";
import { useProfileGrid } from "../grid-context";
import { GridPosts, NavBar, NavTab, NO_CAPTION, Rich, ThisPost } from "./parts";
import { Bio, Cover, Stat } from "./profile";
import { singleAspect } from "./shape";
import type { ViewProps } from "./types";

/** The post's photos: one at its shape, 2–4 in X's grid. `own`: the post's media (pins); thread parts' aren't. */
function XMedia({ media, own = true }: { media: PreviewMedia[]; own?: boolean }) {
  const shown = media.slice(0, 4);
  const cells = xGrid(shown.length);
  const shot = (i: number, className: string, style?: React.CSSProperties) =>
    own ? (
      <Shot media={media} index={i} className={className} style={style} />
    ) : (
      <NoPins>
        <Shot media={media} index={i} className={className} style={style} />
      </NoPins>
    );
  if (!shown.length) return null;
  if (shown.length === 1)
    return (
      <div className="mt-2 overflow-hidden rounded-tile border border-line">
        {shot(0, "bg-soft", singleAspect(shown[0]))}
      </div>
    );
  return (
    <div className="mt-2 grid aspect-video grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-tile border border-line">
      {shown.map((m, i) => (
        <div key={m.key} style={{ gridColumn: cells[i].col, gridRow: cells[i].row }}>
          {shot(i, "size-full bg-soft")}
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

/** Reply, repost, like, views (counts grey), bookmark. */
function XActions() {
  const count = (Icon: typeof Heart) => (
    <span className="flex items-center gap-1">
      <Icon size={15} />
      <Placeholder className="h-1.5 w-3.5" />
    </span>
  );
  return (
    <div aria-hidden="true" className="mt-2 flex items-center justify-between text-muted">
      {count(MessageCircle)}
      {count(Repeat2)}
      {count(Heart)}
      {count(BarChart2)}
      <Bookmark size={15} />
    </div>
  );
}

const XNav = () => (
  <NavBar>
    {[Home, Search, SquareSlash, Bell, Mail].map((Icon, i) => (
      <NavTab key={i}>
        <Icon size={22} strokeWidth={i === 0 ? 2.5 : 2} />
      </NavTab>
    ))}
  </NavBar>
);

/** One post in a row: picture column (with the thread line under it when `joined`), name, body, actions. */
function XRow({
  who,
  children,
  joined = false,
  part,
  actions = true,
}: {
  who: Identity;
  children: ReactNode;
  joined?: boolean;
  /** "2/3" after the name (a thread's later posts). */
  part?: string;
  actions?: boolean;
}) {
  return (
    <div className="flex gap-2.5 px-3 pt-3">
      <div className="flex flex-col items-center">
        <BrandAvatar who={who} className="size-9.5" />
        {joined && <span data-testid="thread-line" className="mt-1 w-0.5 flex-1 bg-line" />}
      </div>
      <div className="min-w-0 flex-1 pb-3">
        <p className="truncate text-small">
          <span className="font-semibold">{who.name}</span>{" "}
          {part ? (
            <span className="pl-2 text-muted">{part}</span>
          ) : (
            <span className="text-muted">@{who.handle} · now</span>
          )}
        </p>
        <div className="mt-0.5">{children}</div>
        {actions && <XActions />}
      </div>
    </div>
  );
}

function XBack({ title }: { title: string }) {
  return (
    <div className="flex h-11 items-center gap-4 border-b border-line px-2.5">
      <ChevronLeft size={22} aria-hidden="true" />
      <span className="text-card font-semibold">{title}</span>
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
  const isThread = format === "thread" && thread.length > 0;
  const total = thread.length + 1;
  const body = (big: boolean) => (
    <>
      <XText text={text} big={big} />
      {format === "poll" ? (
        poll && <PollBox poll={poll} question={text} footer={pollFooter("x", poll)} style="x" />
      ) : format === "link" ? (
        <div className="mt-2">
          <LinkCard link={link} style="x" />
        </div>
      ) : (
        <XMedia media={media} />
      )}
    </>
  );
  const label = isThread
    ? `X thread${opened ? ", opened" : ""}`
    : `X ${opened ? "post, opened" : "feed"}`;
  return (
    <PhoneFrame label={label} bottom={<XNav />}>
      {opened ? (
        <>
          <XBack title="Post" />
          <div className="px-3 pt-3">
            <div className="flex items-center gap-2.5">
              <BrandAvatar who={who} className="size-10" />
              <span className="min-w-0">
                <span className="block truncate text-small font-semibold">{who.name}</span>
                <span className="block truncate text-phone text-muted">@{who.handle}</span>
              </span>
            </div>
            <div className="mt-2.5">{body(true)}</div>
            <p className="mt-2.5 flex items-center gap-1 text-phone text-muted">
              {goesLiveAt ? goesLiveLabel(goesLiveAt) : "Just now"} · <Stat inline label="Views" />
            </p>
            <div className="border-y border-line pb-2.5">
              <XActions />
            </div>
          </div>
          {isThread && (
            <ol aria-label="Thread">
              {thread.map((p, i) => (
                <li key={i}>
                  <XRow
                    who={who}
                    joined={i < thread.length - 1}
                    part={`${i + 2}/${total}`}
                    actions={false}
                  >
                    <XText text={p.text.trim()} big={false} />
                    <XMedia media={p.media} own={false} />
                  </XRow>
                </li>
              ))}
            </ol>
          )}
        </>
      ) : (
        <>
          <div className="border-b border-line">
            <div className="relative flex h-10 items-center justify-center px-3">
              <span className="absolute left-3">
                <BrandAvatar who={who} className="size-7" />
              </span>
              <XIcon size={20} />
            </div>
            <div aria-hidden="true" className="grid grid-cols-2 text-center text-small">
              <span className="mx-auto flex flex-col items-center gap-2 pt-1 font-semibold">
                For you
                <span className="h-1 w-14 rounded-full bg-x-blue" />
              </span>
              <span className="pt-1 text-muted">Following</span>
            </div>
          </div>
          <XRow who={who}>
            {body(false)}
            {isThread && <p className="mt-2 text-phone text-x-blue">Show this thread</p>}
          </XRow>
          <div aria-hidden="true" className="flex gap-2.5 border-t border-line px-3 py-3">
            <span className="size-9.5 shrink-0 rounded-full bg-soft" />
            <span className="flex flex-1 flex-col gap-2 pt-1">
              <Placeholder className="h-2.5 w-20" />
              <Placeholder className="h-2 w-44" />
            </span>
          </div>
        </>
      )}
    </PhoneFrame>
  );
}

/** The profile: cover, picture, Follow, name, bio, website; Posts with this post pinned and outlined. */
export function XProfile({ caption, media, format, poll, link }: ViewProps) {
  const who = useIdentity("x");
  const followers = useProfileGrid()?.followers;
  const text = caption.trim();
  return (
    <PhoneFrame label="X profile" bottom={<XNav />}>
      <NoPins>
        <Cover className="h-24" />
        <div className="flex items-end justify-between px-3">
          <span className="-mt-8 inline-flex rounded-full bg-surface p-0.75">
            <BrandAvatar who={who} className="size-16" />
          </span>
          <span
            aria-hidden="true"
            className="mt-2 flex h-8 items-center rounded-full bg-ink px-4 text-small font-semibold text-white"
          >
            Follow
          </span>
        </div>
        <div className="flex flex-col gap-1.5 px-3 pt-1.5 text-phone">
          <span>
            <span className="block text-card font-bold">{who.name}</span>
            <span className="block text-muted">@{who.handle}</span>
          </span>
          <Bio who={who} platform="x" />
          <span
            aria-hidden="true"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted"
          >
            {who.website && (
              <span className="flex items-center gap-1">
                <Link2 size={12} />
                <span className="text-x-blue">{who.website}</span>
              </span>
            )}
            <span className="flex items-center gap-1">
              <CalendarDays size={12} /> Joined <Placeholder className="h-2 w-12" />
            </span>
          </span>
          <span aria-hidden="true" className="flex gap-4 text-muted">
            <Stat inline label="Following" />
            <Stat inline label="Followers" value={followers} />
          </span>
        </div>
        <div
          aria-hidden="true"
          className="mt-3 flex justify-between border-b border-line px-3 text-small text-muted"
        >
          <span className="flex flex-col items-center gap-2 pt-1 font-semibold text-ink">
            Posts
            <span className="h-1 w-full rounded-full bg-x-blue" />
          </span>
          <span className="pt-1">Replies</span>
          <span className="pt-1">Highlights</span>
          <span className="pt-1">Media</span>
        </div>
        <GridPosts who={who}>
          <ThisPost>
            <p className="flex items-center gap-1.5 pt-2 pl-10 text-phone-sm font-semibold text-muted">
              <Pin size={11} aria-hidden="true" /> Pinned
            </p>
            <div className="-mt-2">
              <XRow who={who}>
                <XText text={text} big={false} />
                {format === "poll" ? (
                  poll && (
                    <PollBox poll={poll} question={text} footer={pollFooter("x", poll)} style="x" />
                  )
                ) : format === "link" ? (
                  <div className="mt-2">
                    <LinkCard link={link} style="x" />
                  </div>
                ) : (
                  <XMedia media={media} />
                )}
              </XRow>
            </div>
          </ThisPost>
        </GridPosts>
      </NoPins>
    </PhoneFrame>
  );
}
