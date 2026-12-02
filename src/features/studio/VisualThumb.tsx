import { VisualSvg } from "./render/VisualSvg";
import { useSpecUrls } from "./studio-api";
import { toVisual, type VisualSpec } from "./visual-spec";

/** A post's first slide (or `slide`), drawn from its spec: thumbnails everywhere (19a, 09, 19h, M27). */
export function VisualThumb({
  spec,
  slide = 0,
  className = "",
}: {
  spec: VisualSpec;
  slide?: number;
  className?: string;
}) {
  const urls = useSpecUrls([spec]);
  return <VisualSvg visual={toVisual(spec, slide, urls.data)} className={className} />;
}
