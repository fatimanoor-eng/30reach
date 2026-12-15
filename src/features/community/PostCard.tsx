import { Check, ExternalLink, Heart, MessageSquare, Star } from "lucide-react";
import { useState } from "react";
import { Chip } from "../../components/Chip";
import { MoreMenu } from "../../components/MoreMenu";
import { formatCompact } from "../../lib/format";
import {
  authorLine,
  type CommunityPost,
  type CommunityStatus,
  foundViaLine,
  statusMenu,
  postAge,
  postText,
} from "./community-feed";
import { COMMUNITY_PLATFORM_NAME } from "./community-rules";
import { COMMUNITY_ICON } from "./WatchlistSetup";

/** Instagram and TikTok posts are pictures/videos: no saved thumbnail → the platform icon on a soft block. */
const HAS_MEDIA = new Set(["instagram", "tiktok"]);

/** Status pill: New (flash) · ✓ Commented by Fatima (fresh) · Skipped. */
export function StatusPill({ post, byName }: { post: CommunityPost; byName: string | null }) {
  if (post.status === "new") return <Chip tone="flash">New</Chip>;
  if (post.status === "skipped") return <Chip>Skipped</Chip>;
  return (
    <Chip tone="ok" className="gap-1">
      <Check size={12} aria-hidden="true" />
      {byName ? `Commented by ${byName}` : "Commented"}
    </Chip>
  );
}

/**
 * The post's picture (Instagram, TikTok). None saved, or it doesn't load: the platform's icon on the soft
 * block, so a card never shows an empty grey box or a broken image.
 */
function Thumb({ url, platform }: { url?: string; platform: CommunityPost["platform"] }) {
  const [failed, setFailed] = useState<string | null>(null);
  const Icon = COMMUNITY_ICON[platform];
  if (url && failed !== url)
    return (
      <img
        src={url}
        alt=""
        onError={() => setFailed(url)}
        className="hidden h-27.5 w-22 shrink-0 rounded-tile object-cover sm:block"
      />
    );
  return (
    <div
      aria-hidden="true"
      className="hidden h-27.5 w-22 shrink-0 items-center justify-center rounded-tile bg-soft text-muted sm:flex"
    >
      <Icon size={22} />
    </div>
  );
}

/**
 * One post in the feed (21a / M21): thumbnail (Instagram, TikTok), platform + author + age, status pill,
 * the text, likes · comments · Found via, Open post and ⋯. The whole card opens the post (panel on desktop,
 * drawer on tablet, bottom sheet on phones); the buttons inside keep their own action.
 */
export function PostCard({
  post: p,
  thumbUrl,
  selected,
  byName,
  onOpen,
  onStatus,
  now,
}: {
  post: CommunityPost;
  thumbUrl?: string;
  selected: boolean;
  byName: string | null;
  onOpen: () => void;
  onStatus: (s: CommunityStatus) => void;
  now: Date;
}) {
  const Icon = COMMUNITY_ICON[p.platform];
  const platform = COMMUNITY_PLATFORM_NAME[p.platform];
  const media = HAS_MEDIA.has(p.platform);
  const age = postAge(p.posted_at, now);
  const text = postText(p);
  return (
    <article
      className={`relative flex gap-4 rounded-card border bg-surface p-4 md:p-4.5 ${
        selected ? "border-ink ring-1 ring-ink" : "border-line"
      }`}
    >
      {media && <Thumb url={thumbUrl} platform={p.platform} />}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <p className="flex min-w-0 items-center gap-2 text-body-sm">
            <Icon size={16} className="shrink-0" />
            <span className="sr-only">{platform}:</span>
            <span className="truncate font-medium">{authorLine(p)}</span>
            {age && <span className="shrink-0 text-small text-muted">· {age}</span>}
          </p>
          <span className="flex shrink-0 items-center gap-1.5">
            {p.status === "commented" && p.highlight && (
              <Star
                size={16}
                className="fill-flash text-ink"
                role="img"
                aria-label="Highlight in this week’s report"
              />
            )}
            <StatusPill post={p} byName={byName} />
          </span>
        </div>
        {/* The card's main button: its ::after covers the card, so a tap anywhere opens the post. */}
        <button
          type="button"
          onClick={onOpen}
          aria-expanded={selected || undefined}
          className="text-left text-body after:absolute after:inset-0 after:rounded-card after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ink"
        >
          <span className="line-clamp-3 break-words">{text || "(No text)"}</span>
        </button>
        <div className="mt-1 flex items-center justify-between gap-3">
          <p className="flex min-w-0 items-center gap-3 text-small text-muted">
            {p.likes !== null && (
              <span className="inline-flex shrink-0 items-center gap-1 font-mono">
                <Heart size={14} aria-hidden="true" />
                <span className="sr-only">Likes</span>
                {formatCompact(p.likes)}
              </span>
            )}
            {p.comments !== null && (
              <span className="inline-flex shrink-0 items-center gap-1 font-mono">
                <MessageSquare size={14} aria-hidden="true" />
                <span className="sr-only">Comments</span>
                {formatCompact(p.comments)}
              </span>
            )}
            <span className="truncate">{foundViaLine(p.found_via)}</span>
          </p>
          <div className="relative z-10 flex shrink-0 items-center gap-2">
            <a
              href={p.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open post on ${platform}`}
              title="Open post"
              className="inline-flex size-11 items-center justify-center rounded-control border border-line bg-surface text-ink hover:bg-soft md:size-9"
            >
              <ExternalLink size={16} aria-hidden="true" />
            </a>
            <MoreMenu label="More for this post" items={statusMenu(p.status, onStatus)} />
          </div>
        </div>
      </div>
    </article>
  );
}
