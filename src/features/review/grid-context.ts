// Review v2, Round F (15 Dec 2026): the real profile grid for the post and platform on screen. The page (team editor
// or client link) builds it once; the profile views (tiles, the posts under this one, followers) and the
// "On 28 Dec / After all 4" switch read it. Without it (the kits page) the views show this post and grey tiles.
import { createContext, useContext, useMemo, useState } from "react";
import {
  type GridData,
  type GridItem,
  type GridMode,
  profileGrid,
} from "../../../supabase/functions/_shared/profile-grid";
import { afterLabel, onLabel, pulledLine, showSwitch } from "./grid-rules";
import type { PreviewMedia } from "./identity";

export type ProfileGridState = {
  items: GridItem<PreviewMedia>[];
  /** Grey tiles after the items (only when nothing real is shown). */
  fill: number;
  followers: number | null;
  mode: GridMode;
  setMode: (mode: GridMode) => void;
  onLabel: string;
  /** null: no switch (this is the link's only post on the platform). */
  afterLabel: string | null;
  /** "From your accounts, pulled 3 days ago" (null: no pulled posts shown). */
  pulled: string | null;
};

export const ProfileGridContext = createContext<ProfileGridState | null>(null);
export const useProfileGrid = () => useContext(ProfileGridContext);

/** One of the link's other posts on this platform, with whether that platform's version is approved. */
export type GridLinkPost = {
  key: string;
  date: string | null;
  caption: string;
  media: PreviewMedia | null;
  approved: boolean;
};

export function useGridState({
  current,
  link,
  data,
  who,
}: {
  current: { key: string; date: string | null; caption: string };
  link: readonly GridLinkPost[];
  /** From review-public `profile` (client) or the team's query; undefined while loading or if it failed. */
  data: GridData | undefined;
  /** "your" (the client) or the client's name (the team). */
  who: string;
}): ProfileGridState {
  const [mode, setMode] = useState<GridMode>("on");
  return useMemo(() => {
    const { items, fill } = profileGrid<PreviewMedia>({
      current: { ...current, media: null },
      link,
      approved: data?.approved ?? [],
      real: data?.real ?? [],
      mode,
    });
    const count = link.length + 1;
    return {
      items,
      fill,
      followers: data?.followers ?? null,
      mode,
      setMode,
      onLabel: onLabel(current.date),
      afterLabel: showSwitch(count) ? afterLabel(count) : null,
      pulled: items.some((t) => t.source === "real")
        ? pulledLine(data?.pulled_at ?? null, who)
        : null,
    };
    // current is rebuilt each render: depend on its parts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.key, current.date, current.caption, link, data, mode, who]);
}
