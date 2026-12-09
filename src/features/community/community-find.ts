// Find posts in the browser (Slice 19c): community-start (cost first) → community-task for every task →
// community-finish. Pure loop with injected calls, tested in community-find.test.ts.
import { type CreditsReading, callFunction, type FnResult } from "../../lib/pulls/api";
import { plural } from "../../lib/format";
import type { CommunityPlatform } from "./community-rules";

/** One platform's row in the Find posts dialog (9 Dec): its terms and the most it can cost. */
export type PlatformCost = { platform: CommunityPlatform; terms: number; credits: number };

/** One search of a run, for the live checklist: the terms it looks for ("#tag", "r/name", '"a phrase"'). */
export type FindTaskInfo = { id: number; platform: CommunityPlatform; terms: string[] };

export type FindStartResponse = {
  status: "preview" | "insufficient" | "started" | "running" | "pull_running" | "other_running";
  /** Most this Find posts can spend on the platforms picked (one page per term; X terms share one search). */
  estimate: number;
  terms: number;
  /** Every watched platform with its terms and cost (all of them, whatever was picked). */
  byPlatform?: PlatformCost[];
  tasks?: FindTaskInfo[];
  credits: CreditsReading;
  lastRun: { started_at: string; credits_used: number; found: number; new_posts: number } | null;
  runId?: string;
  taskIds?: number[];
  /** pull_running / other_running: whose job is running. */
  clientName?: string;
};

export type FindTaskResponse = {
  taskId: number;
  status: "todo" | "running" | "done" | "failed";
  found: number;
  newPosts: number;
  credits: number;
  errorCode: string | null;
};

export type FindProblem = { term: string; platform: CommunityPlatform; code: string };
/** A search that worked but found nothing: "empty" (the source sent nothing) / "none_recent". */
export type FindNote = { term: string; platform: CommunityPlatform; code: string };

export type FindFinishResponse = {
  status: "done" | "partial" | "failed";
  found: number;
  newPosts: number;
  creditsUsed: number;
  credits: CreditsReading | null;
  problems: FindProblem[];
  notes?: FindNote[];
  finishedAt: string | null;
};

export const findStart = (
  clientId: string,
  preview = false,
  platforms: CommunityPlatform[] | null = null,
) =>
  callFunction<FindStartResponse>("community-start", {
    clientId,
    preview,
    ...(platforms ? { platforms } : {}),
  });
export const findTask = (taskId: number) =>
  callFunction<FindTaskResponse>("community-task", { taskId });
export const findFinish = (runId: string) =>
  callFunction<FindFinishResponse>("community-finish", { runId });

export class FindInterrupted extends Error {
  constructor(public reason: string) {
    super(`Find posts interrupted: ${reason}`);
  }
}

export type FindDeps = {
  task: (taskId: number) => Promise<FnResult<FindTaskResponse>>;
  finish: (runId: string) => Promise<FnResult<FindFinishResponse>>;
  sleep?: (ms: number) => Promise<void>;
};

/** Where each search is (the live checklist, 9 Dec): its result once done. */
export type TaskState =
  | { state: "todo" }
  | { state: "running" }
  | { state: "done"; found: number; newPosts: number; note: string | null }
  | { state: "failed"; code: string };

export type FindProgress = {
  done: number;
  total: number;
  newPosts: number;
  credits: number;
  /** By task id. */
  tasks: Record<number, TaskState>;
};

export const RATE_LIMIT_BACKOFF_MS = [10_000, 20_000, 40_000]; // when 429 has no Retry-After
const MAX_RETRIES = 3; // other retryable errors, per task
const BUSY_WAIT_MS = 3000; // another tab holds the task
const MAX_BUSY_WAITS = 60;

/**
 * One task at a time (a Find posts is ≤ 20 small calls; Firecrawl's free plan rate-limits bursts), then
 * community-finish. A reload or a second tab resumes the same run: finished tasks answer at once.
 * Throws FindInterrupted if it has to stop; the run stays `running` and the next Find posts resumes it.
 */
