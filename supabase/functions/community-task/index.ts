// community-task — ONE page call for one Find posts task (Slice 19c).
//
// POST { taskId } → { taskId, status: "done" | "failed", found, newPosts, credits, errorCode }
// Every task is one page (one term, or one X search for several terms), so it finishes in one call.
// Errors the browser may retry: 429 { error: "rate_limited", retryAfter } · 502 firecrawl_unavailable ·
// 500 save_failed · 409 busy (another tab holds the task).
//
// Safety, as pull-task: the task is leased so two tabs can't fetch it twice; the run's credits_budget is
// checked before the call; a subreddit that doesn't exist costs 0 and marks its term not_found.
// Saving: a post seen before keeps its status, draft and first run; only its counts, last_seen_at and
// found_via change. Posts removed by the keep rules (community_seen) don't come back.

import {
  communityRequest,
  communityThumbPath,
  type CommunityPlatform,
  type FoundPost,
  foundVia,
  mergeFoundVia,
  PAGE_COST,
  pageNote,
  parseCommunityPage,
  retryRequest,
  type TaskTerm,
} from "../_shared/community-logic.ts";
import { THUMB_DOWNLOAD_MAX, thumbPlan } from "../_shared/thumb-logic.ts";
import { shrinkSafely } from "../_shared/thumb-safe.ts";
import {
  FirecrawlHttpError,
  FirecrawlRateLimited,
  json,
  readJson,
  recordUsage,
  requireTeam,
  scrapeCommunity,
  type SupabaseClient,
  userIdOf,
  withSupabase,
} from "../_shared/server.ts";

const LEASE_MS = 150_000; // ≥ the function's wall-clock limit

