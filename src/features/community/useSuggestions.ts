import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { callFunction } from "../../lib/pulls/api";
import { supabase } from "../../lib/supabase";
import { useBrandsWithSelf } from "../../lib/useCompetitors";
import { usePullPosts, useSavedPulls } from "../overview/useOverviewData";
import { communityKey, type NewTerm, type WatchTermRow } from "./community-api";
import { readOffered } from "./community-prefs";
import {
  type Idea,
  newlyRising,
  ownTags,
  risingTags,
  type Suggestion,
  suggestionKey,
  suggestions,
  type TagPost,
  type TrendsCheck,
  TRENDS_KEEP_DAYS,
  trendsFresh,
  trendsKeyFor,
} from "./community-suggest";

/**
 * Blip's suggestions for the watchlist (19f, 21b; groups since 10 Dec) from the pulls already saved (free):
 * - yours: hashtags on the client's own posts (self-audit), with average engagement;
 * - competitors: competitors' rising and most-used hashtags, none of yours repeated.
 * Empty while loading or without a pull: the watchlist works without them.
 */
export function useTagSuggestions(watched: readonly WatchTermRow[]): {
  yours: Suggestion[];
  competitors: Suggestion[];
  hasPull: boolean;
  hasSelf: boolean;
  /** Every hashtag on the client's own posts / rising in competitors' (watched or not): the rows' tags (21c). */
  own: ReadonlySet<string>;
  rising: ReadonlySet<string>;
} {
  const pulls = useSavedPulls();
  const latest = usePullPosts(pulls.data?.latest?.id);
  const previous = usePullPosts(pulls.data?.previous?.id);
  const brands = useBrandsWithSelf();
  const groups = useMemo(() => {
    if (!latest.data || !brands.data)
      return { yours: [], competitors: [], own: new Set<string>(), rising: new Set<string>() };
    const selfIds = new Set(brands.data.filter((b) => b.is_self).map((b) => b.id));
    const posts = latest.data as TagPost[];
    const yours = ownTags(posts, selfIds, watched);
    const mine = new Set(yours.map(suggestionKey));
    const competitors = suggestions(
      posts,
      (previous.data as TagPost[] | undefined) ?? null,
      selfIds,
      watched,
    ).filter((s) => !mine.has(suggestionKey(s)));
    const prev = (previous.data as TagPost[] | undefined) ?? null;
    const own = new Set(ownTags(posts, selfIds, [], 50).map((s) => s.term));
    const rising = new Set(risingTags(posts, prev, selfIds, 50).map((s) => s.term));
    return { yours, competitors, own, rising };
  }, [latest.data, previous.data, brands.data, watched]);
  return {
    ...groups,
    hasPull: !!pulls.data?.latest,
    hasSelf: !!brands.data?.some((b) => b.is_self),
  };
}

export type IdeasRow = {
  ideas: Idea[];
  creditsUsed: number;
  madeAt: string;
  madeBy: string | null;
};
export type IdeasError = "rate_limited" | "failed";

/**
 * Blip's ideas (10 Dec): hashtags and checked subreddits from the brand's pillars and voice, saved per client
 * for the team (community_ideas). Only made when a person presses the button (community-ideas: Groq is free;
 * checking a real subreddit costs 1 credit, at most 3 a press).
 */
