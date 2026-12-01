import { Drawer } from "../../components/Drawer";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { formatClock, formatShortDate } from "../../lib/format";
import { useBrandHistory } from "./brand-api";
import { historyLine } from "./brand-rules";

/**
 * Brand history (B3; no Figma frame, 18h's annotation: "a note in the brand history records who applied
 * what"). Newest first: starter looks, edits, confirmations, scans and what was used from a re-scan.
 * The last 200 events are kept.
 */
export function BrandHistoryDrawer({
  open,
  onClose,
  clientId,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string;
}) {
  const history = useBrandHistory(clientId, open);
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Brand history"
      description="Who changed what, newest first."
    >
      {history.isError ? (
        <LoadError title="Couldn’t load the history" onRetry={() => void history.refetch()} />
      ) : history.isPending ? (
        <div aria-busy="true" aria-label="Loading the history" className="flex flex-col gap-2">
          <SkeletonCard className="h-14" />
          <SkeletonCard className="h-14" />
        </div>
      ) : history.data.length === 0 ? (
        <p className="text-body-sm text-muted">Nothing yet.</p>
      ) : (
        <ol className="flex flex-col divide-y divide-line">
          {history.data.map((e) => {
            const line = historyLine(e);
            return (
              <li key={e.id} className="flex flex-col gap-0.5 py-3">
                <span className="text-body-sm">{line.text}</span>
                {line.more && <span className="text-small text-muted">{line.more}</span>}
                <time dateTime={e.created_at} className="mono-label text-muted">
                  {formatShortDate(e.created_at)} · {formatClock(e.created_at)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
    </Drawer>
  );
}
