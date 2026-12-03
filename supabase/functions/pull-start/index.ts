// pull-start — estimate + live credits check; creates the pull and its tasks (Slice 5, screens 05 / 05f).
//
// POST { clientId, platforms?: Platform[] (instagram … youtube), preview?: boolean, days?: 30 | 90,
//        test?: { competitorId, platform } }   ← test mode: one brand × one platform, 2-page cap
//
// days (3 Dec): 30 by default; 90 only when picked in the Refresh picker (more pages, see pull-logic). A real
// pull's preview also answers `longer` = the 90-day estimate, so the picker shows the extra credits first.
//
// → { status: "preview" | "insufficient" | "started", estimate, credits, lastPullAt, brands,
//     youtubeLimitToday (18b: a YouTube task hit Google's daily limit today, Pacific), pullId? }
// → 404 { error: "no_client" } · 409 { error: "client_archived" } (Slice 17c: archived clients aren't pulled)
//   · 409 { error: "demo_client" } (Slice 17f: the Demo client's data is made up; pulls are off)
// → 409 { status: "running", pullId } if a pull is already running for this client;
//   409 { status: "other_running", clientName } if another client is pulling (one pull at a time, 17a).
//
// Only platforms the client tracks (Slice 17b: client_platforms on + supported); test pulls (dev page)
// aren't limited. Nothing tracked → 400 { error: "no_platforms" }. No competitors → 400
// { error: "no_competitors" }; competitors but none with an account on a tracked platform → 400
// { error: "no_accounts" }.
//
// Credits check uses the MAXIMUM possible cost (Σ task page cap × 2; LinkedIn tasks cap at 2 pages,
// Facebook keeps the pull's cap of 4), so a pull can't overspend.

import { lastRealCredits, pacificDayStart } from "../_shared/carry-logic.ts";
import {
  estimate,
  LONG_PAGE_CAP,
  LONG_WINDOW_DAYS,
  needsFacebookFollowers,
  type RunningPull,
  runningConflict,
  PAGE_CAP,
  type Platform,
  PLATFORMS,
  TARGET_COLUMN,
  type TaskKey,
  TEST_PAGE_CAP,
  trackedPlatforms,
  WINDOW_DAYS,
  windowOf,
} from "../_shared/pull-logic.ts";
import { selfCredits } from "../_shared/self-logic.ts";
import { syncSelf } from "./self.ts";
import {
  userIdOf,
  fetchCreditUsage,
  json,
  readJson,
  requireTeam,
  saveCreditsCache,
  withSupabase,
} from "../_shared/server.ts";

