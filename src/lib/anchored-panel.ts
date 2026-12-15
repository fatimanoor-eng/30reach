import { type RefObject, useLayoutEffect } from "react";

export type Rect = { top: number; bottom: number; left: number; right: number };
export type Side = "below" | "above";
export type Align = "start" | "end" | "center" | "stretch";

const MARGIN = 8;

/**
 * Where a floating panel goes next to its trigger (17 Dec 2026: menus cut off on a table's last row).
 * `prefer` side first; the other side when the panel doesn't fit there and has more room. The panel is kept
 * 8 px inside the window and gets a max height for the side it's on (it scrolls past that).
 */
export function placePanel(
  trigger: Rect,
  panel: { width: number; height: number },
  view: { width: number; height: number },
  { prefer = "below", align = "end", gap = 4 }: { prefer?: Side; align?: Align; gap?: number } = {},
): { top: number; left: number; width?: number; maxHeight: number; side: Side } {
  const below = view.height - trigger.bottom - gap - MARGIN;
  const above = trigger.top - gap - MARGIN;
  const fits = (s: Side) => panel.height <= (s === "below" ? below : above);
  const other: Side = prefer === "below" ? "above" : "below";
  const room = (s: Side) => (s === "below" ? below : above);
  const side = fits(prefer) || room(prefer) >= room(other) ? prefer : other;
  const maxHeight = Math.max(0, room(side));
  const height = Math.min(panel.height, maxHeight);
  const top = side === "below" ? trigger.bottom + gap : trigger.top - gap - height;

  const width = align === "stretch" ? trigger.right - trigger.left : panel.width;
  const wanted =
    align === "end"
      ? trigger.right - width
      : align === "center"
        ? (trigger.left + trigger.right) / 2 - width / 2
        : trigger.left;
  const left = Math.max(MARGIN, Math.min(wanted, view.width - width - MARGIN));
  return { top, left, ...(align === "stretch" ? { width } : {}), maxHeight, side };
}

/**
 * Shows `panelRef` in the browser's top layer (the popover API) so no table, card or drawer can clip it, and
 * keeps it beside `anchorRef` on scroll and resize. The panel stays where it is in the DOM: Tab order, Esc and
 * "click outside" work as before. The panel needs `popover="manual"`; without the API (jsdom) it is fixed only.
 */
export function useAnchoredPanel(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
  options: { prefer?: Side; align?: Align; gap?: number } = {},
) {
  const { prefer, align, gap } = options;
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    if (typeof panel.showPopover === "function" && !panel.matches(":popover-open"))
      panel.showPopover();
    const place = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      panel.style.maxHeight = "";
      const p = placePanel(
        anchor.getBoundingClientRect(),
        { width: panel.offsetWidth, height: panel.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
        { prefer, align, gap },
      );
      Object.assign(panel.style, {
        position: "fixed",
        inset: "auto",
        margin: "0",
        top: `${p.top}px`,
        left: `${p.left}px`,
        maxHeight: `${p.maxHeight}px`,
        overflowY: "auto",
        ...(p.width !== undefined ? { width: `${p.width}px` } : {}),
      });
      panel.dataset.side = p.side;
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchorRef, panelRef, prefer, align, gap]);
}
