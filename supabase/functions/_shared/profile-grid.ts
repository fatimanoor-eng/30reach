// Review v2, Round F (15 Dec 2026): the real profile grid (docs/REVIEW_V2_PLAN.md › Round F, Figma 23c 7972:2).
// Plain TypeScript with no imports, so the browser (src/features/review) and review-public use this same file.
//
// A profile screen shows, newest first: this post (outlined), the client's real latest posts (the newest done pull
// of its own accounts: the competitors.is_self row, already pulled on every Refresh; no new credits) and posts
// already approved in Review for the same client and platform.
// The switch above it:
//   "On 28 Dec"   the grid on the day this post goes live: Review posts approved and going live before it, this
//                 post on top.
//   "After all 4" after every post on this link has gone live (whatever their status), this post where it falls.
// Grey placeholder tiles only when nothing real exists (no pulled posts and nothing approved); never made-up numbers.

export const GRID_SIZE = 12;
/** Approved Review posts the server sends at most (the browser cuts to GRID_SIZE after merging). */
export const APPROVED_CAP = 24;

// ───────────────────────────────────────────── What the server picks

/** A row of `posts` from the client's own (is_self) accounts. */
export type SelfPostRow = {
  id: string;
  external_id: string;
  posted_at: string | null;
  caption: string | null;
  format: string | null;
  thumbnail_path: string | null;
};

const time = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? null : t;
};

/** Newest first, no post twice (the same external id), at most `cap`. Undated posts go last. */
export function pickSelfPosts<R extends SelfPostRow>(rows: readonly R[], cap = GRID_SIZE): R[] {
  const seen = new Set<string>();
  const out: R[] = [];
  const sorted = [...rows].sort(
    (a, b) => (time(b.posted_at) ?? -Infinity) - (time(a.posted_at) ?? -Infinity),
  );
  for (const r of sorted) {
    if (seen.has(r.external_id)) continue;
    seen.add(r.external_id);
    out.push(r);
    if (out.length >= cap) break;
  }
  return out;
}

/** The pull a grid comes from. A platform carried over from an earlier pull keeps that pull's date. */
export type GridPull = {
  started_at: string;
  finished_at: string | null;
  carried: Record<string, string> | null;
};

export function pulledAtFor(pull: GridPull, platform: string): string {
  return pull.carried?.[platform] ?? pull.finished_at ?? pull.started_at;
}

/** One platform's version of a Review post, with what the grid needs from the post. */
export type ApprovedRow = {
  post_id: string;
  link_id: string | null;
  kind: string | null;
  platform: string;
  status: string;
  goes_live_at: string | null;
};

/**
 * Review posts for the grid: approved on this platform, real posts (not profile setup items) with a go-live date,
 * not on `excludeLink` (the page adds that link's posts itself, with their live status), and going live after the
 * pull (anything earlier is already in the pulled posts). Newest first, at most `cap`.
 */
export function pickApproved<R extends ApprovedRow>(
  rows: readonly R[],
  o: { platform: string; excludeLink?: string | null; pulledAt?: string | null; cap?: number },
): R[] {
  const after = time(o.pulledAt);
  return rows
    .filter(
      (r) =>
        r.platform === o.platform &&
        r.status === "approved" &&
        (r.kind ?? "post") === "post" &&
        time(r.goes_live_at) !== null &&
        (!o.excludeLink || r.link_id !== o.excludeLink) &&
        (after === null || time(r.goes_live_at)! > after),
    )
    .sort((a, b) => time(b.goes_live_at)! - time(a.goes_live_at)!)
    .slice(0, o.cap ?? APPROVED_CAP);
}

// ───────────────────────────────────────────── The grid the page shows

export type GridMode = "on" | "after";
export type GridSource = "this" | "link" | "approved" | "real";

export type GridItem<M> = {
  key: string;
  date: string | null;
  media: M | null;
  caption: string;
  source: GridSource;
};

/** Ties: this post, then this link's posts, then approved ones, then pulled ones. */
const RANK: Record<GridSource, number> = { this: 0, link: 1, approved: 2, real: 3 };