const isPlatform = (v: unknown): v is Platform => PLATFORMS.includes(v as Platform);

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const denied = await requireTeam(ctx);
    if (denied) return denied;

    const body = await readJson(req);
    const clientId = typeof body.clientId === "string" ? body.clientId : null;
    if (!clientId) return json({ error: "client_required" }, 400);

    const test = body.test as { competitorId?: unknown; platform?: unknown } | undefined;
    const isTest = !!test;
    if (isTest && (typeof test.competitorId !== "string" || !isPlatform(test.platform))) {
      return json({ error: "bad_test_target" }, 400);
    }
    const admin = ctx.supabaseAdmin;
    // Test pulls (dev page) stay at 30 days.
    const days = isTest ? WINDOW_DAYS : windowOf(body.days);

    // Archived clients aren't pulled (Slice 17c, 16b): restore first.
    const { data: clientRow } = await admin
      .from("clients")
      .select("archived_at, is_demo, name, short_name, initials, logo_path")
      .eq("id", clientId)
      .maybeSingle();
    if (!clientRow) return json({ error: "no_client" }, 404);
    if (clientRow.archived_at) return json({ error: "client_archived" }, 409);
    // The Demo client's data is made up (Slice 17f): it's never pulled.
    if (clientRow.is_demo) return json({ error: "demo_client" }, 409);

    // The client's tracked platforms (Slice 17b). Test pulls pick one platform by hand.
    let tracked: Platform[] = PLATFORMS;
    if (!isTest) {
      const { data: rows, error: rowsError } = await admin
        .from("client_platforms")
        .select("platform, state, account_handle, account_url")
        .eq("client_id", clientId);
      if (rowsError) return json({ error: "db_error" }, 500);
      tracked = trackedPlatforms(rows);
      // Self-audit (2 Dec): the client's own accounts are pulled as "You" (06e). Best effort: a refused
      // write leaves "You" as it was and the pull goes on.
      await syncSelf(admin, clientId, clientRow, rows ?? []);
    }
    const platforms: Platform[] = isTest
      ? [test.platform as Platform]
      : Array.isArray(body.platforms)
        ? tracked.filter((p) => (body.platforms as unknown[]).includes(p))
        : tracked;
    if (platforms.length === 0) return json({ error: "no_platforms" }, 400);

    // One running pull across ALL clients (17a). Same client → resume it; another client → say who.
    const findRunning = async () =>
      (
        await admin
          .from("pulls")
          .select("id, client_id, clients(name)")
          .eq("status", "running")
          .limit(1)
          .maybeSingle()
      ).data as RunningPull;
    const conflict = runningConflict(await findRunning(), clientId);
    if (conflict) return json(conflict, 409);

    // One task per competitor × platform that has a handle.
    let query = admin
      .from("competitors")
      .select(
        "id, name, is_self, instagram_handle, tiktok_handle, linkedin_url, facebook_url, facebook_followers, facebook_followers_at, x_handle, youtube_handle",
      )
      .eq("client_id", clientId)
      .order("name");
    if (isTest) query = query.eq("id", test.competitorId as string);
    const { data: competitors, error: compError } = await query;
    if (compError) return json({ error: "db_error" }, 500);

    const tasks: (TaskKey & { name: string; self: boolean })[] = [];
    for (const platform of platforms) {
      for (const c of competitors ?? []) {
        if (!c[TARGET_COLUMN[platform]]) continue;
        // Facebook followers: read with the pull when missing or a month old (audit 1 Dec, 5 credits).
        const profile =
          platform === "facebook" &&
          needsFacebookFollowers(c.facebook_followers, c.facebook_followers_at);
        tasks.push({
          competitorId: c.id,
          platform,
          name: c.name,
          self: !!c.is_self,
          ...(profile ? { profile } : {}),
        });
      }
    }
    // Nothing to pull: say why (first-run and the Refresh dialog explain it, Slice 17c fix). The client's
    // own accounts alone aren't a pull: there's nobody to compare them with.
    const rivals = (competitors ?? []).filter((c) => !c.is_self);
    if (!tasks.some((t) => !t.self)) {
      return json(
        { error: rivals.length === 0 && !isTest ? "no_competitors" : "no_accounts" },
        400,
      );
    }

    // Estimate from the last successful real pull (per brand × platform), else spike defaults.
    // 18b: a platform carried over (not ticked last time) costs 0 there, so read the pull that really
    // pulled it: the newest of the last two real pulls without a "carried" task for it.
    const { data: lastPulls } = await admin
      .from("pulls")
      .select("id, started_at, window_days")
      .eq("client_id", clientId)
      .eq("is_test", false)
      .in("status", ["done", "partial"])
      .order("started_at", { ascending: false })
      .limit(2);
    const lastPull = lastPulls?.[0] ?? null;
    const recent: Parameters<typeof lastRealCredits>[0][number][] = [];
    for (const p of lastPulls ?? []) {
      const { data: lastTasks } = await admin
        .from("pull_tasks")
        .select("competitor_id, platform, credits_used, error_code")
        .eq("pull_id", p.id)
        .eq("status", "done");
      recent.push({ windowDays: p.window_days ?? WINDOW_DAYS, tasks: lastTasks ?? [] });
    }

    // A YouTube task hit the daily limit today (any client: the quota is the whole project's), Pacific day.
    const { data: quotaHit } = await admin
      .from("pull_tasks")
      .select("id")
      .eq("platform", "youtube")
      .eq("error_code", "quota")
      .gte("finished_at", new Date(pacificDayStart(Date.now())).toISOString())
      .limit(1);
    const youtubeLimitToday = (quotaHit ?? []).length > 0;
    const capFor = (d: number) =>
      isTest ? TEST_PAGE_CAP : d > WINDOW_DAYS ? LONG_PAGE_CAP : PAGE_CAP;
    // Each range's estimate: last time's costs scaled to it, and (06e) what "You" adds per platform.
    const costs = (d: number) => {
      const last = lastRealCredits(recent, d);
      const all = estimate(tasks, last, capFor(d), d);
      const rivals = estimate(
        tasks.filter((t) => !t.self),
        last,
        capFor(d),
        d,
      );
      return { estimate: all, selfCredits: selfCredits(all.perPlatform, rivals.perPlatform) };
    };
    const chosen = costs(days);
    const est = chosen.estimate;
    const pageCap = capFor(days);
    const selfTasks = tasks.filter((t) => t.self);
    const self = {
      platforms: [...new Set(selfTasks.map((t) => t.platform))],
      credits: chosen.selfCredits,
    };
    // The picker's "90 days adds about 140 credits": the 90-day estimate next to the 30-day one.
    const longer = isTest
      ? undefined
      : (() => {
          const l = days === LONG_WINDOW_DAYS ? chosen : costs(LONG_WINDOW_DAYS);
          return { windowDays: LONG_WINDOW_DAYS, estimate: l.estimate, selfCredits: l.selfCredits };
        })();

    // Live balance — never start blind.
    const credits = await fetchCreditUsage();
    if (!credits) return json({ error: "credits_unavailable" }, 502);
    await saveCreditsCache(admin, credits);

    const summary = {
      estimate: est,
      credits,
      lastPullAt: lastPull?.started_at ?? null,
      youtubeLimitToday,
      brands: new Set(tasks.filter((t) => !t.self).map((t) => t.competitorId)).size,
      self,
      pageCap,
      windowDays: days,
      ...(longer ? { longer } : {}),
      isTest,
    };
    if (est.max > credits.remaining) return json({ status: "insufficient", ...summary });
    if (body.preview === true) return json({ status: "preview", ...summary });

    const { data: pull, error: pullError } = await admin
      .from("pulls")
      .insert({
        client_id: clientId,
        started_by: userIdOf(ctx),
        platforms,
        status: "running",
        credits_estimated: est.expected,
        credits_before: credits.remaining,
        credits_budget: est.max,
        window_days: days,
        is_test: isTest,
        page_cap: pageCap,
      })
      .select("id")
      .single();
    if (pullError?.code === "23505") {
      // Raced another tab or another client's pull.
      return json(runningConflict(await findRunning(), clientId) ?? { status: "running" }, 409);
    }
    if (pullError || !pull) return json({ error: "db_error" }, 500);

    const { error: tasksError } = await admin.from("pull_tasks").insert(
      tasks.map((t) => ({
        pull_id: pull.id,
        competitor_id: t.competitorId,
        platform: t.platform,
        status: "queued",
      })),
    );
    if (tasksError) {
      await admin.from("pulls").delete().eq("id", pull.id);
      return json({ error: "db_error" }, 500);
    }

    return json({ status: "started", pullId: pull.id, ...summary });
  }),
};
