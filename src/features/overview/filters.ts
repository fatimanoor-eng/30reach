import { useCallback, useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import type { Platform } from "../../lib/platforms";
import type { Filters } from "./metrics";
import { useClientPath } from "../../lib/useClient";

/**
 * Date range lives in the URL (?days=7) so a view can be shared and survives a reload. Brand pills stay
 * in the shared selection context (Overview ↔ Instagram ↔ TikTok ↔ LinkedIn). Only 7 and 30 days: pulls
 * cover 30 days (90 is shown disabled). Platform is not a filter: it's the page (/overview = All,
 * /instagram, /tiktok, /linkedin).
 */
export function useOverviewFilters() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("days");
  const days: Filters["days"] = raw === "7" ? 7 : 30;
  // Polish #19: "?days=90" (or anything but 7) isn't kept in the URL while 30 days are shown.
  useEffect(() => {
    if (raw === null || raw === "7") return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("days");
        return next;
      },
      { replace: true },
    );
  }, [raw, setParams]);

  return {
    days,
    setDays: (d: 7 | 30) =>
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

export const NINETY_DAYS_TOOLTIP = "Needs a 90-day pull, coming later";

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
