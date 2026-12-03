import { useCallback, useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import type { Platform } from "../../lib/platforms";
import type { Filters } from "./metrics";
import { type SavedPull, useSavedPulls } from "./useOverviewData";
import { useClientPath } from "../../lib/useClient";

/**
 * Date range lives in the URL (?days=7) so a view can be shared and survives a reload. Brand pills stay
 * in the shared selection context (Overview ↔ Instagram ↔ TikTok ↔ LinkedIn). 7 and 30 days, plus 90 days
 * only when the latest pull covers 90 (3 Dec: picked in the Refresh picker, pulls.window_days). ?days=90
 * without one falls back to 30. Platform is not a filter: it's the page (/overview = All, /instagram, …).
 */
export function useOverviewFilters() {
  const [params, setParams] = useSearchParams();
  const saved = useSavedPulls();
  const raw = params.get("days");
  const loaded = !!saved.data;
  const can90 = coversLong(saved.data?.latest);
  const days: Filters["days"] = raw === "7" ? 7 : raw === "90" && can90 ? 90 : 30;
  // Polish #19: anything but 7 (or 90 with a 90-day pull) isn't kept in the URL while 30 days are shown.
  // ?days=90 waits for the saved pull to load before it's dropped.
  useEffect(() => {
    if (raw === null || raw === "7" || (raw === "90" && (can90 || !loaded))) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("days");
        return next;
      },
      { replace: true },
    );
  }, [raw, can90, loaded, setParams]);

  return {
    days,
    /** The latest pull covers 90 days: the "90 days" option shows. */
    can90,
    setDays: (d: Filters["days"]) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (d === 30) next.delete("days");
          else next.set("days", String(d));
          return next;
        },
        { replace: true },
      ),
  };
}

/**
 * Ask Blip's range (3 Dec): 90 when the page shows 90 days (which needs a 90-day pull), else 30 as before.
 * Read-only: Blip never changes the page's URL.
 */
export function useBlipDays(): 30 | 90 {
  const [params] = useSearchParams();
  const saved = useSavedPulls();
  return params.get("days") === "90" && coversLong(saved.data?.latest) ? 90 : 30;
}

/** Did this pull read 90 days back? (Pulls made before 3 Dec have window_days 30.) */
export const coversLong = (pull: Pick<SavedPull, "window_days"> | null | undefined) =>
  (pull?.window_days ?? 30) >= 90;

export type PlatformPage = "all" | Platform;
const PATH: Record<PlatformPage, string> = {
  all: "/overview",
  instagram: "/instagram",
  tiktok: "/tiktok",
  linkedin: "/linkedin",
  facebook: "/facebook",
  x: "/x",
  youtube: "/youtube",
};

/**
 * All / Instagram / TikTok / LinkedIn / Facebook / X / YouTube switch = navigation. Keeps the date range (query string); the brand
 * selection lives in context, so it carries over on its own.
 */
export function usePlatformNav() {
  const navigate = useNavigate();
  const { search } = useLocation();
  const path = useClientPath();
  // Drops ?posts=all: the expanded post list belongs to the page you're leaving.
  return (to: PlatformPage) => navigate(path(platformHref(to, search)));
}

/**
 * Link to a platform page with the current query string (date range) kept, plus extra params —
 * e.g. { posts: "all" } opens Top posts expanded. Brand selection is in context, so it carries over.
 */
export function platformHref(
  to: PlatformPage,
  search: string,
  extra: Record<string, string> = {},
): string {
  const params = new URLSearchParams(search);
  params.delete("platform");
  params.delete("posts");
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  const qs = params.toString();
  return `${PATH[to]}${qs ? `?${qs}` : ""}`;
}

/**
 * Polish #19: the sidebar, rail and tabs keep a 7-day view when they go to another Research page
 * (Overview, Instagram, TikTok…). Other pages get their link as it is.
 */
export function useKeepDays() {
  const [params] = useSearchParams();
  const seven = params.get("days") === "7";
  return useCallback(
    (to: string) => (seven && Object.values(PATH).includes(to) ? `${to}?days=7` : to),
    [seven],
  );
}
