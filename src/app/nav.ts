import {
  Calendar,
  Check,
  LayoutGrid,
  Lightbulb,
  MessageSquare,
  Palette,
  SlidersVertical,
  Users,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import type { ComponentType } from "react";
import {
  FacebookIcon,
  InstagramIcon,
  LinkedInIcon,
  TikTokIcon,
  XIcon,
  YouTubeIcon,
} from "../components/icons/BrandIcons";
import type { Platform } from "../lib/platforms";

type IconComponent = LucideIcon | ComponentType<{ size?: number | string; className?: string }>;

export type NavItem = {
  to: string;
  label: string;
  icon: IconComponent;
  /** Platform pages are shown only when a competitor has an account there (Slice 16b). */
  platform?: Platform;
};

/** Sidebar + icon rail (Figma 6897:126). One list for both layouts. */
export const navSections: { label: string; items: NavItem[] }[] = [
  {
    label: "Research",
    items: [
      { to: "/overview", label: "Overview", icon: LayoutGrid },
      { to: "/instagram", label: "Instagram", icon: InstagramIcon, platform: "instagram" },
      { to: "/tiktok", label: "TikTok", icon: TikTokIcon, platform: "tiktok" },
      { to: "/linkedin", label: "LinkedIn", icon: LinkedInIcon, platform: "linkedin" },
      { to: "/facebook", label: "Facebook", icon: FacebookIcon, platform: "facebook" },
      { to: "/x", label: "X", icon: XIcon, platform: "x" },
      { to: "/youtube", label: "YouTube", icon: YouTubeIcon, platform: "youtube" },
      { to: "/competitors", label: "Competitors", icon: Users },
    ],
  },
  {
    label: "Plan",
    items: [
      { to: "/calendar", label: "Calendar", icon: Calendar },
      { to: "/ideas", label: "Idea board", icon: Lightbulb },
    ],
  },
  // Brand & Studio (Figma 18a, 19e): Studio shows "set up the brand first" until Look + Voice are confirmed.
  {
    label: "Create",
    items: [
      { to: "/brand", label: "Brand", icon: Palette },
      { to: "/studio", label: "Studio", icon: WandSparkles },
      // Review, Part 1 (Figma 22d): upload a post, preview it per platform, add it to a review link.
      { to: "/review", label: "Review", icon: Check },
    ],
  },
  // Community (Slice 19, Figma 21a): proactive engagement, team only (every route is behind RequireTeam).
  {
    label: "Engage",
    items: [{ to: "/community", label: "Community", icon: MessageSquare }],
  },
];

/** Mobile bottom tabs (Figma M02). `match` = routes that light the tab up. */
export const mobileTabs: (NavItem & { match: string[] })[] = [
  { to: "/overview", label: "Overview", icon: LayoutGrid, match: ["/overview"] },
  {
    to: "/instagram",
    label: "Social",
    icon: InstagramIcon,
    match: ["/instagram", "/tiktok", "/linkedin", "/facebook", "/x", "/youtube"],
  },
  { to: "/calendar", label: "Calendar", icon: Calendar, match: ["/calendar"] },
  { to: "/ideas", label: "Ideas", icon: Lightbulb, match: ["/ideas"] },
  {
    to: "/more",
    label: "More",
    icon: SlidersVertical,
    match: ["/more", "/competitors", "/settings", "/brand", "/studio", "/review", "/community"],
  },
];

export function isActive(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Sidebar / rail sections with platform pages nobody has an account on left out (Slice 16b). */
export function visibleNavSections(visible: readonly Platform[]) {
  return navSections.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.platform || visible.includes(item.platform)),
  }));
}

/** The mobile Social tab opens the first platform someone has an account on (Instagram if none). */
export function socialTabTarget(visible: readonly Platform[]): string {
  return `/${visible[0] ?? "instagram"}`;
}

/** "/facebook" → "facebook"; anything else → undefined. */
export function platformOfPath(pathname: string): Platform | undefined {
  const first = pathname.split("/")[1];
  return navSections[0].items.find((i) => i.platform && i.to === `/${first}`)?.platform;
}

/**
 * Live review test (3 Dec 2026): the platform pages sit in one collapsible "Platforms" group, where the first
 * platform page was (between Overview and Competitors). No platforms visible → no group.
 */
export type NavEntry = { kind: "item"; item: NavItem } | { kind: "platforms"; items: NavItem[] };

export function navEntries(items: readonly NavItem[]): NavEntry[] {
  const platforms = items.filter((i) => i.platform);
  const out: NavEntry[] = [];
  for (const item of items) {
    if (!item.platform) out.push({ kind: "item", item });
    else if (item === platforms[0]) out.push({ kind: "platforms", items: platforms });
  }
  return out;
}

/**
 * Is the Platforms group open? Closed by default; open by itself on a platform page. A toggle by the person
 * wins on the page it was made on; off platform pages it stays as they left it.
 */
export function platformsOpen(
  onPlatform: boolean,
  pathname: string,
  toggle: { open: boolean; at: string } | null,
): boolean {
  if (toggle && toggle.at === pathname) return toggle.open;
  return onPlatform || (toggle?.open ?? false);
}
