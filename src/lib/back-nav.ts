// Back navigation (4 Dec 2026): a post opened from somewhere (Posts, a chat, a calendar card, a notification)
// shows "‹ Posts" / "‹ Chat" / "‹ Calendar"… and goes back there, to the same filter and scroll. The page you
// came from is passed in the link's state; the browser's back button does the same thing. Pure: tested in
// back-nav.test.ts.
import { appPathOf } from "./client-path";

export type Back = { label: string; to: string };

const NAMES: [RegExp, string][] = [
  [/^\/studio\/posts/, "Posts"],
  [/^\/studio\/chats/, "Chats"],
  [/^\/studio\/chat\//, "Chat"],
  [/^\/studio(\/|$)/, "Studio"],
  [/^\/overview/, "Overview"],
  [/^\/instagram/, "Instagram"],
  [/^\/tiktok/, "TikTok"],
  [/^\/linkedin/, "LinkedIn"],
  [/^\/facebook/, "Facebook"],
  [/^\/x(\/|$)/, "X"],
  [/^\/youtube/, "YouTube"],
  [/^\/competitors/, "Competitors"],
  [/^\/calendar/, "Calendar"],
  [/^\/ideas/, "Idea board"],
  [/^\/brand/, "Brand"],
  [/^\/notifications/, "Notifications"],
  [/^\/settings/, "Settings"],
  [/^\/usage/, "Usage"],
  [/^\/more/, "More"],
];

/** "/c/acme-studio/studio/posts" → "Posts"; a page we don't name → "Back". */
export function pageName(pathname: string): string {
  const p = appPathOf(pathname);
  return NAMES.find(([re]) => re.test(p))?.[1] ?? "Back";
}

/** The state a link to a post carries: where you are now (path and filter), named. */
export function backState(location: { pathname: string; search: string }): { back: Back } {
  return {
    back: { label: pageName(location.pathname), to: `${location.pathname}${location.search}` },
  };
}

/** The back link's target from the page's state, else the fallback (a link from outside, a reload). */
export function backFrom(state: unknown, fallback: Back): { back: Back; fromState: boolean } {
  const b = (state as { back?: Partial<Back> } | null)?.back;
  return b && typeof b.label === "string" && typeof b.to === "string" && b.to.startsWith("/")
    ? { back: { label: b.label, to: b.to }, fromState: true }
    : { back: fallback, fromState: false };
}
