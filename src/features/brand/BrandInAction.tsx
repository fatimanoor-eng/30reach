// Brand in action (18c; M26 compact). Live review test (3 Dec 2026): real posts instead of samples. The
// client's own recent posts (pulled as "You" on Refresh), best first, plus approved / posted Studio posts.
// Neither yet: a calm empty state. No Figma frame for the real-posts version yet (Figma catch-up).
import { Link } from "react-router";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { Card } from "../../components/Card";
import { Bone } from "../../components/Skeleton";
import { formatCompact } from "../../lib/format";
import { PLATFORM_NAME } from "../../lib/platforms";
import { useBrandsWithSelf } from "../../lib/useCompetitors";
import { useClient, useClientPath } from "../../lib/useClient";
import type { OverviewPost } from "../overview/metrics";
import { usePullPosts, useSavedPulls, useThumbnails } from "../overview/useOverviewData";
import { useClientPosts } from "../studio/review-api";
import type { VisualRow } from "../studio/studio-api";
import { VisualThumb } from "../studio/VisualThumb";
import { inActionTiles, type InActionTile } from "./brand-rules";

type Tile = InActionTile<OverviewPost, VisualRow>;

export function BrandInAction({
  brandName,
  compact = false,
}: {
  brandName: string;
  /** M26: two tiles. */
  compact?: boolean;
}) {
  const client = useClient();
  const clientId = client.data?.id;
  const path = useClientPath();
  const pulls = useSavedPulls();
  const latest = pulls.data?.latest?.id;
  const posts = usePullPosts(latest);
  const brands = useBrandsWithSelf();
  const self = brands.data?.find((c) => c.is_self);
  const studio = useClientPosts(clientId);
  const own = self ? (posts.data ?? []).filter((p) => p.competitor_id === self.id) : [];
  const tiles = inActionTiles(own, studio.data ?? [], compact ? 2 : 5);
  const thumbs = useThumbnails(
    tiles.flatMap((t) =>
      t.kind === "own" && t.post.thumbnail_path ? [t.post.thumbnail_path] : [],
    ),
  );
  const loading =
    pulls.isPending || (!!latest && posts.isPending) || brands.isPending || studio.isPending;

  const tile = (t: Tile, className: string) => {
    if (t.kind === "studio")
      return (
        <Link
          key={t.row.id}
          to={path(`/studio/${t.row.id}`)}
          aria-label={`Studio post: ${t.row.title} (${t.row.status === "posted" ? "posted" : "approved"})`}
          className={`relative block overflow-hidden ${className}`}
        >
          <VisualThumb spec={t.row.spec} className="size-full" />
          <Label>{t.row.status === "posted" ? "Studio · posted" : "Studio · approved"}</Label>
        </Link>
      );
    const p = t.post;
    const src = p.thumbnail_path ? thumbs.data?.get(p.thumbnail_path) : undefined;
    const likes = p.counts_hidden || p.likes == null ? null : `${formatCompact(p.likes)} likes`;
    return (
      <a
        key={p.id}
        href={p.url}
        target="_blank"
        rel="noreferrer"
        aria-label={`${brandName} on ${PLATFORM_NAME[p.platform]}${likes ? `, ${likes}` : ""} (opens the post)`}
        className={`relative block overflow-hidden bg-soft ${className}`}
      >
        {src ? (
          <img src={src} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          <span className="flex size-full items-center justify-center p-3 text-center text-small text-muted">
            {p.caption?.trim().slice(0, 80) || PLATFORM_NAME[p.platform]}
          </span>
        )}
        <Label>{[PLATFORM_NAME[p.platform], likes].filter(Boolean).join(" · ")}</Label>
      </a>
    );
  };

  const body = loading ? (
    <div aria-busy="true" aria-label="Loading posts" className="grid grid-cols-2 gap-2.5">
      <Bone className="col-span-2 aspect-[4/5] rounded-control" />
      {!compact && <Bone className="aspect-[4/5] rounded-control" />}
      {!compact && <Bone className="aspect-[4/5] rounded-control" />}
    </div>
  ) : tiles.length === 0 ? (
    <div className="flex flex-col items-center gap-2 rounded-control bg-soft/60 px-4 py-8 text-center">
      <BlipIdle still className="h-auto w-10" />
      <p className="text-body-sm font-medium">No posts to show yet</p>
      <p className="max-w-64 text-small text-muted">
        {brandName}’s own posts show here after a Refresh, and Studio posts once they’re approved.
      </p>
    </div>
  ) : compact ? (
    <div className="grid grid-cols-2 gap-2.5">
      {tiles.map((t) => tile(t, "aspect-[4/5] rounded-control border border-line"))}
    </div>
  ) : (
    <div className="flex flex-col gap-3">
      {tile(tiles[0], "aspect-[4/5] w-full rounded-control border border-line")}
      {tiles.length > 1 && (
        <div className="grid grid-cols-2 gap-3">
          {tiles.slice(1).map((t) => tile(t, "aspect-[4/5] rounded-control border border-line"))}
        </div>
      )}
    </div>
  );

  if (compact) return <Card title="Brand in action">{body}</Card>;
  return (
    <div className="flex flex-col gap-4">
      <Card title="Brand in action">
        <p className="-mt-3 mb-4 text-small text-muted">
          {brandName}’s best recent posts, and Studio posts once they’re approved.
        </p>
        {body}
      </Card>
      <div className="flex items-center gap-3 rounded-card bg-soft/60 px-5 py-4">
        <BlipIdle still className="h-auto w-7 shrink-0" />
        <p className="text-body-sm">I write in this voice and check these rules on every post.</p>
      </div>
    </div>
  );
}

/** The small mono tag on a tile ("INSTAGRAM · 1.2K LIKES"). */
function Label({ children }: { children: string }) {
  return (
    <span className="absolute bottom-2 left-2 max-w-[calc(100%-16px)] truncate rounded-full bg-ink/75 px-2 py-0.5 font-mono text-label text-white uppercase">
      {children}
    </span>
  );
}
