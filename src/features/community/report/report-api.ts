// Community week report data (Figma section 15). Team only: RLS is_team() on community_logs / community_reports and
// the community-shots bucket (20261228000000_community_report.sql, 20261228010000_community_report_highlights.sql).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { Theme } from "../../../../supabase/functions/_shared/report-logic";
import { callFunction } from "../../../lib/pulls/api";
import { supabase } from "../../../lib/supabase";
import { useClient } from "../../../lib/useClient";
import { compressImage, imageExtension } from "../../ideas/compress-image";
import { communityKey } from "../community-api";
import type { DraftData, FrozenReport } from "./report-data";
import {
  type CommunityLog,
  type LogDraft,
  parseDuration,
  shotPath,
  type TimeDraft,
  type TimeEntry,
} from "./report-rules";

export const SHOTS_BUCKET = "community-shots";

const LOG_COLUMNS =
  "id, kind, platform, what, url, done_on, highlight, shot_path, outcome, minutes, created_by, created_at";

const logsKey = (clientId: string | null | undefined) =>
  [...communityKey(clientId), "logs"] as const;
const reportsKey = (clientId: string | null | undefined) =>
  [...communityKey(clientId), "reports"] as const;
const timeKey = (clientId: string | null | undefined) =>
  [...communityKey(clientId), "time"] as const;

/** A change to someone else's log (42501 not_owner, 20261228030000_community_logs_own.sql). */
export const isNotOwnerError = (err: unknown) =>
  /not_owner/.test((err as { message?: string } | null)?.message ?? "");

/** A write refused because the week's report is finalized (55000 report_frozen, or RLS on community_time / _logs). */
export const isFinalizedError = (err: unknown) => {
  const e = err as { code?: string; message?: string } | null;
  if (isNotOwnerError(err)) return false;
  return e?.code === "55000" || e?.code === "42501" || /report_frozen/.test(e?.message ?? "");
};

export const FINALIZED_LOG = "This week’s report is finalized, so its logs can’t change.";
export const NOT_OWNER_LOG = "Only the person who logged it can change it.";

/** The words for a failed change to a log. */
export const logErrorText = (err: unknown, fallback: string) =>
  isNotOwnerError(err) ? NOT_OWNER_LOG : isFinalizedError(err) ? FINALIZED_LOG : fallback;

/** RLS hides a row it won't let you change: nothing changed = finalized (or, for Delete, not yours). */
const frozenError = () => Object.assign(new Error("report_frozen"), { code: "55000" });

// ───────────────────────────────────────────── logged work ("+ Log", 25b)

/** Every log of the current client (kept 90 days: a few hundred at most). */
export function useCommunityLogs() {
  const client = useClient();
  const clientId = client.data?.id;
  return useQuery({
    queryKey: logsKey(clientId),
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("community_logs")
        .select(LOG_COLUMNS)
        .eq("client_id", clientId!)
        .order("done_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as CommunityLog[];
    },
  });
}

/** Compress (rule 8: ≤ 1600 px, ~200 KB) and upload a screenshot; returns its path. */
export async function uploadShot(
  clientId: string,
  folder: "logs" | "posts",
  id: string,
  file: Blob,
): Promise<string> {
  const compressed = await compressImage(file);
  const path = shotPath(clientId, folder, id, imageExtension(compressed.blob.type));
  const { error } = await supabase.storage
    .from(SHOTS_BUCKET)
    .upload(path, compressed.blob, { contentType: compressed.blob.type, upsert: false });
  if (error) throw error;
  return path;
}

/** Best effort: a file left behind is removed by the next cleanup (community_report_cleanup). */
export async function removeShots(paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => !!p);
  if (list.length) await supabase.storage.from(SHOTS_BUCKET).remove(list);
}

export type SaveLog = {
  /** Editing an existing log; a new one otherwise. */
  id?: string;
  draft: LogDraft;
  url: string | null;
  /** A new screenshot to upload, null to remove the one there, undefined to keep it. */
  shot?: Blob | null;
  /** The log's screenshot before (to remove when it's replaced or removed). */
  oldShot?: string | null;
};

