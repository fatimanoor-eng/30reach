// Notifications (N1): the last 30 days for you, live through Realtime, and marking them read.
// RLS returns only your own rows (and Realtime applies the same rules).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { subDays } from "date-fns";
import { useEffect } from "react";
import { useAuth } from "../../lib/auth/auth-context";
import { supabase } from "../../lib/supabase";
import type { NotificationRow } from "./notify-format";

export const NOTIFICATIONS_KEY = ["notifications"] as const;
/** 20a footer: "LAST 30 DAYS". */
export const NOTIFICATION_DAYS = 30;
const LIMIT = 100;

const COLUMNS =
  "id, type, actor_id, client_id, card_id, idea_id, comment_id, title, detail, link, read_at, created_at, actor:profiles!notifications_actor_id_fkey(full_name, email)";

export function useNotifications() {
  const { status, user } = useAuth();
  return useQuery({
    queryKey: [...NOTIFICATIONS_KEY, user?.id],
    enabled: status === "team" && !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select(COLUMNS)
        .eq("recipient_id", user!.id)
        .gte("created_at", subDays(new Date(), NOTIFICATION_DAYS).toISOString())
        .order("created_at", { ascending: false })
        .limit(LIMIT);
      if (error) throw error;
      return (data ?? []) as unknown as NotificationRow[];
    },
  });
}

export const unreadCount = (rows: NotificationRow[] | undefined) =>
  (rows ?? []).filter((n) => !n.read_at).length;

/**
 * New notifications arrive without a refresh: one Realtime subscription for the whole app (AppShell),
 * filtered to your own rows; any change reloads the list.
 */
export function useNotificationsLive() {
  const { status, user } = useAuth();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (status !== "team" || !user) return;
    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${user.id}`,
        },
        () => void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [status, user, queryClient]);
}

/** Mark one (ids = [id]) or all unread ones read. Updates the list at once, then saves. */
export function useMarkRead() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const key = [...NOTIFICATIONS_KEY, user?.id];
  return useMutation({
    mutationFn: async (ids: string[]) => {
      if (!ids.length) return;
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .in("id", ids)
        .is("read_at", null);
      if (error) throw error;
    },
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<NotificationRow[]>(key);
      const now = new Date().toISOString();
      queryClient.setQueryData<NotificationRow[]>(key, (rows) =>
        rows?.map((n) => (ids.includes(n.id) && !n.read_at ? { ...n, read_at: now } : n)),
      );
      return { before };
    },
    onError: (_e, _ids, ctx) => {
      if (ctx?.before) queryClient.setQueryData(key, ctx.before);
    },
  });
}
