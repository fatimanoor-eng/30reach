// Time in a finalized week can't change (15 Dec 2026): the same rule as RLS on community_time and the trigger on
// community_logs.minutes (20261228020000_community_time.sql), so the dialogs can say so before saving.
import { useMemo } from "react";
import { useCommunityReports } from "./report-api";
import { parseDay, weekKey } from "./report-rules";

/** The weeks (Mondays) whose report is finalized: their time can't change. */
export function useFinalWeeks(enabled = true): Set<string> {
  const reports = useCommunityReports(enabled);
  return useMemo(
    () =>
      new Set((reports.data ?? []).filter((r) => r.status === "frozen").map((r) => r.week_start)),
    [reports.data],
  );
}

/** Is `day` (YYYY-MM-DD) in a finalized week? */
export const inFinalWeek = (final: ReadonlySet<string>, day: string) => {
  const d = parseDay(day);
  return !!d && final.has(weekKey(d));
};

export const FINALIZED_TIME = "This week’s report is finalized, so its time can’t change.";