export async function runFind(
  runId: string,
  taskIds: readonly number[],
  deps: FindDeps,
  onProgress: (p: FindProgress) => void = () => {},
): Promise<FindFinishResponse> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const progress: FindProgress = {
    done: 0,
    total: taskIds.length,
    newPosts: 0,
    credits: 0,
    tasks: Object.fromEntries(taskIds.map((id) => [id, { state: "todo" as const }])),
  };
  const report = () => onProgress({ ...progress, tasks: { ...progress.tasks } });
  report();

  for (const id of taskIds) {
    let retries = 0;
    let busy = 0;
    let rateLimits = 0;
    progress.tasks[id] = { state: "running" };
    report();
    for (;;) {
      const res = await deps.task(id);
      if (res.ok) {
        progress.done += 1;
        progress.newPosts += res.data.newPosts;
        progress.credits += res.data.credits;
        progress.tasks[id] =
          res.data.status === "failed"
            ? { state: "failed", code: res.data.errorCode ?? "failed" }
            : {
                state: "done",
                found: res.data.found,
                newPosts: res.data.newPosts,
                note: res.data.errorCode,
              };
        report();
        break;
      }
      const code = (res.data?.error as string | undefined) ?? `http_${res.status}`;
      if (res.status === 429 || code === "rate_limited") {
        if (rateLimits >= RATE_LIMIT_BACKOFF_MS.length) throw new FindInterrupted("rate_limited");
        const after = typeof res.data?.retryAfter === "number" ? res.data.retryAfter : null;
        await sleep(after ? after * 1000 : RATE_LIMIT_BACKOFF_MS[rateLimits]);
        rateLimits += 1;
        continue;
      }
      if (res.status === 409 && code === "busy") {
        if (++busy > MAX_BUSY_WAITS) throw new FindInterrupted("task_busy");
        await sleep(BUSY_WAIT_MS);
        continue;
      }
      if (res.data?.retryable === true && ++retries <= MAX_RETRIES) {
        await sleep(2000 * retries);
        continue;
      }
      throw new FindInterrupted(code);
    }
  }

  for (let attempt = 0; ; attempt++) {
    const res = await deps.finish(runId);
    if (res.ok) return res.data;
    if (res.status === 409 && attempt < 10) {
      await sleep(BUSY_WAIT_MS); // another tab is still on a task
      continue;
    }
    throw new FindInterrupted((res.data?.error as string | undefined) ?? `finish_${res.status}`);
  }
}

// ───────────────────────────────────────────── words

/** "about 8 credits" (21b says "about": a missing subreddit costs 0). */
export const findCostLine = (estimate: number) => `About ${plural(estimate, "credit")}`;

const PROBLEM_TEXT: Record<string, string> = {
  not_found: "doesn’t exist",
  budget: "was skipped to stay in budget",
};

const NOTE_TEXT: Record<string, string> = {
  empty: "came back empty, try again later",
  none_recent: "had nothing from the last 7 days",
};

/** "r/name had nothing from the last 7 days." · "2 terms found nothing this week." */
export function noteLine(notes: readonly FindNote[]): string {
  if (notes.length === 0) return "";
  if (notes.length === 1) {
    const n = notes[0];
    return `${n.term} ${NOTE_TEXT[n.code] ?? "found nothing"}.`;
  }
  return `${plural(notes.length, "term")} found nothing this week.`;
}

/** The checklist's line for a search ("12 posts · 3 new", "nothing this week", "doesn’t exist"). */
export function taskLine(t: TaskState): string {
  if (t.state === "todo") return "waiting";
  if (t.state === "running") return "looking…";
  if (t.state === "failed") return PROBLEM_TEXT[t.code] ?? "didn’t load";
  if (t.found === 0) return t.note === "empty" ? "came back empty" : "nothing this week";
  return t.newPosts > 0
    ? `${plural(t.found, "post")} · ${t.newPosts} new`
    : `${plural(t.found, "post")} · none new`;
}

/** "r/name doesn’t exist." · "2 terms didn’t load." */
export function problemLine(problems: readonly FindProblem[]): string {
  if (problems.length === 0) return "";
  if (problems.length === 1) {
    const p = problems[0];
    return `${p.term} ${PROBLEM_TEXT[p.code] ?? "didn’t load"}.`;
  }
  return `${plural(problems.length, "term")} didn’t load.`;
}

/** Under this many posts found, the toast suggests a wider watchlist (Fatima, 8 Dec). */
export const FEW_POSTS = 2;
export const FEW_POSTS_HINT = "Add more terms or a subreddit to find more.";

/** The toast when Find posts ends (title + mono detail). Blip celebrates a run that worked. */
export function findResultToast(r: FindFinishResponse): {
  title: string;
  detail: string;
  pose: "success" | "error";
  celebrate: boolean;
} {
  const used = `${plural(r.creditsUsed, "credit")} used`;
  if (r.status === "failed") {
    return {
      title: "Couldn’t find posts. Nothing changed.",
      detail: problemLine(r.problems) || used,
      pose: "error",
      celebrate: false,
    };
  }
  const title =
    r.newPosts > 0 ? `Found ${plural(r.newPosts, "new post")}` : "No new posts this time";
  const detail = [
    used,
    r.status === "partial" ? problemLine(r.problems) : null,
    noteLine(r.notes ?? []) || null,
    r.found <= FEW_POSTS ? FEW_POSTS_HINT : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const pose = r.status === "partial" ? "error" : "success";
  return { title, detail, pose, celebrate: pose === "success" };
}

/** Why a Find posts couldn't start or stopped (toast title). */
export function interruptedText(reason: string): string {
  if (reason === "rate_limited") return "Firecrawl is busy. Try Find posts again in a few minutes.";
  if (reason === "credits_unavailable") return "Couldn’t read the credits balance. Try again.";
  return "Find posts stopped. Press it again to carry on.";
}
