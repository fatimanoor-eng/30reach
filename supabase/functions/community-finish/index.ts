// community-finish — closes a Find posts run (Slice 19c): done / partial / failed, counts, fresh credits.
//
// POST { runId } → { status, found, newPosts, creditsUsed, credits, problems: [{ term, platform, code }],
//                     notes: [{ term, platform, code: "empty" | "none_recent" }], finishedAt }
// notes (9 Dec): searches that worked but found nothing, so the toast can say why.
// → 409 { error: "tasks_pending", pending } while tasks are still todo or running.
// Calling it again on a finished run just returns the summary (safe to retry).

import { NOTE_CODES, runStatus, type TaskTerm, termLabel } from "../_shared/community-logic.ts";
import {
  fetchCreditUsage,
  json,
  readJson,
  requireTeam,
  saveCreditsCache,
  withSupabase,
} from "../_shared/server.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const { runId } = await readJson(req);
    if (typeof runId !== "string") return json({ error: "run_required" }, 400);
    const admin = ctx.supabaseAdmin;

    const { data: run } = await admin
      .from("community_runs")
      .select("id, client_id, status, finished_at")
      .eq("id", runId)
      .maybeSingle();
    if (!run) return json({ error: "run_not_found" }, 404);

    const { data: tasks } = await admin
      .from("community_tasks")
      .select("status, platform, terms, credits, found, error")
      .eq("run_id", run.id);
    const all = tasks ?? [];
    const pending = all.filter((t) => t.status === "todo" || t.status === "running").length;
    if (run.status === "running" && pending > 0)
      return json({ error: "tasks_pending", pending }, 409);

    const status = run.status === "running" ? runStatus(all.map((t) => t.status)) : run.status;
    const creditsUsed = all.reduce((sum, t) => sum + (t.credits ?? 0), 0);
    const found = all.reduce((sum, t) => sum + (t.found ?? 0), 0);
    const problems = all
      .filter((t) => t.status === "failed")
      .flatMap((t) =>
        (t.terms as TaskTerm[]).map((term) => ({
          term: termLabel(term),
          platform: t.platform,
          code: t.error ?? "failed",
        })),
      );
    // Searches that worked but found nothing, and why (not problems: the run still counts as done).
    const notes = all
      .filter(
        (t) => t.status === "done" && (NOTE_CODES as readonly string[]).includes(t.error ?? ""),
      )
      .flatMap((t) =>
        (t.terms as TaskTerm[]).map((term) => ({
          term: termLabel(term),
          platform: t.platform,
          code: t.error as string,
        })),
      );
    const { count: newPosts } = await admin
      .from("community_posts")
      .select("id", { count: "exact", head: true })
      .eq("first_run_id", run.id);

    let finishedAt = run.finished_at as string | null;
    if (run.status === "running") {
      finishedAt = new Date().toISOString();
      const { error } = await admin
        .from("community_runs")
        .update({
          status,
          credits_used: creditsUsed,
          found,
          new_posts: newPosts ?? 0,
          problems: problems.slice(0, 40),
          finished_at: finishedAt,
        })
        .eq("id", run.id)
        .eq("status", "running");
      if (error) return json({ error: "db_error" }, 500);
    }

    const credits = await fetchCreditUsage();
    if (credits) await saveCreditsCache(admin, credits);

    return json({
      status,
      found,
      newPosts: newPosts ?? 0,
      creditsUsed,
      credits,
      problems,
      notes,
      finishedAt,
    });
  }),
};
