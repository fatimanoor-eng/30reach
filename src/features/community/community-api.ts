// Community data (Slice 19). Watch terms: the team reads / adds / removes them directly (RLS is_team()).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import { useClient } from "../../lib/useClient";
import type { CommunityPost, CommunityRun, CommunityStatus } from "./community-feed";
import type { CommunityPlatform, TermKind, TermSort, WatchTerm } from "./community-rules";

export type WatchTermRow = WatchTerm & {
  sort: TermSort;
  source: "person" | "blip";
  status: "unchecked" | "ok" | "not_found";
  last_found_at: string | null;
  created_at: string;
};

export type NewTerm = {
  platform: CommunityPlatform;
  kind: TermKind;
  term: string;
  source?: "person" | "blip";
  sort?: TermSort;
};

const TERM_COLUMNS = "id, platform, kind, term, sort, source, status, last_found_at, created_at";

export function useWatchTerms() {
  const client = useClient();
  const clientId = client.data?.id;
  return useQuery({
    queryKey: ["watch-terms", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("watch_terms")
        .select(TERM_COLUMNS)
        .eq("client_id", clientId!)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as WatchTermRow[];
    },
  });
}

/** Database errors as one line for the watchlist. */
export function termErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
): string {
  if (error?.code === "23505") return "That one is already on the watchlist.";
  if (error?.message?.includes("too_many_terms"))
    return "The watchlist is full (20). Remove one to add another.";
  return "Couldn’t save the watchlist. Nothing was lost; try again.";
}

/**
 * Save the watchlist in one go (21b "Save and find posts"): add the new terms, remove the dropped ones, and
 * save Newest / Top on the ones that changed (10 Dec). Removing a term keeps the posts it found.
 */
export function useSaveWatchlist() {
  const client = useClient();
  const queryClient = useQueryClient();
  const clientId = client.data?.id;
  return useMutation({
    mutationFn: async ({
      add,
      remove,
      resort = [],
    }: {
      add: NewTerm[];
      remove: string[];
      resort?: { id: string; sort: TermSort }[];
    }) => {
      if (!clientId) throw new Error("no_client");
      for (const sort of ["newest", "top"] as const) {
        const ids = resort.filter((r) => r.sort === sort).map((r) => r.id);
        if (!ids.length) continue;
        const { error } = await supabase.from("watch_terms").update({ sort }).in("id", ids);
        if (error) throw error;
      }
      if (remove.length) {
        const { error } = await supabase.from("watch_terms").delete().in("id", remove);
        if (error) throw error;
      }
      if (add.length) {
        const { error } = await supabase.from("watch_terms").insert(
          add.map((t) => ({
            client_id: clientId,
            platform: t.platform,
            kind: t.kind,
            term: t.term,
            source: t.source ?? "person",
            sort: t.sort ?? "newest",
          })),
        );
        if (error) throw error;
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["watch-terms", clientId] }),
  });
}

// ───────────────────────────────────────────── feed (Slice 19d)

const POST_COLUMNS =
  "id, platform, url, author, author_name, community, title, body, likes, comments, posted_at, thumb_path, " +
  "found_via, first_found_at, status, status_by, status_at, draft, comment_text, reply_url, highlight, outcome, " +
  "shot_path";
/** Posts are kept 14 days (new / skipped) or 90 days (commented): a few hundred at most per client. */
const POST_LIMIT = 1000;

export const communityKey = (clientId: string | null | undefined) =>
  ["community", clientId] as const;
export const postsKey = (clientId: string | null | undefined) =>
  [...communityKey(clientId), "posts"] as const;

/** Every kept post of the current client (the page filters, sorts and tallies them in the browser). */
export function useCommunityPosts() {
  const client = useClient();
  const clientId = client.data?.id;
  return useQuery({
    queryKey: postsKey(clientId),
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("community_posts")
        .select(POST_COLUMNS)
        .eq("client_id", clientId!)
        .order("first_found_at", { ascending: false })
        .limit(POST_LIMIT);
      if (error) throw error;
      return (data ?? []) as unknown as CommunityPost[];
    },
  });
}

