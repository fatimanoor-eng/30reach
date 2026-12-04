import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { backState } from "../../lib/back-nav";
import { PageHeader } from "../../app/PageHeader";
import { Avatar } from "../../components/Avatar";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { CloseButton } from "../../components/CloseButton";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SkeletonRows } from "../../components/Skeleton";
import { initialsFor } from "../../lib/auth/domain";
import { useClientPath, useClients, useClientSlug } from "../../lib/useClient";
import {
  groupByDay,
  isFromBlip,
  isMention,
  type NotificationRow,
  noteLine,
  rowParts,
  rowText,
  targetOf,
  timeLabel,
} from "./notify-format";
import { NOTIFICATION_SETTINGS_ID } from "./notify-settings";
import { NOTIFICATION_DAYS, unreadCount, useMarkRead, useNotifications } from "./useNotifications";

type Tab = "all" | "mentions";

/**
 * Notifications list (Figma 20a popover; M24 phone page). Today / Earlier, unread rows tinted with a dot,
 * a click opens the thing (switching client if needed) and marks it read.
 * `variant="page"`: M24 (segmented tabs, header and "Mark all read" come from the page).
 */
export function NotificationsPanel({
  variant = "popover",
  onNavigate,
  onClose,
}: {
  variant?: "popover" | "page";
  onNavigate?: () => void;
  /** The popover's close X (3 Dec). */
  onClose?: () => void;
}) {
  const list = useNotifications();
  const markRead = useMarkRead();
  const clients = useClients();
  const slug = useClientSlug();
  const path = useClientPath();
  const location = useLocation();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("all");

  const rows = useMemo(() => list.data ?? [], [list.data]);
  const mentions = rows.filter(isMention);
  const shown = tab === "mentions" ? mentions : rows;
  const unread = unreadCount(rows);
  const clientById = useMemo(
    () => new Map((clients.data ?? []).map((c) => [c.id, c])),
    [clients.data],
  );

  const open = (n: NotificationRow) => {
    if (!n.read_at) markRead.mutate([n.id]);
    const to = targetOf(n, (id) => clientById.get(id)?.slug, slug);
    onNavigate?.();
    // 4 Dec: the post (or card) opened names where you came from ("‹ Notifications", "‹ Overview").
    if (to) navigate(to, { state: backState(location) });
  };
  const markAll = () => markRead.mutate(rows.filter((n) => !n.read_at).map((n) => n.id));

  const tabs =
    variant === "page" ? (
      <SegmentedControl<Tab>
        label="Show"
        value={tab}
        onChange={setTab}
        options={[
          { value: "all", label: `All ${rows.length}` },
          { value: "mentions", label: `Mentions ${mentions.length}` },
        ]}
      />
    ) : (
      <div role="tablist" aria-label="Show" className="flex gap-5 px-6">
        {(
          [
            ["all", `All ${rows.length}`],
            ["mentions", `Mentions ${mentions.length}`],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={`-mb-px border-b-2 pb-2.5 ui-label transition-colors ${
              tab === value ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    );

  let body;
  if (list.isPending) {
    body = (
      <div className="px-6 py-5" aria-busy="true" aria-label="Loading notifications">
        <SkeletonRows count={4} />
      </div>
    );
  } else if (list.isError) {
    body = (
      <div role="alert" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
        <p className="text-body-sm text-muted">Couldn’t load notifications.</p>
        <Button variant="secondary" onClick={() => void list.refetch()}>
          Try again
        </Button>
      </div>
    );
  } else if (shown.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
        <BlipIdle still className="h-auto w-16" />
        <p className="text-body-sm font-medium">
          {tab === "mentions" ? "No mentions yet" : "You’re all caught up"}
        </p>
        <p className="max-w-72 text-small text-muted">
          {tab === "mentions"
            ? "When someone @mentions you on a card or idea, it shows up here."
            : "Mentions, comments, cards sent to you and finished pulls show up here."}
        </p>
      </div>
    );
  } else {
    body = groupByDay(shown).map((g) => (
      <section
        key={g.label}
        aria-label={g.label}
        className="[&:last-child_li:last-child]:border-b-0"
      >
        {variant === "popover" && (
          <h3 className="border-b border-line px-6 pt-4 pb-2.5 ui-label text-muted">{g.label}</h3>
        )}
        <ul>
          {g.rows.map((n) => (
            <li key={n.id} className="border-b border-line">
              <Row
                n={n}
                client={n.client_id ? clientById.get(n.client_id) : undefined}
                onOpen={() => open(n)}
                variant={variant}
              />
            </li>
          ))}
        </ul>
      </section>
    ));
  }

  if (variant === "page") {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader
          title="Notifications"
          actions={
            unread > 0 && (
              <button
                type="button"
                onClick={markAll}
                className="min-h-11 text-body-sm font-medium text-blue hover:underline"
              >
                Mark all read
              </button>
            )
          }
        />
        <div className="-mt-2 md:-mt-4">{tabs}</div>
        <div className="overflow-hidden rounded-card border border-line bg-surface">{body}</div>
        <div className="flex items-center justify-between gap-3">
          <Link
            to={`${path("/settings")}#${NOTIFICATION_SETTINGS_ID}`}
            className="inline-flex min-h-11 items-center text-body-sm font-medium text-blue hover:underline"
          >
            Notification settings
          </Link>
          <span className="mono-label text-muted">Last {NOTIFICATION_DAYS} days</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex max-h-[inherit] flex-col">
      <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4">
        <div className="flex items-center gap-2">
          <h2 className="text-card">Notifications</h2>
          {unread > 0 && (
            <span className="rounded-full bg-ink px-2 py-0.5 mono-label text-white">
              {unread} new
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {unread > 0 && (
            <button
              type="button"
              onClick={markAll}
              className="text-small text-muted hover:text-ink"
            >
              Mark all as read
            </button>
          )}
          {onClose && <CloseButton onClick={onClose} className="-my-2 -mr-3" />}
        </div>
      </div>
      <div className="border-b border-line">{tabs}</div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{body}</div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-3.5">
        <Link
          to={`${path("/settings")}#${NOTIFICATION_SETTINGS_ID}`}
          onClick={onNavigate}
          className="inline-flex items-center gap-1 text-small font-medium hover:underline"
        >
          Notification settings <ChevronRight size={14} aria-hidden="true" />
        </Link>
        <span className="mono-label text-muted">Last {NOTIFICATION_DAYS} days</span>
      </div>
    </div>
  );
}

function Row({
  n,
  client,
  onOpen,
  variant,
}: {
  n: NotificationRow;
  client?: { name: string; short_name?: string | null };
  onOpen: () => void;
  variant: "popover" | "page";
}) {
  const unread = !n.read_at;
  const where = client
    ? client.short_name || client.name
    : n.client_id
      ? "A client"
      : "All clients";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${unread ? "Unread. " : ""}${rowText(n)}. ${where}, ${timeLabel(n.created_at)}`}
      className={`flex w-full items-start gap-3 text-left transition-colors hover:bg-soft/60 ${
        variant === "page" ? "px-4 py-3.5" : "px-6 py-4"
      } ${unread ? "bg-bg/60" : ""}`}
    >
      {isFromBlip(n) ? (
        <span
          aria-hidden="true"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-soft"
        >
          <BlipIdle still className="h-auto w-5" />
        </span>
      ) : (
        <Avatar
          initials={initialsFor(n.actor?.full_name ?? null, n.actor?.email ?? "?")}
          tone="user"
          size="md"
        />
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-body-sm">
          {rowParts(n).map((p, i) => (
            <span
              key={i}
              className={
                p.tone === "strong" ? "font-medium" : p.tone === "muted" ? "text-muted" : ""
              }
            >
              {p.text}
            </span>
          ))}
        </span>
        {noteLine(n) && (
          <span className="mt-1 block text-body-sm break-words text-muted">{noteLine(n)}</span>
        )}
        <span className="mt-1 block mono-label text-muted">
          {where} · {timeLabel(n.created_at)}
        </span>
      </span>
      {unread && (
        <span
          aria-hidden="true"
          className={`mt-1.5 size-2 shrink-0 rounded-full ${variant === "page" ? "bg-blue" : "bg-ink"}`}
        />
      )}
    </button>
  );
}
