import { NotificationsPanel } from "./NotificationsPanel";

/** Notifications as a page (Figma M24): the phone bell opens it; it also works at any width. */
export function NotificationsPage() {
  return (
    <div className="mx-auto max-w-160">
      <NotificationsPanel variant="page" />
    </div>
  );
}