/** Add or edit a log (screenshot first, then the row; a failed row removes the new file again). */
export function useSaveLog() {
  const client = useClient();
  const clientId = client.data?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, draft, url, shot, oldShot }: SaveLog) => {
      if (!clientId) throw new Error("no_client");
      const logId = id ?? crypto.randomUUID();
      const path = shot ? await uploadShot(clientId, "logs", logId, shot) : undefined;
      const row = {
        kind: draft.kind,
        platform: draft.platform,
        what: draft.what.trim(),
        url,
        done_on: draft.doneOn,
        highlight: draft.highlight,
        minutes: (() => {
          const t = parseDuration(draft.hours ?? "", draft.mins ?? "");
          return "minutes" in t ? t.minutes : null;
        })(),
        ...(shot !== undefined ? { shot_path: path ?? null } : {}),
      };
      let failed: unknown;
      if (id) {
        const { data, error } = await supabase
          .from("community_logs")
          .update(row)
          .eq("id", id)
          .select("id");
        failed = error ?? (data?.length ? null : frozenError());
      } else {
        const { error } = await supabase
          .from("community_logs")
          .insert({ id: logId, client_id: clientId, ...row });
        failed = error;
      }
      if (failed) {
        if (path) await removeShots([path]);
        throw failed;
      }
      if (shot !== undefined && oldShot) await removeShots([oldShot]);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: logsKey(clientId) }),
  });
}

/** Change one thing on a log (the star, the outcome, the screenshot path). Optimistic. */
export function useUpdateLog() {
  const client = useClient();
  const clientId = client.data?.id;
  const queryClient = useQueryClient();
  const key = logsKey(clientId);
  return useMutation({
    mutationFn: async ({
      id,
      patch,
    }: {
      id: string;
      patch: Partial<Pick<CommunityLog, "highlight" | "outcome" | "shot_path">>;
    }) => {
      const { data, error } = await supabase
        .from("community_logs")
        .update(patch)
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw frozenError();
    },
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<CommunityLog[]>(key);
      queryClient.setQueryData<CommunityLog[]>(key, (list) =>
        list?.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      );
      return { before };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.before) queryClient.setQueryData(key, ctx.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useDeleteLog() {
  const client = useClient();
  const clientId = client.data?.id;
  const queryClient = useQueryClient();
  return useMutation({
    // RLS: own logs only, while that week isn't finalized. The screenshot goes too (Storage doesn't cascade).
    mutationFn: async (log: Pick<CommunityLog, "id" | "shot_path">) => {
      const { data, error } = await supabase
        .from("community_logs")
        .delete()
        .eq("id", log.id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw frozenError();
      await removeShots([log.shot_path]);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: logsKey(clientId) }),
  });
}

/** Signed URLs for screenshots (1 hour), path → URL. */
export function useShotUrls(paths: string[]) {
  const key = [...new Set(paths)].sort();
  return useQuery({
    queryKey: ["community-shots", key],
    enabled: key.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(SHOTS_BUCKET).createSignedUrls(key, 3600);
      if (error) throw error;
      return new Map((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path!, d.signedUrl]));
    },
  });
}

// ───────────────────────────────────────────── time ("+ Add time", 25i)

const TIME_COLUMNS = "id, person, done_on, minutes, note, created_by, created_at";

/** Every time entry of the current client (kept 90 days). */
export function useCommunityTime() {
  const client = useClient();
  const clientId = client.data?.id;
  return useQuery({
    queryKey: timeKey(clientId),
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("community_time")
        .select(TIME_COLUMNS)
        .eq("client_id", clientId!)
        .order("done_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as TimeEntry[];
    },
  });
}

/** Add or edit a time entry. RLS: own entries only, in weeks that aren't finalized. */
export function useSaveTime() {
  const client = useClient();
  const clientId = client.data?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, draft }: { id?: string; draft: TimeDraft }) => {
      if (!clientId) throw new Error("no_client");
      const t = parseDuration(draft.hours, draft.mins);
      if (!("minutes" in t) || !t.minutes) throw new Error("bad_time");
      const row = {
        person: draft.person,
        done_on: draft.doneOn,
        minutes: t.minutes,
        note: draft.note.trim() || null,
      };
      if (id) {
        const { data, error } = await supabase
          .from("community_time")
          .update(row)
          .eq("id", id)
          .select("id");
        if (error) throw error;
        // RLS hides a row it won't let you change: nothing updated = finalized (or not yours).
        if (!data?.length) throw frozenError();
      } else {
        const { error } = await supabase
          .from("community_time")
          .insert({ client_id: clientId, ...row });
        if (error) throw error;
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: timeKey(clientId) }),
  });
}

export function useDeleteTime() {
  const client = useClient();
  const clientId = client.data?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase
        .from("community_time")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw frozenError();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: timeKey(clientId) }),
  });
}

// ───────────────────────────────────────────── reports (25d)

export type ReportRow = {
  id: string;
  week_start: string;
  status: "draft" | "frozen";
  updated_at: string;
  frozen_by: string | null;
  frozen_at: string | null;
  data: DraftData | FrozenReport;
};