type TaskRow = {
  id: number;
  run_id: string;
  platform: CommunityPlatform;
  terms: TaskTerm[];
  status: string;
  error: string | null;
  credits: number;
  found: number;
};

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const { taskId } = await readJson(req);
    if (typeof taskId !== "number" || !Number.isInteger(taskId))
      return json({ error: "task_required" }, 400);
    const admin = ctx.supabaseAdmin;

    // ── claim the task (only one caller at a time)
    const now = new Date();
    const { data: claimed } = await admin
      .from("community_tasks")
      .update({ status: "running", lease_until: new Date(now.getTime() + LEASE_MS).toISOString() })
      .eq("id", taskId)
      .in("status", ["todo", "running"])
      .or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`)
      .select("id, run_id, platform, terms, status, error, credits, found")
      .maybeSingle();
    if (!claimed) {
      const { data: current } = await admin
        .from("community_tasks")
        .select("id, run_id, platform, terms, status, error, credits, found")
        .eq("id", taskId)
        .maybeSingle();
      if (!current) return json({ error: "task_not_found" }, 404);
      if (current.status === "done" || current.status === "failed")
        return json(summary(current as TaskRow, 0));
      return json({ error: "busy" }, 409);
    }
    const task = claimed as TaskRow;
    const finish = async (patch: Record<string, unknown>, newPosts = 0) => {
      const { data } = await admin
        .from("community_tasks")
        .update({ ...patch, lease_until: null })
        .eq("id", task.id)
        .select("id, run_id, platform, terms, status, error, credits, found")
        .single();
      return json(summary((data ?? task) as TaskRow, newPosts));
    };
    const release = () =>
      admin.from("community_tasks").update({ lease_until: null }).eq("id", task.id);

    const { data: run } = await admin
      .from("community_runs")
      .select("id, client_id, status, credits_budget, clients(name)")
      .eq("id", task.run_id)
      .single();
    if (!run || run.status !== "running") {
      await release();
      return json({ error: "run_not_running" }, 409);
    }

    // ── budget for the whole run (never overspend)
    const { data: spentRows } = await admin
      .from("community_tasks")
      .select("credits")
      .eq("run_id", run.id);
    const spent = (spentRows ?? []).reduce((sum, r) => sum + (r.credits ?? 0), 0);
    if (run.credits_budget - spent < PAGE_COST[task.platform]) {
      return finish({ status: "failed", error: "budget" });
    }

    // ── one page from Firecrawl; a page that comes back empty and free gets one more try (9 Dec fix)
    let page: ReturnType<typeof parseCommunityPage>;
    let creditsCost: number;
    try {
      page = parseCommunityPage(task.platform, await scrapeCommunity(communityRequest(task)));
      if (page.kind === "ok" && page.listed === 0 && page.creditsCost === 0) {
        console.error(`community-task: empty ${task.platform} page, trying once more`);
        await new Promise((r) => setTimeout(r, 1500));
        page = parseCommunityPage(task.platform, await scrapeCommunity(retryRequest(task)));
      }
      creditsCost = page.creditsCost;
    } catch (err) {
      await release(); // retryable: the browser can call again
      if (err instanceof FirecrawlRateLimited) {
        console.error(
          `community-task: rate limited (429, retry-after ${err.retryAfter ?? "none"})`,
        );
        return json({ error: "rate_limited", retryable: true, retryAfter: err.retryAfter }, 429);
      }
      const status = err instanceof FirecrawlHttpError ? err.status : 0;
      console.error(`community-task: Firecrawl failed (${status || (err as Error).name})`);
      return json(
        { error: "firecrawl_unavailable", retryable: true, upstream: status || null },
        502,
      );
    }

    await recordUsage(admin, {
      kind: "community",
      clientId: run.client_id,
      clientName: (run as { clients?: { name?: string } | null }).clients?.name ?? null,
      credits: creditsCost,
      fn: "community-task",
      refId: run.id,
      actor: userIdOf(ctx),
    });
    const credits = task.credits + creditsCost;
    const termIds = task.terms.map((t) => t.id);

    if (page.kind === "error") {
      if (page.code === "not_found") {
        await admin.from("watch_terms").update({ status: "not_found" }).in("id", termIds);
      }
      return finish({ status: "failed", error: page.code.slice(0, 200), credits });
    }

    let saved: { newPosts: number };
    try {
      saved = await savePosts(admin, run.client_id, run.id, task, page.posts);
    } catch (err) {
      // Credits for this page are recorded so the budget stays honest; the page can be retried.
      await admin.from("community_tasks").update({ credits, lease_until: null }).eq("id", task.id);
      console.error(`community-task: ${(err as Error).message}`);
      return json({ error: "save_failed", retryable: true }, 500);
    }

    await admin
      .from("watch_terms")
      .update({
        status: "ok",
        ...(page.posts.length ? { last_found_at: new Date().toISOString() } : {}),
      })
      .in("id", termIds);
    // Nothing found isn't a failure, but the toast says why ("r/name: nothing from the last 7 days").
    return finish(
      { status: "done", error: pageNote(page), credits, found: page.posts.length },
      saved.newPosts,
    );
  }),
};

function summary(t: TaskRow, newPosts: number) {
  return {
    taskId: t.id,
    status: t.status,
    found: t.found,
    newPosts,
    credits: t.credits,
    errorCode: t.error,
  };
}

/**
 * New posts are inserted (status new, this run); posts found before only get fresh counts and the term in
 * found_via. Posts the keep rules removed (community_seen) are skipped. Thumbnails are copied for new posts.
 */
async function savePosts(
  admin: SupabaseClient,
  clientId: string,
  runId: string,
  task: TaskRow,
  posts: FoundPost[],
): Promise<{ newPosts: number }> {
  if (posts.length === 0) return { newPosts: 0 };
  const ids = posts.map((p) => p.external_id);
  const [{ data: seen, error: seenError }, { data: known, error: knownError }] = await Promise.all([
    admin
      .from("community_seen")
      .select("external_id")
      .eq("client_id", clientId)
      .eq("platform", task.platform)
      .in("external_id", ids),
    admin
      .from("community_posts")
      .select("id, external_id, found_via, thumb_path")
      .eq("client_id", clientId)
      .eq("platform", task.platform)
      .in("external_id", ids),
  ]);
  if (seenError || knownError) throw new Error("community lookup failed");
  const gone = new Set((seen ?? []).map((s) => s.external_id));
  const byId = new Map((known ?? []).map((k) => [k.external_id as string, k]));
  const nowIso = new Date().toISOString();

  const fresh = posts.filter((p) => !gone.has(p.external_id) && !byId.has(p.external_id));
  // A post found before without a thumbnail (download failed, or too big before 9 Dec) gets one now.
  const missingThumb = new Map(
    posts
      .filter(
        (p) => p.thumb_source && byId.get(p.external_id) && !byId.get(p.external_id)!.thumb_path,
      )
      .map((p) => [p.external_id, byId.get(p.external_id)!.id as string]),
  );
  for (const p of posts) {
    const k = byId.get(p.external_id);
    if (!k) continue;
    const { error } = await admin
      .from("community_posts")
      .update({
        likes: p.likes,
        comments: p.comments,
        last_seen_at: nowIso,
        found_via: mergeFoundVia(k.found_via as string[] | null, foundVia(task.terms, p)),
      })
      .eq("id", k.id);
    if (error) throw new Error(`community post update failed (${error.code})`);
  }
  if (fresh.length === 0) {
    await copyThumbnails(admin, clientId, posts, missingThumb);
    return { newPosts: 0 };
  }

  // ignoreDuplicates: a retried page (or a post found by two terms at once) never resets a post.
  const { data: inserted, error } = await admin
    .from("community_posts")
    .upsert(
      fresh.map((p) => ({
        client_id: clientId,
        platform: task.platform,
        external_id: p.external_id,
        url: p.url,
        author: p.author,
        author_name: p.author_name,
        community: p.community,
        title: p.title,
        body: p.body,
        likes: p.likes,
        comments: p.comments,
        posted_at: p.posted_at,
        found_via: foundVia(task.terms, p),
        first_run_id: runId,
      })),
      { onConflict: "client_id,platform,external_id", ignoreDuplicates: true },
    )
    .select("id, external_id");
  if (error) throw new Error(`community posts insert failed (${error.code})`);
  const saved = new Map((inserted ?? []).map((r) => [r.external_id as string, r.id as string]));
  await copyThumbnails(admin, clientId, posts, new Map([...missingThumb, ...saved]));
  return { newPosts: saved.size };
}

/**
 * Download each thumbnail before the link expires (4 at a time). JPEG / WebP under the bucket limit is stored
 * as it came; bigger photos and PNGs are shrunk to a 480 px JPEG first (Instagram sends 1080 px photos, often
 * over 300 KB: they used to be skipped). No thumbnail → the card shows the platform placeholder.
 */
async function copyThumbnails(
  admin: SupabaseClient,
  clientId: string,
  posts: FoundPost[],
  saved: Map<string, string>,
) {
  const jobs = posts.filter((p) => p.thumb_source && saved.has(p.external_id));
  let skipped = 0;
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(
      jobs.slice(i, i + 4).map(async (p) => {
        try {
          const res = await fetch(p.thumb_source!, { signal: AbortSignal.timeout(15_000) });
          const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
          const length = Number(res.headers.get("content-length") ?? 0);
          if (!res.ok || length > THUMB_DOWNLOAD_MAX) {
            await res.body?.cancel();
            skipped++;
            return;
          }
          let bytes: Uint8Array = new Uint8Array(await res.arrayBuffer());
          let contentType = type;
          const plan = thumbPlan(type, bytes.byteLength);
          if (plan === "skip") return void skipped++;
          if (plan === "shrink") {
            const small = await shrinkSafely(bytes);
            if (!small || thumbPlan("image/jpeg", small.byteLength) !== "store")
              return void skipped++;
            bytes = small;
            contentType = "image/jpeg";
          }
          const postId = saved.get(p.external_id)!;
          const path = communityThumbPath(clientId, postId, contentType);
          const { error } = await admin.storage
            .from("post-thumbs")
            .upload(path, bytes, { contentType, upsert: true });
          if (error) return void skipped++;
          await admin.from("community_posts").update({ thumb_path: path }).eq("id", postId);
        } catch {
          skipped++;
        }
      }),
    );
  }
  if (skipped) console.error(`community-task: ${skipped} of ${jobs.length} thumbnails not saved`);
}
