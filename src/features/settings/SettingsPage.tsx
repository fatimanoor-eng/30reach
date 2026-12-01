import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { useProfile } from "../../lib/auth/useProfile";
import { useClientSlug } from "../../lib/useClient";
import { AccountCard } from "./AccountCard";
import { DataCard } from "./DataCard";
import { TeamCard } from "./TeamCard";
import { DemoClientCard } from "./DemoClientCard";
import { NotificationsCard } from "./NotificationsCard";
import { NOTIFICATION_SETTINGS_ID } from "../notifications/notify-settings";
import { UsageLinkCard } from "./UsageLinkCard";

/**
 * 13 Settings (desktop) / More → Settings (phones, single column). Desktop: Team + Data on the
 * left, Free-tier usage + Account in a 440 px column on the right. Below 1200 px: one column.
 * Admin-only actions (roles, remove access, clear pull) are also refused by the server.
 * Notifications (1 Dec 2026) sits under Data; it's per person, so it shows without a client too.
 * `#notifications` (the bell's "Notification settings ›") scrolls to it.
 */
export function SettingsPage() {
  const profile = useProfile();
  const isAdmin = profile.data?.role === "admin";
  const [now] = useState(() => Date.now()); // "2 days ago" etc. from one page time
  // No active client (UI fixes, 25 Nov): /settings opens outside the shell, without the per-client cards.
  const hasClient = !!useClientSlug();
  useScrollToSection(NOTIFICATION_SETTINGS_ID);
  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <TeamCard isAdmin={isAdmin} now={now} />
          {hasClient && <DataCard isAdmin={isAdmin} />}
          <NotificationsCard isAdmin={isAdmin} />
        </div>
        <div className="flex flex-col gap-4 xl:w-110 xl:shrink-0">
          {hasClient && <UsageLinkCard />}
          <DemoClientCard />
          <AccountCard isAdmin={isAdmin} />
        </div>
      </div>
    </>
  );
}

/**
 * `#id` in the URL: bring that section into view. The cards above it load at different speeds and change
 * height, so it follows the section for a moment (≤ 1.5 s) and stops as soon as the person scrolls.
 */
function useScrollToSection(id: string) {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== `#${id}`) return;
    const el = document.getElementById(id);
    if (!el) return;
    const show = () => el.scrollIntoView({ block: "start" });
    show();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(show);
    observer?.observe(document.body);
    const events = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    let timer = 0;
    const stop = () => {
      observer?.disconnect();
      window.clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, stop);
    };
    timer = window.setTimeout(stop, 1500);
    for (const e of events) window.addEventListener(e, stop, { passive: true });
    return stop;
  }, [hash, id]);
}