export function useBlipIdeas(clientId: string | null) {
  const qc = useQueryClient();
  const key = [...communityKey(clientId), "ideas"];
  const saved = useQuery({
    queryKey: key,
    enabled: !!clientId,
    queryFn: async (): Promise<IdeasRow | null> => {
      const { data, error } = await supabase
        .from("community_ideas")
        .select("ideas, credits_used, made_at, made_by")
        .eq("client_id", clientId!)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        ideas: (data.ideas ?? []) as Idea[],
        creditsUsed: data.credits_used as number,
        madeAt: data.made_at as string,
        madeBy: (data.made_by as string | null) ?? null,
      };
    },
  });
  // This person's answer, in case saving it for the team failed.
  const [mine, setMine] = useState<IdeasRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<IdeasError | null>(null);
  const [unchecked, setUnchecked] = useState(0);

  async function run() {
    if (!clientId || busy) return;
    setBusy(true);
    setError(null);
    const res = await callFunction<{
      ideas: Idea[];
      creditsUsed: number;
      madeAt: string;
      unchecked: number;
    }>("community-ideas", { clientId });
    if (res.ok) {
      await qc.invalidateQueries({ queryKey: key });
      setMine({ ...res.data, madeBy: null });
      setUnchecked(res.data.unchecked ?? 0);
    } else setError(res.status === 429 ? "rate_limited" : "failed");
    setBusy(false);
  }
  const fromTeam = saved.data ?? null;
  const row = fromTeam && (!mine || fromTeam.madeAt >= mine.madeAt) ? fromTeam : mine;
  return { row, loading: saved.isPending && !!clientId, busy, error, unchecked, run };
}

export type TrendsError = "insufficient" | "rate_limited" | "failed";

/** The team's Google Trends checks for a client from the last 7 days, newest first (community_trends). */
export function useTrendsChecks(clientId: string | null) {
  return useQuery({
    queryKey: [...communityKey(clientId), "trends"],
    enabled: !!clientId,
    queryFn: async (): Promise<TrendsCheck[]> => {
      const since = new Date(Date.now() - TRENDS_KEEP_DAYS * 86_400_000).toISOString();
      const { data, error } = await supabase
        .from("community_trends")
        .select("keyword, rising, low_volume, credits_used, checked_at, checked_by")
        .eq("client_id", clientId!)
        .gte("checked_at", since)
        .order("checked_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((r) => ({
        keyword: r.keyword as string,
        rising: (r.rising ?? []) as TrendsCheck["rising"],
        lowVolume: !!r.low_volume,
        creditsUsed: r.credits_used as number,
        checkedAt: r.checked_at as string,
        checkedBy: (r.checked_by as string | null) ?? null,
      }));
    },
  });
}

/**
 * Google Trends (19f, opt-in, 5 credits a check). Checks are shared by the team for 7 days (community_trends,
 * 9 Dec): a keyword someone already checked is shown from there for free; the function also answers it free.
 * Shows the newest check until the person picks or runs another.
 */
export function useGoogleTrends(clientId: string | null) {
  const qc = useQueryClient();
  const saved = useTrendsChecks(clientId);
  const [shown, setShown] = useState<string | null>(null);
  // This person's last answer, in case saving it for the team failed (it was paid for: still show it).
  const [mine, setMine] = useState<TrendsCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TrendsError | null>(null);

  const checks = (saved.data ?? []).filter((c) => trendsFresh(c));
  const pick = shown
    ? (checks.find((c) => c.keyword === shown) ?? (mine?.keyword === shown ? mine : null))
    : null;
  const check = pick ?? checks[0] ?? null;
  /** The team's saved check for this keyword, if any (free to show). */
  const savedFor = (raw: string) => {
    const key = trendsKeyFor(raw);
    return key ? (checks.find((c) => c.keyword === key) ?? null) : null;
  };

  async function run(keyword: string) {
    if (!clientId || busy) return;
    setError(null);
    const already = savedFor(keyword);
    if (already) {
      setShown(already.keyword);
      return;
    }
    setBusy(true);
    const res = await callFunction<TrendsCheck>("community-trends", { clientId, keyword });
    if (res.ok) {
      // Refresh the team's list first, so the new check is there when it's shown.
      await qc.invalidateQueries({ queryKey: [...communityKey(clientId), "trends"] });
      setMine(res.data);
      setShown(res.data.keyword);
      setBusy(false);
      return;
    }
    setBusy(false);
    const code = res.data?.error;
    setError(
      code === "insufficient" ? "insufficient" : res.status === 429 ? "rate_limited" : "failed",
    );
  }
  return { check, checks, busy, error, run, savedFor };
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
