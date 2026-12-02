import { useMemo } from "react";
import { useBrandFonts } from "../../brand/fonts";
import { drawingText, layoutVisual } from "./layout";
import { canvasMeasure, clearMeasureCache } from "./measure";
import type { Visual } from "./spec";
import { toSvg } from "./svg";

/**
 * A visual on screen: the same SVG the exports use, scaled to its box. Hidden until the brand fonts have
 * loaded (≤ 4 s), so text is never measured or shown in a fallback font (decision 5, 1 Dec).
 */
export function VisualSvg({ visual, className = "" }: { visual: Visual; className?: string }) {
  const ready = useBrandFonts([visual.brand.fonts.heading, visual.brand.fonts.body]);
  const { svg, label } = useMemo(() => {
    if (!ready) return { svg: "", label: "" };
    clearMeasureCache();
    const d = layoutVisual(visual, canvasMeasure);
    // The wrapper is the image (with the words as its name); the SVG inside is hidden from screen readers.
    return { svg: toSvg(d).replace("<svg ", '<svg aria-hidden="true" '), label: drawingText(d) };
  }, [ready, visual]);
  return (
    <div
      role="img"
      aria-label={label || "Post preview"}
      aria-busy={!ready || undefined}
      className={`overflow-hidden [&>svg]:block [&>svg]:h-auto [&>svg]:w-full ${className}`}
      // The SVG is built from escaped text (svg.ts esc), never raw HTML.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
