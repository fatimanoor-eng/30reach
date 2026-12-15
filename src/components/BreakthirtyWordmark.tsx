// Review v2, Round E (15 Dec 2026): Breakthirty's wordmark for the client's review page (Figma 23g–23k top bar),
// taken from the Figma file. It draws in currentColor.
import type { SVGProps } from "react";
import { WORDMARK_PATHS, WORDMARK_VIEWBOX } from "./wordmark-paths";

export function BreakthirtyWordmark({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      role="img"
      aria-label="Breakthirty"
      viewBox={`0 0 ${WORDMARK_VIEWBOX.width} ${WORDMARK_VIEWBOX.height}`}
      fill="currentColor"
      className={className}
      {...props}
    >
      {WORDMARK_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
