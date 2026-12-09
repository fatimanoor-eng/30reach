// community-start — "Find posts" (Slice 19c, Figma 21a): cost first, then the run and its tasks.
//
// POST { clientId, preview?: boolean, platforms?: ("instagram" | "tiktok" | "reddit" | "x")[] }
// → { status: "preview" | "insufficient" | "started", estimate, terms, byPlatform, credits, lastRun,
//     runId?, taskIds?, tasks? }
//   estimate = the most this Find posts can spend on the platforms picked (none given = all): one page per
//   term (1 credit each on Instagram / TikTok / Reddit, 5 for each X search; every X term shares one search
//   unless the query gets too long). byPlatform = every watched platform with its terms and cost (the
//   dialog's rows, 9 Dec). tasks = [{ id, platform, terms: ["#tag", …] }] for the live checklist.
// → 400 { error: "no_terms" } nothing on the watchlist (terms a Find posts said don't exist are skipped)
// → 404 { error: "no_client" } · 409 { error: "client_archived" | "demo_client" }
// → 409 { status: "running", runId } a Find posts is already running for this client: the browser resumes it
// → 409 { status: "pull_running", clientName } a pull is running (any client): Firecrawl's free plan
//   rate-limits two jobs at once, same rule as pulls (17a)
// → 409 { status: "other_running", clientName } another client is finding posts
// → 502 { error: "credits_unavailable" } the live balance couldn't be read: never start blind
//
// Pulls only on a button press (rule 3). The keep rules (community_cleanup) run here, before a new run.

import {
  type CommunityPlatform,
  onPlatforms,
  parsePlatforms,
  planTasks,
  platformBreakdown,
  runBudget,
  termLabel,
  type TermKind,
} from "../_shared/community-logic.ts";
import {
  fetchCreditUsage,
  json,
  readJson,
  requireTeam,
  saveCreditsCache,
  type SupabaseClient,
  userIdOf,
  withSupabase,
} from "../_shared/server.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const body = await readJson(req);
    const clientId = typeof body.clientId === "string" ? body.clientId : null;
    if (!clientId) return json({ error: "client_required" }, 400);
    const admin = ctx.supabaseAdmin;

    const { data: client } = await admin
      .from("clients")
      .select("archived_at, is_demo")
      .eq("id", clientId)
      .maybeSingle();
    if (!client) return json({ error: "no_client" }, 404);
    if (client.archived_at) return json({ error: "client_archived" }, 409);
    if (client.is_demo) return json({ error: "demo_client" }, 409);

    const conflict = await runningConflict(admin, clientId);
    if (conflict) return json(conflict, 409);

    const { data: rows, error: termsError } = await admin
      .from("watch_terms")
      .select("id, platform, kind, term, sort")
      .eq("client_id", clientId)
      .neq("status", "not_found")
      .order("created_at");
    if (termsError) return json({ error: "db_error" }, 500);
    const allTerms = (rows ?? []).map((r) => ({
      id: r.id as string,
      platform: r.platform as CommunityPlatform,
      kind: r.kind as TermKind,
      term: r.term as string,
      sort: r.sort === "top" ? ("top" as const) : ("newest" as const),
    }));
    if (allTerms.length === 0) return json({ error: "no_terms" }, 400);
    const terms = onPlatforms(allTerms, parsePlatforms(body.platforms));
    if (terms.length === 0) return json({ error: "no_platforms" }, 400);

    const tasks = planTasks(terms);
    const estimate = runBudget(tasks);

    const { data: last } = await admin
      .from("community_runs")
      .select("started_at, credits_used, found, new_posts")
      .eq("client_id", clientId)
      .neq("status", "running")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const credits = await fetchCreditUsage();
    if (!credits) return json({ error: "credits_unavailable" }, 502);
    await saveCreditsCache(admin, credits);

    const summary = {
      estimate,
      terms: terms.length,
      byPlatform: platformBreakdown(allTerms),
      credits,
      lastRun: last ?? null,
    };
    if (estimate > credits.remaining) return json({ status: "insufficient", ...summary });
    if (body.preview === true) return json({ status: "preview", ...summary });

    // Keep rules first (14 / 14 / 90 days), so the feed only holds what's still worth joining.
    const { data: gone, error: cleanupError } = await admin.rpc("community_cleanup", {
      p_client: clientId,
    });
    if (cleanupError) console.error(`community-start: cleanup failed (${cleanupError.code})`);
    const paths = ((gone ?? []) as unknown[]).filter((p): p is string => typeof p === "string");
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await admin.storage.from("post-thumbs").remove(paths.slice(i, i + 100));
      if (error) console.error("community-start: thumbnail cleanup failed");
    }

    const { data: run, error: runError } = await admin
      .from("community_runs")
      .insert({
        client_id: clientId,
        started_by: userIdOf(ctx),
        status: "running",
        credits_budget: estimate,
      })
      .select("id")
      .single();
    if (runError?.code === "23505") {
      // Raced another tab: follow that run.
      return json((await runningConflict(admin, clientId)) ?? { status: "running" }, 409);
    }
    if (runError || !run) return json({ error: "db_error" }, 500);

    const { data: taskRows, error: tasksError } = await admin
      .from("community_tasks")
      .insert(tasks.map((t) => ({ run_id: run.id, platform: t.platform, terms: t.terms })))
      .select("id")
      .order("id");
    if (tasksError) {
      await admin.from("community_runs").delete().eq("id", run.id);
      return json({ error: "db_error" }, 500);
    }

    const ids = (taskRows ?? []).map((t) => t.id as number);
    return json({
      status: "started",
      runId: run.id,
      taskIds: ids,
      // Same order as inserted (ids ascend with the insert order).
      tasks: tasks.map((t, i) => ({
        id: ids[i],
        platform: t.platform,
        terms: t.terms.map(termLabel),
      })),
      ...summary,
    });
  }),
};

/** One Firecrawl job at a time: this client's Find posts (resume it), a pull, or another client's run. */
async function runningConflict(admin: SupabaseClient, clientId: string) {
  const { data: runs } = await admin
    .from("community_runs")
    .select("id, client_id, clients(name)")
    .eq("status", "running");
  const mine = (runs ?? []).find((r) => r.client_id === clientId);
  if (mine) return { status: "running" as const, runId: mine.id as string };
  const { data: pull } = await admin
    .from("pulls")
    .select("id, clients(name)")
    .eq("status", "running")
    .limit(1)
    .maybeSingle();
  if (pull) return { status: "pull_running" as const, clientName: nameOf(pull) };
  const other = (runs ?? [])[0];
  if (other) return { status: "other_running" as const, clientName: nameOf(other) };
  return null;
}

const nameOf = (row: { clients?: unknown }) =>
  (row.clients as { name?: string } | null)?.name?.trim() || "Another client";
