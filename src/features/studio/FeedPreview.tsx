// 19c "In the feed" (4 Dec 2026): the feed mock for the post's platform, and under it how it sits next to
// competitors' posts (from the Brand page's look of the latest pull; left out until there is one).
import { usePullLook } from "../brand/look-api";
import { useSavedPulls } from "../overview/useOverviewData";
import { feedLine } from "./feed-logic";
import { FeedMock } from "./FeedMock";
import type { VisualFormat, VisualSpec } from "./visual-spec";

export function FeedPreview({
  spec,
  caption,
  platform,
  format,
}: {
  spec: VisualSpec;
  caption?: string | null;
  platform?: string | null;
  format?: VisualFormat | null;
}) {
  const pulls = useSavedPulls();
  const look = usePullLook(pulls.data?.latest?.id);
  const line = feedLine(spec, look.data?.brands);
  return (
    <div className="flex flex-col items-center gap-4">
      <FeedMock spec={spec} caption={caption} platform={platform} format={format} />
      {line && <p className="max-w-90 text-center ui-label text-muted">{line}</p>}
    </div>
  );
}