/** Every report row of the client (drafts of the last 4 weeks + every frozen report), newest first. */
export function useCommunityReports(enabled = true) {
  const client = useClient();
  const clientId = client.data?.id;
  return useQuery({
    queryKey: reportsKey(clientId),
    enabled: !!clientId && enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("community_reports")
        .select("id, week_start, status, updated_at, frozen_by, frozen_at, data")
        .eq("client_id", clientId!)
        .order("week_start", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as ReportRow[];
    },
  });
}

/**
 * Save the team's edits to a week's draft (insert the first time, then update). Last write wins: two people editing
 * the same field at the same time is rare on a 3-person team; the page refetches after each save.
 */
export function useSaveDraft() {
  const client = useClient();
  const clientId = client.data?.id;
  const queryClient = useQueryClient();
  const key = reportsKey(clientId);
  return useMutation({
    mutationFn: async ({ week, data }: { week: string; data: DraftData }) => {
      if (!clientId) throw new Error("no_client");
      const { data: updated, error } = await supabase
        .from("community_reports")
        .update({ data })
        .eq("client_id", clientId)
        .eq("week_start", week)
        .eq("status", "draft")
        .select("id");
      if (error) throw error;
      if (updated?.length) return;
      const { error: insertError } = await supabase
        .from("community_reports")
        .insert({ client_id: clientId, week_start: week, data });
      // 23505: someone made it a moment ago, or it was just frozen (the update above then found no draft).
      if (insertError && insertError.code !== "23505") throw insertError;
      if (insertError) throw new Error("report_frozen_or_new");
    },
    onMutate: async ({ week, data }) => {
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<ReportRow[]>(key, (list) => {
        if (!list) return list;
        const row = list.find((r) => r.week_start === week);
        if (row) return list.map((r) => (r === row && r.status === "draft" ? { ...r, data } : r));
        return [
          {
            id: `new-${week}`,
            week_start: week,
            status: "draft" as const,
            updated_at: new Date().toISOString(),
            frozen_by: null,
            frozen_at: null,
            data,
          },
          ...list,
        ].sort((a, b) => b.week_start.localeCompare(a.week_start));
      });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/**
 * Freeze (25d): the screenshots of the highlights are copied into reports/{report}/ first (so cleaning up posts and
 * logs never touches a frozen report), then the report is stored for good.
 */
export function useFreezeReport() {
  const client = useClient();
  const clientId = client.data?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ week, report }: { week: string; report: FrozenReport }) => {
      if (!clientId) throw new Error("no_client");
      const folder = `${clientId}/reports/${week}-${Date.now().toString(36)}`;
      const copied: string[] = [];
      const highlights = [];
      for (const [i, h] of report.highlights.entries()) {
        if (!h.shot) {
          highlights.push(h);
          continue;
        }
        const ext = h.shot.endsWith(".webp") ? "webp" : "jpg";
        const to = `${folder}/${i + 1}.${ext}`;
        const { error } = await supabase.storage.from(SHOTS_BUCKET).copy(h.shot, to);
        if (error) {
          await removeShots(copied);
          throw error;
        }
        copied.push(to);
        highlights.push({ ...h, shot: to });
      }
      const { error } = await supabase.rpc("freeze_community_report", {
        p_client: clientId,
        p_week: week,
        p_data: { ...report, highlights },
      });
      if (error) {
        await removeShots(copied);
        throw error;
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: reportsKey(clientId) }),
  });
}

/** Once per visit to the report page: old logs and drafts out, and their left-over screenshots deleted. */
export function useReportCleanup(clientId: string | null | undefined) {
  const done = useRef<string | null>(null);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!clientId || done.current === clientId) return;
    done.current = clientId;
    void (async () => {
      const { data, error } = await supabase.rpc("community_report_cleanup", {
        p_client: clientId,
      });
      if (error) return;
      void queryClient.invalidateQueries({ queryKey: timeKey(clientId) });
      const paths = ((data ?? []) as unknown[]).filter((p): p is string => typeof p === "string");
      for (let i = 0; i < paths.length; i += 100) await removeShots(paths.slice(i, i + 100));
      void queryClient.invalidateQueries({ queryKey: logsKey(clientId) });
    })();
  }, [clientId, queryClient]);
}

// ───────────────────────────────────────────── Blip's themes (B2)

export type ThemesError = "rate_limited" | "no_posts" | "failed";

export async function draftThemes(
  clientId: string,
  postIds: string[],
): Promise<{ themes: Theme[] } | { error: ThemesError; retryAfter?: number | null }> {
  const res = await callFunction<{ themes: Theme[] }>("report-themes", { clientId, postIds });
  if (res.ok) return { themes: res.data.themes };
  const wait = res.data?.retryAfter;
  if (res.status === 429)
    return { error: "rate_limited", retryAfter: typeof wait === "number" ? wait : null };
  if (res.status === 404 || res.data?.error === "no_posts") return { error: "no_posts" };
  return { error: "failed" };
}
