import { ChevronLeft } from "lucide-react";
import type { MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { type Back, backFrom } from "../lib/back-nav";

/**
 * "‹ Posts" (4 Dec): back to the page this one was opened from (named by the link's state), else `fallback`.
 * When that page is the previous entry in the history, it goes back (so the filter and the scroll position
 * come back too, like the browser's back button); otherwise it opens the page.
 */
export function BackLink({
  fallback,
  onClick,
  className = "",
}: {
  fallback: Back;
  /** Runs first; call e.preventDefault() to handle it (the phone maker steps back through its steps). */
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  className?: string;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { back, fromState } = backFrom(location.state, fallback);
  return (
    <Link
      to={back.to}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
        if (fromState && idx > 0) {
          e.preventDefault();
          navigate(-1);
        }
      }}
      className={`-ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-body-sm text-muted hover:text-ink md:min-h-8 ${className}`}
    >
      <ChevronLeft size={16} aria-hidden="true" />
      {back.label}
    </Link>
  );
}
