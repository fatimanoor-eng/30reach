// Notifications (N1): writing them from server functions (service role). Never throws: a notification
// problem must not break a pull or a credits reading. Rules live in notify-logic.ts.
import type { CreditsMeter } from "../credits/logic.ts";
import {
  creditsLowDetail,
  creditsLowThreshold,
  dedupeKey,
  type NotificationType,
  pullFinishedDetail,
} from "./notify-logic.ts";
import type { SupabaseClient } from "./server.ts";

export type NotificationRow = {
  recipient_id: string;
  actor_id?: string | null;
  client_id?: string | null;
  type: NotificationType;
  card_id?: string | null;
  idea_id?: string | null;
  pull_id?: string | null;
  comment_id?: string | null;
  title?: string | null;
  detail?: string | null;
  link?: string | null;
  dedupe_key?: string | null;
};

/** Insert, skipping any already sent (same recipient + dedupe_key). */
export async function insertNotifications(admin: SupabaseClient, rows: NotificationRow[]) {
  if (!rows.length) return;
  try {
    const { error } = await admin
      .from("notifications")
      .upsert(rows, { onConflict: "recipient_id,dedupe_key", ignoreDuplicates: true });
    if (error) console.error(`notifications: insert failed (${error.code ?? "unknown"})`);
  } catch (e) {
    console.error(`notifications: insert failed (${(e as Error).name})`);
  }
}

/** "Firecrawl credits are low" to every active admin, once per threshold per billing period. */
export async function notifyCreditsLow(admin: SupabaseClient, meter: CreditsMeter) {
  const threshold = creditsLowThreshold(meter.remaining, meter.plan);
  if (!threshold) return;
  try {
    const { data } = await admin
      .from("profiles")
      .select("id")
      .eq("role", "admin")
      .is("disabled_at", null);
    await insertNotifications(
      admin,
      ((data ?? []) as { id: string }[]).map((a) => ({
        recipient_id: a.id,
        type: "credits_low",
        title: "Firecrawl credits are low",
        detail: creditsLowDetail(meter.remaining, meter.resetsAt),
        link: "/usage",
        dedupe_key: dedupeKey.creditsLow(meter.periodStart, threshold),
      })),
    );
  } catch (e) {
    console.error(`notifications: credits check failed (${(e as Error).name})`);
  }
}

/** "Your pull finished" to the person who started it (a Blip notice: no actor). */
export async function notifyPullFinished(
  admin: SupabaseClient,
  o: {
    pullId: string;
    clientId: string;
    startedBy: string | null;
    status: string;
    posts: number;
    brands: number;
    credits: number;
  },
) {
  if (!o.startedBy) return;
  await insertNotifications(admin, [
    {
      recipient_id: o.startedBy,
      client_id: o.clientId,
      type: "pull_finished",
      pull_id: o.pullId,
      title: o.status === "failed" ? "Your pull didn’t finish" : "Your pull finished",
      detail: pullFinishedDetail(o),
      link: "/overview",
      dedupe_key: dedupeKey.pullFinished(o.pullId),
    },
  ]);
}