/** The latest finished Find posts (feed footer: "Found 18 posts on 8 Dec, 14:20 · 8 credits"). */
export function useLastCommunityRun() {
  const client = useClient();
  const clientId = client.data?.id;
  return useQuery({
    queryKey: [...communityKey(clientId), "last-run"],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("community_runs")
        .select("status, found, credits_used, finished_at")
        .eq("client_id", clientId!)
        .neq("status", "running")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as CommunityRun | null;
    },
  });
}

/**
 * Mark as commented / Skip / back to New (set_community_status records who and when). Optimistic: the post
 * moves tab at once and moves back if the database refuses.
 */
export function useSetCommunityStatus() {
  const client = useClient();
  const queryClient = useQueryClient();
  const clientId = client.data?.id;
  const key = postsKey(clientId);
  return useMutation({
    mutationFn: async ({
      id,
      status,
      comment,
    }: {
      id: string;
      status: CommunityStatus;
      me: string | null;
      /** Mark as commented: the text that was copied (kept on the post as comment_text). */
      comment?: string;
    }) => {
      const { error } = await supabase.rpc("set_community_status", {
        p_post: id,
        p_status: status,
        ...(comment ? { p_comment: comment.slice(0, 2000) } : {}),
      });
      if (error) throw error;
    },
    onMutate: async ({ id, status, me }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<CommunityPost[]>(key);
      queryClient.setQueryData<CommunityPost[]>(key, (list) =>
        list?.map((p) =>
          p.id === id
            ? {
                ...p,
                status,
                status_by: status === "new" ? null : me,
                status_at: status === "new" ? null : new Date().toISOString(),
              }
            : p,
        ),
      );
      return { before };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.before) queryClient.setQueryData(key, ctx.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/** After draft-comment: the post in the cached feed carries its new draft (reopening it costs nothing). */
export function useRememberDraft() {
  const client = useClient();
  const queryClient = useQueryClient();
  const key = postsKey(client.data?.id);
  return (postId: string, draft: CommunityPost["draft"]) =>
    queryClient.setQueryData<CommunityPost[]>(key, (list) =>
      list?.map((p) => (p.id === postId ? { ...p, draft } : p)),
    );
}

/**
 * Week report (25a): the link to your reply and the star, on a commented post (set_community_extras). Optimistic,
 * like the status: the panel shows the change at once and goes back if the database refuses.
 */
export function useSetCommunityExtras() {
  const client = useClient();
  const queryClient = useQueryClient();
  const key = postsKey(client.data?.id);
  return useMutation({
    mutationFn: async ({
      id,
      replyUrl,
      highlight,
    }: {
      id: string;
      replyUrl: string | null;
      highlight: boolean;
    }) => {
      const { error } = await supabase.rpc("set_community_extras", {
        p_post: id,
        p_reply_url: replyUrl ?? "",
        p_highlight: highlight,
      });
      if (error) throw error;
    },
    onMutate: async ({ id, replyUrl, highlight }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<CommunityPost[]>(key);
      queryClient.setQueryData<CommunityPost[]>(key, (list) =>
        list?.map((p) => (p.id === id ? { ...p, reply_url: replyUrl, highlight } : p)),
      );
      return { before };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.before) queryClient.setQueryData(key, ctx.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/** Week report (25d): a starred post's outcome and screenshot (set_community_highlight). */
export function useSetPostHighlight() {
  const client = useClient();
  const queryClient = useQueryClient();
  const key = postsKey(client.data?.id);
  return useMutation({
    mutationFn: async ({
      id,
      outcome,
      shotPath,
    }: {
      id: string;
      outcome: string | null;
      shotPath: string | null;
    }) => {
      const { error } = await supabase.rpc("set_community_highlight", {
        p_post: id,
        p_outcome: outcome ?? "",
        p_shot_path: shotPath ?? "",
      });
      if (error) throw error;
    },
    onMutate: async ({ id, outcome, shotPath }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<CommunityPost[]>(key);
      queryClient.setQueryData<CommunityPost[]>(key, (list) =>
        list?.map((p) => (p.id === id ? { ...p, outcome, shot_path: shotPath } : p)),
      );
      return { before };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.before) queryClient.setQueryData(key, ctx.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}
