// Studio S3 + S4 (3 Dec 2026): the review hooks (names, status, the AI checks) used by StudioReview.tsx, the
// post maker and the canvas. Kept apart from the components (fast refresh).
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth/auth-context";
import { firstNameFrom } from "../../lib/client-rules";
import { useTeam } from "../settings/settings-api";
import type { Check } from "./blip-logic";
import {
  CheckError,
  runVisualCheck,
  textHash,
  useVisualReviews,
  type VisualChecks,
  visualDraft,
} from "./review-api";
import { altOnEverySlide, askedMe, checksList, type Names, statusLine } from "./review-logic";
import { visualKey, type VisualRow } from "./studio-api";
import type { VisualSpec } from "./visual-spec";

/** The team's first names by id (the pill, the approved line). */
export function useNames(): Names {
  const team = useTeam();
  return useMemo(
    () => new Map((team.data ?? []).map((p) => [p.id, firstNameFrom(p.full_name, p.email)])),
    [team.data],
  );
}

/** Everything the review UI needs about one post. */
export function useReview(row: VisualRow) {
  const reviews = useVisualReviews(row.id);
  const names = useNames();
  const { user } = useAuth();
  const list = reviews.data ?? [];
  return {
    status: row.status,
    locked: row.status === "posted",
    approved: row.status === "approved",
    line: statusLine(row.status, {
      reviews: list,
      names,
      approvedBy: row.approved_by,
      approvedAt: row.approved_at,
    }),
    askedMe: row.status === "in_review" && askedMe(list, user?.id),
    names,
  };
}

const QUIET_RETRY_S = 30;
const SETTLE_MS = 2000;

/**
 * The AI checks for the saved words: the stored result when it's for these words; otherwise a new check
 * ~2 s after the words stop changing. Groq's rate limit: tried again quietly later (still "Checking…").
 * Posted posts aren't checked again (locked).
 */
export function useVisualChecks(row: VisualRow, caption: string | null | undefined, ready = true) {
  const queryClient = useQueryClient();
  const draft = visualDraft(row.spec, caption);
  const hash = textHash(draft);
  const stored = (row.checks as VisualChecks | null | undefined) ?? null;
  const ai = stored && stored.hash === hash ? stored : null;
  const [running, setRunning] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A failure belongs to these words and this try: new words or Try again clear it by themselves.
  const key = `${hash}:${attempt}`;
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const failed = failedFor === key;
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || ai || !draft || row.status === "posted") return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setRunning(true);
      try {
        const checks = await runVisualCheck(row.id);
        if (cancelled || !live.current) return;
        queryClient.setQueryData<VisualRow | null>(visualKey(row.id), (r) =>
          r ? { ...r, checks } : r,
        );
      } catch (e) {
        if (cancelled || !live.current) return;
        if (e instanceof CheckError && e.rateLimited) {
          // Quietly later: still "Checking…", never an error for a rate limit.
          window.setTimeout(
            () => live.current && setAttempt((n) => n + 1),
            (e.retryAfter ?? QUIET_RETRY_S) * 1000,
          );
          return;
        }
        setFailedFor(key);
      } finally {
        if (!cancelled && live.current) setRunning(false);
      }
    }, SETTLE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // hash stands for the words; attempt = a quiet retry or Try again
  }, [key, ready, ai, draft, row.id, row.status, queryClient]);

  return {
    ai,
    running: running || (!ai && !failed),
    failed,
    retry: () => setAttempt((n) => n + 1),
  };
}

/** The checks rows for a post: the AI checks (saved post + its caption) and the code checks. */
export function useChecksRows(
  row: VisualRow,
  o: {
    brand: string;
    caption: string | null | undefined;
    captionReady: boolean;
    code: Check[];
    spec: VisualSpec;
  },
) {
  const c = useVisualChecks(row, o.caption, o.captionReady);
  return {
    rows: checksList({
      brand: o.brand,
      ai: c.ai,
      running: c.running,
      failed: c.failed,
      code: o.code,
      altOk: altOnEverySlide(o.spec.slides),
    }),
    retry: c.retry,
  };
}