function newestFirst<M>(a: GridItem<M>, b: GridItem<M>) {
  const ta = time(a.date) ?? -Infinity;
  const tb = time(b.date) ?? -Infinity;
  if (ta !== tb) return tb - ta;
  if (RANK[a.source] !== RANK[b.source]) return RANK[a.source] - RANK[b.source];
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

export type GridInput<M> = {
  /** This post (its date: when it goes live; null = not set yet, read as now). */
  current: Omit<GridItem<M>, "source">;
  /** The link's other posts on this platform, with whether this platform's version is approved. */
  link: readonly (Omit<GridItem<M>, "source"> & { approved: boolean })[];
  /** Approved Review posts from other links (pickApproved). */
  approved: readonly Omit<GridItem<M>, "source">[];
  /** The client's own pulled posts (pickSelfPosts). */
  real: readonly Omit<GridItem<M>, "source">[];
  mode: GridMode;
  now?: number;
  size?: number;
};

/**
 * The tiles, newest first, and how many grey tiles follow. "On": this post first, then what is live by its date.
 * "After": every post on the link too, and approved ones up to the link's last date. This post is always shown.
 */
export function profileGrid<M>(i: GridInput<M>): { items: GridItem<M>[]; fill: number } {
  const size = i.size ?? GRID_SIZE;
  const current: GridItem<M> = { ...i.current, source: "this" };
  const day = time(i.current.date) ?? i.now ?? Date.now();
  const linkDates = [
    day,
    ...i.link.map((p) => time(p.date)).filter((t): t is number => t !== null),
  ];
  const until = i.mode === "on" ? day : Math.max(...linkDates);
  const before = (date: string | null, inclusive: boolean) => {
    const t = time(date);
    return t !== null && (inclusive ? t <= until : t < until);
  };

  const link = i.link
    .filter((p) => (i.mode === "on" ? p.approved && before(p.date, false) : true))
    .map((p) => ({
      key: p.key,
      date: p.date,
      media: p.media,
      caption: p.caption,
      source: "link" as const,
    }));
  const approved = i.approved
    .filter((p) => before(p.date, i.mode === "after"))
    .map((p) => ({ ...p, source: "approved" as const }));
  const real = i.real.map((p) => ({ ...p, source: "real" as const }));

  const seen = new Set<string>([current.key]);
  const rest: GridItem<M>[] = [];
  for (const item of [...link, ...approved, ...real].sort(newestFirst)) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    rest.push(item);
  }

  let items: GridItem<M>[];
  if (i.mode === "on") items = [current, ...rest.slice(0, size - 1)];
  else {
    const all = [current, ...rest].sort(newestFirst);
    const at = all.indexOf(current);
    items = at < size ? all.slice(0, size) : [...all.slice(0, size - 1), current];
  }
  // Grey only while the grid shows nothing that is (or will be) really on the account.
  // ("On": the link's posts shown are approved ones.)
  const nothingReal = !items.some(
    (t) =>
      t.source === "real" || t.source === "approved" || (i.mode === "on" && t.source === "link"),
  );
  return { items, fill: nothingReal ? Math.max(0, size - items.length) : 0 };
}

// ───────────────────────────────────────────── Loading it (review-public with the service role, the team with RLS)

/** The few query-builder calls the loader uses (supabase-js has them all). */
export interface GridQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns: string): GridQuery;
  eq(column: string, value: unknown): GridQuery;
  in(column: string, values: readonly unknown[]): GridQuery;
  order(column: string, o?: { ascending?: boolean; nullsFirst?: boolean }): GridQuery;
  limit(n: number): GridQuery;
}
export type GridDb = { from(table: string): GridQuery };
/** Signed URLs for paths in a bucket (path → URL). */
export type GridSign = (bucket: string, paths: string[]) => Promise<Map<string, string>>;

export type GridMedia = {
  key: string;
  type: "image" | "video" | "pdf";
  url: string | null;
  width: number | null;
  height: number | null;
  pages?: number | null;
};
export type GridTileData = {
  key: string;
  date: string | null;
  caption: string;
  format: string | null;
  media: GridMedia | null;
};
export type GridData = {
  /** When the client's own posts were pulled (null: never). */
  pulled_at: string | null;
  /** Followers at that pull (null: not read). */
  followers: number | null;
  real: GridTileData[];
  approved: GridTileData[];
};

type Stored = {
  path: string;
  type: "image" | "video" | "pdf";
  width?: number | null;
  height?: number | null;
  pages?: number | null;
};
type VersionJoin = {
  platform: string;
  status: string;
  format: string | null;
  caption: string | null;
  media: Stored[] | null;
  post: {
    id: string;
    review_link_id: string | null;
    kind: string | null;
    goes_live_at: string | null;
    caption: string;
    media: Stored[];
  } | null;
};

