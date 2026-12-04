import { format, isToday, isYesterday } from "date-fns";
import { Button } from "../../components/Button";
import { Drawer } from "../../components/Drawer";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { versionLine } from "./maker-logic";
import { useVersions, type VersionRow } from "./studio-api";
import { VisualThumb } from "./VisualThumb";
import type { VisualSpec } from "./visual-spec";

function dayLabel(d: Date): string {
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  return format(d, "EEE d MMM");
}

/**
 * 19i History (was "Versions"; renamed 4 Dec 2026 so "versions" means other platforms): every option pick, edit (merged per person within 5 minutes) and restore, newest first,
 * by day. Restore saves that version again as the newest one, so the current version stays in the list.
 */
export function VersionsDrawer({
  open,
  onClose,
  visualId,
  onRestore,
}: {
  open: boolean;
  onClose: () => void;
  visualId: string;
  onRestore: (spec: VisualSpec, at: Date) => void;
}) {
  const versions = useVersions(visualId, open);
  const list = versions.data ?? [];
  const groups: { label: string; rows: VersionRow[] }[] = [];
  for (const v of list) {
    const label = dayLabel(new Date(v.updated_at));
    const last = groups[groups.length - 1];
    if (last?.label === label) last.rows.push(v);
    else groups.push({ label, rows: [v] });
  }

  return (
    <Drawer open={open} onClose={onClose} title="History" backLabel="Post">
      {versions.isError ? (
        <LoadError title="Couldn’t load the history" onRetry={() => void versions.refetch()} />
      ) : versions.isPending ? (
        <div aria-busy="true" aria-label="Loading versions" className="flex flex-col gap-3">
          <SkeletonCard className="h-16" />
          <SkeletonCard className="h-16" />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h3 className="mb-2 ui-label text-muted">{g.label}</h3>
              <ol className="flex flex-col gap-1">
                {g.rows.map((v) => {
                  const current = v.id === list[0]?.id;
                  const at = new Date(v.updated_at);
                  return (
                    <li
                      key={v.id}
                      className={`flex items-center gap-3 rounded-card p-2 ${current ? "bg-soft" : ""}`}
                    >
                      <VisualThumb spec={v.spec} className="w-12 shrink-0 rounded-md" />
                      <span className="min-w-0 flex-1">
                        <span className="block mono-label">{format(at, "HH:mm")}</span>
                        <span className="block text-body-sm">{versionLine(v)}</span>
                      </span>
                      {current ? (
                        <span className="ui-label">Current</span>
                      ) : (
                        <Button variant="secondary" onClick={() => onRestore(v.spec, at)}>
                          Restore
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          <p className="text-body-sm text-muted">
            Restoring keeps the current version too, so nothing is lost.
          </p>
        </div>
      )}
    </Drawer>
  );
}
