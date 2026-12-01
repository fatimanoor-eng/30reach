// Settings → Notifications: your own in-app switches (notification_settings; RLS: only your row).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../lib/auth/auth-context";
import { supabase } from "../../lib/supabase";
import type { NotificationType } from "./notify-format";
import { IN_APP_COLUMNS, inAppColumn, inAppSettings, type InAppSettings } from "./notify-settings";

export const NOTIFICATION_SETTINGS_KEY = ["notification_settings"] as const;

export function useNotificationSettings() {
  const { status, user } = useAuth();
  return useQuery({
    queryKey: [...NOTIFICATION_SETTINGS_KEY, user?.id],
    enabled: status === "team" && !!user,
    queryFn: async (): Promise<InAppSettings> => {
      const { data, error } = await supabase
        .from("notification_settings")
        .select(IN_APP_COLUMNS.join(", "))
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return inAppSettings(data as Record<string, unknown> | null);
    },
  });
}

/**
 * Switch one type on or off. Shows the change at once and puts it back if saving fails.
 * Update first; no row yet → create it (an upsert would also rewrite user_id, which people can't).
 */
export function useSetInApp() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const key = [...NOTIFICATION_SETTINGS_KEY, user?.id];
  return useMutation({
    mutationFn: async ({ type, on }: { type: NotificationType; on: boolean }) => {
      if (!user) throw new Error("signed_out");
      const patch = { [inAppColumn(type)]: on, updated_at: new Date().toISOString() };
      const updated = await supabase
        .from("notification_settings")
        .update(patch)
        .eq("user_id", user.id)
        .select("user_id");
      if (updated.error) throw updated.error;
      if (updated.data?.length) return;
      const inserted = await supabase
        .from("notification_settings")
        .insert({ user_id: user.id, ...patch });
      if (!inserted.error) return;
      // Another tab created the row first: change it.
      if (inserted.error.code !== "23505") throw inserted.error;
      const retry = await supabase
        .from("notification_settings")
        .update(patch)
        .eq("user_id", user.id);
      if (retry.error) throw retry.error;
    },
    onMutate: async ({ type, on }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<InAppSettings>(key);
      queryClient.setQueryData<InAppSettings>(key, (s) => (s ? { ...s, [type]: on } : s));
      return { before, type };
    },
    onError: (_e, { type }, ctx) => {
      // Put back only this switch (another one may have been changed meanwhile).
      const was = ctx?.before?.[type];
      if (was !== undefined)
        queryClient.setQueryData<InAppSettings>(key, (s) => (s ? { ...s, [type]: was } : s));
    },
  });
}
