// Settings → Notifications (1 Dec 2026): which types show in the bell, per person. Pure; tested in
// notify-settings.test.ts. The database skips a switched-off type (notifications_respect_settings).
import type { NotificationType } from "./notify-format";

/** notification_settings column for a type's in-app switch. */
export type InAppColumn = `inapp_${NotificationType}`;
export type InAppSettings = Record<NotificationType, boolean>;

export const inAppColumn = (type: NotificationType): InAppColumn => `inapp_${type}`;

/** The rows, in order. `adminOnly`: only admins get it, so only admins see its switch. */
export const NOTIFY_TYPES: {
  type: NotificationType;
  label: string;
  hint: string;
  adminOnly?: boolean;
}[] = [
  { type: "mention", label: "Mentions", hint: "Someone @mentions you on a card or idea." },
  {
    type: "comment",
    label: "Comments on your cards and ideas",
    hint: "On cards, ideas and Studio posts you made, sent or were asked to review.",
  },
  { type: "reply", label: "Replies to your comments", hint: "Someone replies to your comment." },
  {
    type: "card_sent",
    label: "Reviews: sent to you, and answers to yours",
    hint: "Someone asks you to approve a card or a Studio post, or answers a post you sent.",
  },
  {
    type: "pull_finished",
    label: "Pulls you started",
    hint: "When a pull you started finishes or stops.",
  },
  {
    type: "credits_low",
    label: "Credits low",
    hint: "Firecrawl credits reach 20% and 10% of the plan.",
    adminOnly: true,
  },
];

/** Everything on: the same as the table's defaults, and what someone without a row gets. */
export const IN_APP_DEFAULTS: InAppSettings = {
  mention: true,
  comment: true,
  reply: true,
  card_sent: true,
  pull_finished: true,
  credits_low: true,
};

export const IN_APP_COLUMNS = NOTIFY_TYPES.map((t) => inAppColumn(t.type));

/** A settings row (or none yet) → on / off per type. A missing or odd value falls back to the default. */
export function inAppSettings(
  row: Partial<Record<InAppColumn, unknown>> | null | undefined,
): InAppSettings {
  const out = { ...IN_APP_DEFAULTS };
  for (const { type } of NOTIFY_TYPES) {
    const v = row?.[inAppColumn(type)];
    if (typeof v === "boolean") out[type] = v;
  }
  return out;
}

/** The rows this person sees: credits low only for admins. */
export const visibleTypes = (isAdmin: boolean) =>
  NOTIFY_TYPES.filter((t) => isAdmin || !t.adminOnly);

/** The settings page section the bell's "Notification settings ›" opens. */
export const NOTIFICATION_SETTINGS_ID = "notifications";
