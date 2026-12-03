import { Bell } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { useClientPath } from "../../lib/useClient";
import { NotificationsPanel } from "./NotificationsPanel";
import { unreadCount, useNotifications } from "./useNotifications";

const GAP = 8;
const WIDTH = 420;

/** "3 unread notifications" / "Notifications" for the bell's name. */
function bellLabel(unread: number, failed = false) {
  if (failed) return "Notifications, couldn’t load";
  return unread ? `Notifications, ${unread} unread` : "Notifications";
}

/** The yellow count on the bell (20a). Polish #24: a grey "!" when they couldn't load. */
function Badge({ unread, failed = false }: { unread: number; failed?: boolean }) {
  if (failed)
    return (
      <span
        aria-hidden="true"
        className="absolute -top-0.5 -right-0.5 inline-flex size-4 items-center justify-center rounded-full bg-muted font-mono text-[11px] leading-none text-white"
      >
        !
      </span>
    );
  if (!unread) return null;
  return (
    <span
      aria-hidden="true"
      className="absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-flash px-1 font-mono text-[11px] leading-none text-ink"
    >
      {unread > 9 ? "9+" : unread}
    </span>
  );
}

/**
 * Bell + 20a popover for the desktop sidebar and the tablet rail. The panel opens beside the navigation,
 * near the top of the window (20a), in a portal so page content can't cover it. Esc or a click outside
 * closes it; opening a notification closes it too.
 */
export function NotificationBell({ className = "" }: { className?: string }) {
  const list = useNotifications();
  const unread = unreadCount(list.data);
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const toggle = () => {
    if (!open) {
      const nav = triggerRef.current?.closest("aside") ?? triggerRef.current;
      setLeft((nav?.getBoundingClientRect().right ?? 0) + GAP);
    }
    setOpen((o) => !o);
  };

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !triggerRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-label={bellLabel(unread, list.isError)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        className={`relative inline-flex size-9 items-center justify-center rounded-control text-sidebar-text transition-colors hover:bg-sidebar-2 hover:text-white ${
          open ? "bg-sidebar-2 text-white" : ""
        } ${className}`}
      >
        <Bell size={18} aria-hidden="true" />
        <Badge unread={unread} failed={list.isError} />
      </button>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label="Notifications"
            tabIndex={-1}
            style={{ left, width: WIDTH, maxWidth: `calc(100vw - ${left + 16}px)` }}
            className="fixed top-4 z-50 flex max-h-[min(720px,calc(100dvh-2rem))] flex-col overflow-hidden rounded-dialog border border-line bg-surface text-ink shadow-xl outline-none"
          >
            <NotificationsPanel onNavigate={() => setOpen(false)} onClose={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </>
  );
}

/** Phone app bar (M24): the bell opens the Notifications page. */
export function NotificationBellLink() {
  const list = useNotifications();
  const unread = unreadCount(list.data);
  const path = useClientPath();
  return (
    <Link
      to={path("/notifications")}
      aria-label={bellLabel(unread, list.isError)}
      className="relative inline-flex size-11 items-center justify-center rounded-control text-white"
    >
      <Bell size={20} aria-hidden="true" />
      <Badge unread={unread} failed={list.isError} />
    </Link>
  );
}
