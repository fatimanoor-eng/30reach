// Brand in action (18c; 18i row, 4 Dec 2026). Real posts: the client's own recent posts (pulled as "You" on
// Refresh), best first, plus approved / posted Studio posts. Neither yet: a calm empty state.
import { Link } from "react-router";
import { BlipIdle } from "../../components/blip/BlipPoses";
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
import { Tile as TileBox } from "./BrandTile";

type Tile = InActionTile<OverviewPost, VisualRow>;

/** 18i (4 Dec): one row of the brand's real posts, best first (scrolls sideways on phones). */
export function BrandInAction({ brandName }: { brandName: string }) {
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
  // Archived Studio posts (4 Dec) leave the lists, this one too.
  const made = (studio.data ?? []).filter((v) => !v.archived_at);
  const tiles = inActionTiles(own, made, 5);
  const thumbs = useThumbnails(
    tiles.flatMap((t) =>
      t.kind === "own" && t.post.thumbnail_path ? [t.post.thumbnail_path] : [],
    ),
  );
  const loading =
    pulls.isPending || (!!latest && posts.isPending) || brands.isPending || studio.isPending;
  const box =
    "relative block aspect-[4/5] w-40 shrink-0 snap-start overflow-hidden rounded-control border border-line md:w-auto";

  const tile = (t: Tile) => {
    if (t.kind === "studio")
      return (
        <Link
          key={t.row.id}
          to={path(`/studio/${t.row.id}`)}
          aria-label={`Studio post: ${t.row.title} (${t.row.status === "posted" ? "posted" : "approved"})`}
          className={box}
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
        className={`${box} bg-soft`}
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

  const row =
    "relative -mx-5 flex snap-x [scrollbar-width:none] gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:grid md:grid-cols-5 md:overflow-visible md:px-0";
  return (
    <TileBox label="Brand in action" className="md:col-span-2">
      {loading ? (
        <div aria-busy="true" aria-label="Loading posts" className={row}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Bone key={i} className="aspect-[4/5] w-40 shrink-0 md:w-auto" />
          ))}
        </div>
      ) : tiles.length === 0 ? (
        <div className="flex items-center gap-3 rounded-control bg-soft/60 px-4 py-6">
          <BlipIdle still className="h-auto w-8 shrink-0" />
          <p className="text-body-sm text-muted">
            {brandName}’s own posts show here after a Refresh, and Studio posts once they’re
            approved.
          </p>
        </div>
      ) : (
        <div className={row}>{tiles.map(tile)}</div>
      )}
    </TileBox>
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
