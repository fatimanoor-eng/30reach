// Self-audit (2 Dec 2026): keep the client's self row (competitors.is_self) in step with its accounts in
// Client settings (client_platforms). Runs on every Refresh, preview included (0 credits), so a changed
// account is pulled next time with no trigger and no extra screen.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.118.0";
import { PLATFORMS, STATUS_COLUMN, TARGET_COLUMN } from "../_shared/pull-logic.ts";
import { type ClientPlatformRow, selfColumns, selfPlatforms } from "../_shared/self-logic.ts";

type Client = {
  name: string;
  short_name: string | null;
  initials: string | null;
  logo_path: string | null;
};

const initialsOf = (c: Client) =>
  (c.initials?.trim() || c.name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2) || "ME")
    .slice(0, 3)
    .toUpperCase();

/**
 * Creates, updates or clears the self row. A client with no readable accounts and no self row yet gets
 * none (nothing to pull); an existing row keeps its old posts and just stops being pulled.
 * Returns false only when the database refused (the pull still goes ahead without "You").
 */
export async function syncSelf(
  admin: SupabaseClient,
  clientId: string,
  client: Client,
  rows: readonly ClientPlatformRow[],
): Promise<boolean> {
  const cols = selfColumns(rows);
  const { data: existing, error } = await admin
    .from("competitors")
    .select(`id, ${PLATFORMS.map((p) => TARGET_COLUMN[p]).join(", ")}`)
    .eq("client_id", clientId)
    .eq("is_self", true)
    .maybeSingle();
  if (error) return false;

  const brand = {
    short_name: client.short_name,
    initials: initialsOf(client),
    logo_path: client.logo_path,
  };
  if (!existing) {
    if (selfPlatforms(cols).length === 0) return true;
    const row = { client_id: clientId, is_self: true, name: client.name, ...brand, ...cols };
    const first = await admin.from("competitors").insert(row);
    // A competitor already has the client's exact name (unique per client): tell them apart.
    if (first.error?.code === "23505")
      return !(await admin.from("competitors").insert({ ...row, name: `${client.name} (You)` }))
        .error;
    return !first.error;
  }

  // A changed account is checked again by the pull itself (its status resets; not_found is set there).
  const old = existing as unknown as Record<string, string | null>;
  const statuses: Record<string, string> = {};
  for (const p of PLATFORMS)
    if (old[TARGET_COLUMN[p]] !== cols[TARGET_COLUMN[p]]) statuses[STATUS_COLUMN[p]] = "unchecked";
  const youtubeChanged = old.youtube_handle !== cols.youtube_handle;
  const { error: updateError } = await admin
    .from("competitors")
    .update({
      ...brand,
      ...cols,
      ...statuses,
      ...(youtubeChanged ? { youtube_channel_id: null, youtube_subscribers: null } : {}),
    })
    .eq("id", (existing as unknown as { id: string }).id);
  return !updateError;
}
