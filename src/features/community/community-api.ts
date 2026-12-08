// Community data (Slice 19). Watch terms: the team reads / adds / removes them directly (RLS is_team()).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import { useClient } from "../../lib/useClient";
import type { CommunityPlatform, TermKind, WatchTerm } from "./community-rules";

export type WatchTermRow = WatchTerm & {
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
};

const TERM_COLUMNS = "id, platform, kind, term, source, status, last_found_at, created_at";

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
 * Save the watchlist in one go (21b "Save and find posts"): add the new terms, remove the dropped ones.
 * Removing a term keeps the posts it found (their "Found via" label stays).
 */
export function useSaveWatchlist() {
  const client = useClient();
  const queryClient = useQueryClient();
  const clientId = client.data?.id;
  return useMutation({
    mutationFn: async ({ add, remove }: { add: NewTerm[]; remove: string[] }) => {
      if (!clientId) throw new Error("no_client");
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
          })),
        );
        if (error) throw error;
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["watch-terms", clientId] }),
  });
}
