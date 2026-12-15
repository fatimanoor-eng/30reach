// Overnight 1.2 (15 Dec 2026): why the open post can't be saved yet, reported by the editor to the page (the leave
// dialog says it).
import { useEffect } from "react";

/** Why a post can't be added to its link (`add`) or saved as a draft (`draft`), most important first. */
export type SaveBlockers = { add: string[]; draft: string[] };

/** Tell the page the blockers when they change (the leave dialog reads them). */
export function useReportBlockers(
  blockers: SaveBlockers,
  report: ((blockers: SaveBlockers) => void) | undefined,
) {
  const key = JSON.stringify(blockers);
  useEffect(() => {
    report?.(JSON.parse(key) as SaveBlockers);
  }, [key, report]);
}
