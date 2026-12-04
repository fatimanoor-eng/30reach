import type { ReactNode } from "react";

/**
 * Opens and closes its content smoothly (3 Dec): height and fade, 200 ms, ease. No animation with reduced
 * motion. Closed, the content stays in the page but is hidden from screen readers and the keyboard (inert),
 * so nothing inside can be tabbed to.
 */
export function Collapse({
  open,
  id,
  innerClassName = "",
  children,
}: {
  open: boolean;
  id?: string;
  /** e.g. room for things that stick out (the rail's active bar), since the content is clipped while it moves. */
  innerClassName?: string;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      aria-hidden={!open || undefined}
      inert={!open}
      className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none ${
        open ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0"
      }`}
    >
      <div className={`min-h-0 overflow-hidden ${innerClassName}`}>{children}</div>
    </div>
  );
}
