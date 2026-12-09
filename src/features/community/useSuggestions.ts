import { useMemo, useState } from "react";
import { callFunction } from "../../lib/pulls/api";
import { supabase } from "../../lib/supabase";
import { useBrandsWithSelf } from "../../lib/useCompetitors";
import { usePullPosts, useSavedPulls } from "../overview/useOverviewData";
import type { NewTerm, WatchTermRow } from "./community-api";
import { readOffered, readTrends, saveTrends } from "./community-prefs";
import {
  newlyRising,
  type Suggestion,
  suggestions,
  type TagPost,
  type TrendsCheck,
  trendsFresh,
} from "./community-suggest";

/**
 * Blip's suggestions for the watchlist (19f, 21b): competitors' most-used and rising hashtags from the
 * pulls already saved (free). Empty while loading or without a pull: the watchlist works without them.
 */
export function useTagSuggestions(watched: readonly WatchTermRow[]): {
  list: Suggestion[];
  hasPull: boolean;
} {
  const pulls = useSavedPulls();
  const latest = usePullPosts(pulls.data?.latest?.id);
  const previous = usePullPosts(pulls.data?.previous?.id);
  const brands = useBrandsWithSelf();
  const list = useMemo(() => {
    if (!latest.data || !brands.data) return [];
    const selfIds = new Set(brands.data.filter((b) => b.is_self).map((b) => b.id));
    return suggestions(
      latest.data as TagPost[],
      (previous.data as TagPost[] | undefined) ?? null,
      selfIds,
      watched,
    );
  }, [latest.data, previous.data, brands.data, watched]);
  return { list, hasPull: !!pulls.data?.latest };
}

export type TrendsError = "insufficient" | "rate_limited" | "failed";

/**
 * Google Trends (19f, opt-in, 5 credits a check). The last check is kept 7 days in this browser, so
 * reopening the watchlist doesn't spend again.
 */
export function useGoogleTrends(clientId: string | null) {
  const [check, setCheck] = useState<TrendsCheck | null>(() => {
    const saved = clientId ? readTrends(clientId) : null;
    return trendsFresh(saved) ? saved : null;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TrendsError | null>(null);

  async function run(keyword: string) {
    if (!clientId || busy) return;
    setBusy(true);
    setError(null);
    const res = await callFunction<TrendsCheck>("community-trends", { clientId, keyword });
    setBusy(false);
    if (res.ok) {
      saveTrends(clientId, res.data);
      setCheck(res.data);
      return;
    }
    const code = res.data?.error;
    setError(
      code === "insufficient" ? "insufficient" : res.status === 429 ? "rate_limited" : "failed",
    );
  }
  return { check, busy, error, run };
}

/** "Watch" from the rising-hashtag toast (19f): one term, from Blip. 23505 = already watched (fine). */
export async function watchSuggested(clientId: string, t: NewTerm): Promise<"added" | "already"> {
  const { error } = await supabase.from("watch_terms").insert({
    client_id: clientId,
    platform: t.platform,
    kind: t.kind,
    term: t.term,
    source: "blip",
  });
  if (!error) return "added";
  if (error.code === "23505") return "already";
  throw error;
}

/**
 * After a competitor pull (19f): the hashtag that's newly rising in competitors' posts for this client, or
 * null. Reads the last 2 real pulls' hashtags (free) and the watchlist; each tag is offered once per client.
 */
export async function findNewlyRising(clientId: string): Promise<Suggestion | null> {
  const { data: pulls, error } = await supabase
    .from("pulls")
    .select("id")
    .eq("client_id", clientId)
    .eq("is_test", false)
    .in("status", ["done", "partial"])
    .order("started_at", { ascending: false })
    .limit(2);
  if (error || !pulls || pulls.length < 2) return null;
  const [posts, self, watched] = await Promise.all([
    supabase
      .from("posts")
      .select("pull_id, competitor_id, platform, hashtags")
      .in(
        "pull_id",
        pulls.map((p) => p.id),
      )
      .eq("hidden", false),
    supabase.from("competitors").select("id").eq("client_id", clientId).eq("is_self", true),
    supabase.from("watch_terms").select("platform, kind, term").eq("client_id", clientId),
  ]);
  if (posts.error || watched.error) return null;
  const rows = (posts.data ?? []) as (TagPost & { pull_id: string })[];
  return newlyRising(
    rows.filter((r) => r.pull_id === pulls[0].id),
    rows.filter((r) => r.pull_id === pulls[1].id),
    new Set((self.data ?? []).map((s) => s.id as string)),
    watched.data ?? [],
    readOffered(clientId),
  );
}
