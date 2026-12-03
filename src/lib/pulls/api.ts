import { FunctionsHttpError } from "@supabase/supabase-js";
import type { Platform } from "../platforms";
import { supabase } from "../supabase";

/** Mirrors supabase/functions/_shared/pull-logic.ts (kept in sync by hand; both are small). */
export type { Platform };

export type Estimate = {
  /** Partial: a pull-start deployed before LinkedIn (15a) has no `linkedin` entry. */
  perPlatform: Partial<Record<Platform, { tasks: number; expected: number; max: number }>>;
  expected: number;
  max: number;
};

export type CreditsReading = {
  remaining: number;
  plan: number;
  periodStart: string | null;
  resetsAt: string | null;
};

export type PullStartResponse = {
  status: "preview" | "insufficient" | "started" | "running" | "other_running";
  pullId?: string;
  /** other_running (17a): the client whose pull is running — one pull at a time across clients. */
  clientName?: string;
  estimate: Estimate;
  credits: CreditsReading;
  lastPullAt: string | null;
  brands: number;
  pageCap: number;
  windowDays: number;
  isTest: boolean;
  /** 18b: a YouTube task hit Google's daily limit today (Pacific): YouTube starts unticked. */
  youtubeLimitToday?: boolean;
  /**
   * Self-audit (2 Dec): the client's own accounts pulled with each platform, and what they add to its
   * expected cost. Missing before pull-start is redeployed.
   */
  self?: { platforms: Platform[]; credits: Partial<Record<Platform, number>> };
  /**
   * 90-day range (3 Dec): the same pull over 90 days, so the picker can show its extra credits before
   * pulling. Missing on test pulls and before pull-start is redeployed (then there's no Period choice).
   */
  longer?: {
    windowDays: number;
    estimate: Estimate;
    selfCredits: Partial<Record<Platform, number>>;
  };
};

export type PullTaskResponse = {
  taskId: string;
  status: "queued" | "running" | "done" | "failed";
  more: boolean;
  pages: number;
  postsFound: number;
  creditsUsed: number;
  errorCode: string | null;
  stopReason?: string | null;
};

export type PullProblem = { brand: string; platform: Platform; code: string };

export type PullFinishResponse = {
  status: "done" | "partial" | "failed";
  isTest: boolean;
  postsFound: number;
  creditsUsed: number;
  credits: CreditsReading | null;
  problems: PullProblem[];
  deleted: number;
  /** 18b: platforms copied from the previous pull → the date their data comes from. */
  carried?: Partial<Record<Platform, string>>;
};

export type FnResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; data: Record<string, unknown> | null };

/** Calls an Edge Function and always returns the HTTP status + JSON body (also for 4xx/5xx). */
export async function callFunction<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<FnResult<T>> {
  const { data, error } = await supabase.functions.invoke<T>(name, { body });
  if (!error) return { ok: true, status: 200, data: data as T };
  if (error instanceof FunctionsHttpError) {
    const res = error.context as Response;
    let json: Record<string, unknown> | null = null;
    try {
      json = await res.json();
    } catch {
      /* no body */
    }
    return { ok: false, status: res.status, data: json };
  }
  return { ok: false, status: 0, data: { error: "network", message: error.message } };
}

export type StartArgs = {
  clientId: string;
  platforms?: Platform[];
  preview?: boolean;
  /** 30 (the default) or 90 (3 Dec): how far back the pull reads. */
  days?: 30 | 90;
  test?: { competitorId: string; platform: Platform };
};

export const pullStart = (args: StartArgs) =>
  callFunction<PullStartResponse>("pull-start", { ...args });
export const pullTask = (taskId: string) => callFunction<PullTaskResponse>("pull-task", { taskId });
export const pullFinish = (pullId: string) =>
  callFunction<PullFinishResponse>("pull-finish", { pullId });

export type TaskRow = {
  id: string;
  platform: Platform;
  status: PullTaskResponse["status"];
  pages: number;
  posts_found: number;
  credits_used: number;
  error_code: string | null;
  competitor_id: string;
  competitors: { name: string; short_name?: string | null } | null;
};

/** Tasks of a pull (team can read pull_tasks via RLS). */
export async function listTasks(pullId: string): Promise<TaskRow[]> {
  const { data, error } = await supabase
    .from("pull_tasks")
    .select(
      "id, platform, status, pages, posts_found, credits_used, error_code, competitor_id, competitors(name, short_name)",
    )
    .eq("pull_id", pullId)
    .order("platform")
    .order("id");
  if (error) throw error;
  return (data ?? []) as unknown as TaskRow[];
}
