import { useState } from "react";
import { useLocation } from "react-router";
import { appPathOf } from "../lib/client-path";
import { useVisiblePlatforms } from "../lib/useVisiblePlatforms";
import {
  mobileTabs,
  platformOfPath,
  platformsOpen,
  socialTabTarget,
  visibleNavSections,
} from "./nav";

/** Sidebar / rail sections for the current client: platform pages only where a competitor has an account. */
export function useNavSections() {
  const { pathname } = useLocation();
  return visibleNavSections(useVisiblePlatforms(platformOfPath(appPathOf(pathname))));
}

/** Mobile bottom tabs; the Social tab opens the first platform someone has an account on. */
export function useMobileTabs() {
  const target = socialTabTarget(useVisiblePlatforms());
  return mobileTabs.map((tab) => (tab.label === "Social" ? { ...tab, to: target } : tab));
}

/** The sidebar / rail "Platforms" group: closed by default, open by itself on a platform page (3 Dec). */
export function usePlatformsGroup() {
  const { pathname } = useLocation();
  const [toggle, setToggle] = useState<{ open: boolean; at: string } | null>(null);
  const open = platformsOpen(!!platformOfPath(appPathOf(pathname)), pathname, toggle);
  return { open, toggle: () => setToggle({ open: !open, at: pathname }) };
}
