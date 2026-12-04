import { useKeepDays } from "../features/overview/filters";
import { ChevronDown, Layers } from "lucide-react";
import { useId } from "react";
import { Link, NavLink } from "react-router";
import { Avatar } from "../components/Avatar";
import { BlipError, BlipIdle } from "../components/blip/BlipPoses";
import { LogoMark } from "../components/Logo";
import { Tooltip } from "../components/Tooltip";
import { NotificationBell } from "../features/notifications/NotificationBell";
import { useCurrentUser } from "../lib/auth/useCurrentUser";
import { useClientPath } from "../lib/useClient";
import { creditsSummary, useCredits } from "../lib/useCredits";
import { RailClientSwitcher } from "./ClientSwitcher";
import { Collapse } from "../components/Collapse";
import { navEntries, type NavItem } from "./nav";
import { useNavSections, usePlatformsGroup } from "./useNav";

const railButton =
  "relative inline-flex size-11 items-center justify-center rounded-control transition-colors";

/**
 * Tablet icon rail, 64 px (768–1199 px). Not drawn in Figma — agreed layout:
 * mark · client · nav icons (tooltips, yellow active bar) · Ask Blip · credits bar · avatar.
 */
export function IconRail({
  onAskBlip,
  className = "",
}: {
  onAskBlip: () => void;
  className?: string;
}) {
  const me = useCurrentUser();
  const credits = useCredits();
  const navSections = useNavSections();
  const path = useClientPath();
  const keepDays = useKeepDays(); // polish #19
  const platforms = usePlatformsGroup();
  const groupId = useId();
  const link = ({ to, label, icon: Icon }: NavItem) => (
    <li key={to}>
      <Tooltip side="right" content={label}>
        {(t) => (
          <NavLink
            to={path(keepDays(to))}
            aria-label={label}
            aria-describedby={t["aria-describedby"]}
            className={({ isActive }) =>
              `${railButton} ${
                isActive
                  ? "bg-sidebar-2 text-white before:absolute before:inset-y-2.5 before:-left-2.5 before:w-0.75 before:rounded-full before:bg-flash"
                  : "text-sidebar-text hover:bg-sidebar-2/60 hover:text-white"
              }`
            }
          >
            <Icon size={20} aria-hidden="true" />
          </NavLink>
        )}
      </Tooltip>
    </li>
  );

  return (
    <aside
      aria-label="Navigation rail"
      className={`on-dark sticky top-0 h-dvh w-16 shrink-0 flex-col items-center bg-sidebar py-5 text-white ${className}`}
    >
      <LogoMark className="h-auto w-8 text-white" />
      {/* Notifications N1: under the mark, like the sidebar's bell beside the logo; opens to the right. */}
      <NotificationBell className="mt-3 size-11" />

      <RailClientSwitcher />

      <nav aria-label="Main" className="mt-5 flex flex-col items-center gap-1">
        {navSections.map((section, i) => (
          <ul key={section.label} className="flex flex-col items-center gap-1">
            {i > 0 && <li aria-hidden="true" className="my-2 h-px w-8 bg-sidebar-line" />}
            {navEntries(section.items).map((e) =>
              e.kind === "item" ? (
                link(e.item)
              ) : (
                // 3 Dec: the platform pages in one group, closed unless you're on one.
                <li key="platforms" className="flex flex-col items-center gap-1">
                  <Tooltip side="right" content="Platforms">
                    {(t) => (
                      <button
                        type="button"
                        aria-label="Platforms"
                        aria-expanded={platforms.open}
                        aria-controls={groupId}
                        aria-describedby={t["aria-describedby"]}
                        onClick={platforms.toggle}
                        className={`${railButton} text-sidebar-text hover:bg-sidebar-2/60 hover:text-white`}
                      >
                        <Layers size={20} aria-hidden="true" />
                        <ChevronDown
                          size={10}
                          aria-hidden="true"
                          className={`absolute right-0.5 bottom-1 transition-transform motion-reduce:transition-none ${platforms.open ? "rotate-180" : ""}`}
                        />
                      </button>
                    )}
                  </Tooltip>
                  <Collapse open={platforms.open} id={groupId} innerClassName="-mx-3 px-3">
                    <ul className="flex flex-col items-center gap-1 rounded-control bg-sidebar-2/40 py-1">
                      {e.items.map(link)}
                    </ul>
                  </Collapse>
                </li>
              ),
            )}
          </ul>
        ))}
      </nav>

      <div className="mt-auto flex flex-col items-center gap-4">
        <Tooltip side="right" content="Ask Blip  /">
          {(t) => (
            <button
              type="button"
              onClick={onAskBlip}
              aria-label="Ask Blip"
              aria-keyshortcuts="/"
              aria-describedby={t["aria-describedby"]}
              className={`${railButton} border border-sidebar-line hover:bg-sidebar-2`}
            >
              <BlipIdle className="h-auto w-7" />
            </button>
          )}
        </Tooltip>

        <Tooltip
          side="right"
          content={
            credits.status === "error"
              ? `${creditsSummary(credits)} · click to retry`
              : creditsSummary(credits)
          }
        >
          {(t) => {
            const ready = credits.status === "ready" ? credits.credits : null;
            // 3 Dec: a count only; the meter, reset date and history are on Usage.
            const meter = (
              <span className="font-mono text-label">{ready ? ready.remaining : "—"}</span>
            );
            return credits.status === "error" ? (
              <button
                type="button"
                onClick={credits.retry}
                aria-label="Couldn't load Firecrawl credits. Retry"
                aria-describedby={t["aria-describedby"]}
                className="flex flex-col items-center gap-1.5 rounded-control px-2 py-1 hover:bg-sidebar-2"
              >
                {/* Blip/Error in place of the empty bar: the reading failed. */}
                <BlipError className="h-auto w-8" />
                <span className="font-mono text-label">—</span>
              </button>
            ) : (
              // 17: the rail's credits meter opens Usage.
              <Link
                to={path("/usage")}
                aria-label={`${creditsSummary(credits)}. Open Usage`}
                aria-describedby={t["aria-describedby"]}
                className="flex flex-col items-center gap-1.5 rounded-control px-2 py-1 hover:bg-sidebar-2"
              >
                <div
                  role="meter"
                  aria-label="Firecrawl credits left"
                  aria-valuemin={0}
                  aria-valuemax={ready ? Math.max(ready.plan, ready.remaining) : 0}
                  aria-valuenow={ready?.remaining ?? 0}
                  aria-valuetext={creditsSummary(credits)}
                  aria-busy={credits.status === "loading" || undefined}
                  className="flex flex-col items-center gap-1.5"
                >
                  {meter}
                </div>
              </Link>
            );
          }}
        </Tooltip>

        <Tooltip side="right" content={`${me.name} · Settings`}>
          {(t) => (
            <Link
              to={path("/settings")}
              aria-label={`${me.name}, settings`}
              aria-describedby={t["aria-describedby"]}
              className="rounded-full"
            >
              <Avatar initials={me.initials} tone="user" size="md" />
            </Link>
          )}
        </Tooltip>
      </div>
    </aside>
  );
}