const rows = <T>(r: { data: unknown; error: unknown }, what: string): T[] => {
  if (r.error) throw new Error(what);
  return (r.data ?? []) as T[];
};

/**
 * One platform's grid data for a client: its own pulled posts (only the competitors.is_self row of `clientId`, the
 * newest done or partial pull) and its approved Review posts (only `clientId`'s, not on `excludeLink`). Every query
 * is filtered by `clientId`, so another client's data never comes back, even with the service role.
 */
export async function loadGridData(
  db: GridDb,
  sign: GridSign,
  o: { clientId: string; platform: string; excludeLink: string | null },
): Promise<GridData> {
  const [selfRows, pullRows, versionRows] = await Promise.all([
    db.from("competitors").select("id").eq("client_id", o.clientId).eq("is_self", true).limit(1),
    db
      .from("pulls")
      .select("id, started_at, finished_at, carried")
      .eq("client_id", o.clientId)
      .in("status", ["done", "partial"])
      .order("started_at", { ascending: false })
      .limit(1),
    db
      .from("review_versions")
      .select(
        "platform, status, format, caption, media, post:review_posts!inner(id, review_link_id, kind, goes_live_at, caption, media)",
      )
      .eq("client_id", o.clientId)
      .eq("platform", o.platform)
      .eq("status", "approved")
      .limit(200),
  ]);
  const me = rows<{ id: string }>(selfRows, "self")[0];
  const pull = rows<GridPull & { id: string }>(pullRows, "pull")[0];
  const pulledAt = me && pull ? pulledAtFor(pull, o.platform) : null;

  let real: (SelfPostRow & { posted_at: string | null })[] = [];
  let followers: number | null = null;
  if (me && pull) {
    const [posts, tasks] = await Promise.all([
      db
        .from("posts")
        .select("id, external_id, posted_at, caption, format, thumbnail_path")
        .eq("client_id", o.clientId)
        .eq("pull_id", pull.id)
        .eq("competitor_id", me.id)
        .eq("platform", o.platform)
        .eq("hidden", false)
        .order("posted_at", { ascending: false, nullsFirst: false })
        .limit(GRID_SIZE * 2),
      db
        .from("pull_tasks")
        .select("followers")
        .eq("pull_id", pull.id)
        .eq("competitor_id", me.id)
        .eq("platform", o.platform)
        .limit(1),
    ]);
    real = pickSelfPosts(rows<SelfPostRow>(posts, "posts"));
    followers = rows<{ followers: number | null }>(tasks, "tasks")[0]?.followers ?? null;
  }

  const versions = rows<VersionJoin>(versionRows, "versions").filter((v) => v.post);
  const approved = pickApproved(
    versions.map((v) => ({
      v,
      post_id: v.post!.id,
      link_id: v.post!.review_link_id,
      kind: v.post!.kind,
      platform: v.platform,
      status: v.status,
      goes_live_at: v.post!.goes_live_at,
    })),
    { platform: o.platform, excludeLink: o.excludeLink, pulledAt },
  );
  const cover = (r: (typeof approved)[number]) => (r.v.media ?? r.v.post!.media)[0] ?? null;

  const [thumbs, covers] = await Promise.all([
    sign(
      "post-thumbs",
      real.flatMap((p) => (p.thumbnail_path ? [p.thumbnail_path] : [])),
    ),
    sign(
      "review-media",
      approved.flatMap((r) => (cover(r) ? [cover(r)!.path] : [])),
    ),
  ]);

  return {
    pulled_at: pulledAt,
    followers,
    real: real.map((p) => ({
      key: `real:${p.id}`,
      date: p.posted_at,
      caption: p.caption ?? "",
      format: p.format,
      media: p.thumbnail_path
        ? {
            key: `real:${p.id}`,
            type: "image",
            url: thumbs.get(p.thumbnail_path) ?? null,
            width: null,
            height: null,
          }
        : null,
    })),
    approved: approved.map((r) => {
      const m = cover(r);
      return {
        key: r.post_id,
        date: r.goes_live_at,
        caption: r.v.caption ?? r.v.post!.caption,
        format: r.v.format,
        media: m
          ? {
              key: r.post_id,
              type: m.type,
              url: covers.get(m.path) ?? null,
              width: m.width ?? null,
              height: m.height ?? null,
              ...(m.type === "pdf" ? { pages: m.pages ?? null } : {}),
            }
          : null,
      };
    }),
  };
}
