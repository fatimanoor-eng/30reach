// The list of logged work (29 Dec 2026, Figma section 15: 25j Community › Logged, 25k the report's "Logged this week",
// M25c–e the phone): every log of one week with its platform, what was done, the link (a new tab), the day, the time
// spent, the screenshot (opens big), the star (= highlight, anyone on the team), and Edit / Delete on your own logs.
// Nothing changes once that week's report is finalized. The same rules as the database (logRights,
// 20261228030000_community_logs_own.sql).
import { ExternalLink, Lock, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../../../components/Button";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { useToast } from "../../../components/toast-context";
import { LOG_ICON, LogWorkDialog } from "./LogWorkDialog";
import { FINALIZED_LOG, logErrorText, useDeleteLog, useShotUrls, useUpdateLog } from "./report-api";
import { type CommunityLog, linkLabel, logMeta, logRights, PLATFORM_LABEL } from "./report-rules";

const iconButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink disabled:pointer-events-none disabled:opacity-40 md:size-9";

export function LoggedList({
  logs,
  me,
  finalized,
  name,
  thisWeek,
  onLog,
}: {
  /** One week's logs, in the order to show them (weekLogList). */
  logs: CommunityLog[];
  me: string | null;
  /** That week's report is finalized: read only. */
  finalized: boolean;
  /** A teammate's first name ("Former member" for a removed account). */
  name: (id: string | null) => string;
  /** The week is the current one ("Nothing logged this week" / "that week"). */
  thisWeek: boolean;
  /** "+ Log": opens Log work. */
  onLog: () => void;
}) {
  const toast = useToast();
  const update = useUpdateLog();
  const remove = useDeleteLog();
  const [editing, setEditing] = useState<CommunityLog | null>(null);
  const [deleting, setDeleting] = useState<CommunityLog | null>(null);
  const [viewing, setViewing] = useState<{ url: string; what: string } | null>(null);
  const paths = useMemo(() => logs.map((l) => l.shot_path).filter((p): p is string => !!p), [logs]);
  const shots = useShotUrls(paths);

  function star(log: CommunityLog) {
    update.mutate(
      { id: log.id, patch: { highlight: !log.highlight } },
      {
        onError: (err) =>
          toast.show({ title: logErrorText(err, "Couldn’t save that. Try again."), pose: "error" }),
      },
    );
  }

  function confirmDelete() {
    if (!deleting) return;
    remove.mutate(deleting, {
      onSuccess: () => {
        toast.show({ title: "Log deleted", pose: "success" });
        setDeleting(null);
      },
      onError: (err) => {
        toast.show({
          title: logErrorText(err, "Couldn’t delete that. Try again."),
          pose: "error",
        });
        setDeleting(null);
      },
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {finalized && (
        <p className="flex items-center gap-2 text-small text-muted">
          <Lock size={14} aria-hidden="true" className="shrink-0" />
          {FINALIZED_LOG}
        </p>
      )}
      {logs.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-card border border-line bg-surface px-4 py-8 text-center">
          <h3 className="text-body font-medium">
            Nothing logged {thisWeek ? "this" : "that"} week
          </h3>
          <p className="text-body-sm text-muted">
            Add a DM, a group post or a comment you made outside 30reach.
          </p>
          <Button
            variant="secondary"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={onLog}
            className="mt-1"
          >
            Log
          </Button>
        </div>
      ) : (
        <ul
          aria-label="Logged work"
          className="flex flex-col overflow-hidden rounded-card border border-line bg-surface"
        >
          {logs.map((log) => {
            const rights = logRights(log, me, finalized);
            const Icon = LOG_ICON[log.platform];
            const shot = log.shot_path ? shots.data?.get(log.shot_path) : undefined;
            const who = rights.mine ? "You" : name(log.created_by);
            const short = log.what.length > 40 ? `${log.what.slice(0, 39)}…` : log.what;
            return (
              <li
                key={log.id}
                data-testid="logged-row"
                className="flex flex-col gap-1 border-t border-line py-3 pr-2 pl-4 first:border-t-0 md:flex-row md:items-center md:gap-3.5 md:py-3.5 md:pr-3"
              >
                <div className="flex min-w-0 flex-1 gap-2.5 md:gap-3.5">
                  <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <p className="text-body-sm break-words">
                      <span className="sr-only">{PLATFORM_LABEL[log.platform]}: </span>
                      {log.what}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2.5 text-small text-muted">
                      <span>{logMeta(log, who)}</span>
                      {log.url && (
                        <a
                          href={log.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 max-w-full min-w-0 items-center gap-1 text-ink underline underline-offset-2 hover:text-muted-strong md:min-h-0"
                        >
                          <span className="truncate">{linkLabel(log.url)}</span>
                          <ExternalLink size={12} aria-hidden="true" className="shrink-0" />
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 pl-6.5 md:pl-0">
                  {log.shot_path && (
                    <button
                      type="button"
                      onClick={() => shot && setViewing({ url: shot, what: log.what })}
                      disabled={!shot}
                      aria-label={`See the screenshot of “${short}”`}
                      className="mr-auto size-11 shrink-0 overflow-hidden rounded-control border border-line bg-soft md:mr-1"
                    >
                      {shot && (
                        <img
                          src={shot}
                          alt=""
                          className="size-full object-cover"
                          // A file that's gone (cleaned up) leaves the tile plain, not a broken image.
                          onError={(e) => (e.currentTarget.style.visibility = "hidden")}
                        />
                      )}
                    </button>
                  )}
                  <span aria-hidden="true" className="flex-1 md:hidden" />
                  <button
                    type="button"
                    aria-pressed={log.highlight}
                    disabled={!rights.canStar}
                    onClick={() => star(log)}
                    aria-label={`Highlight “${short}” in the week’s report`}
                    title={log.highlight ? "Highlighted in the week report" : "Highlight it"}
                    className={iconButton}
                  >
                    <Star
                      size={16}
                      aria-hidden="true"
                      strokeWidth={2}
                      className={log.highlight ? "fill-flash text-ink" : ""}
                    />
                  </button>
                  {rights.canEdit && (
                    <button
                      type="button"
                      onClick={() => setEditing(log)}
                      aria-label={`Edit “${short}”`}
                      className={iconButton}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                  )}
                  {rights.canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleting(log)}
                      aria-label={`Delete “${short}”`}
                      className={iconButton}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <LogWorkDialog open={!!editing} log={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => !remove.isPending && setDeleting(null)}
        title="Delete this log?"
        description={
          deleting?.shot_path
            ? "It stops counting in the week report, and its screenshot is deleted too."
            : "It stops counting in the week report."
        }
        confirmLabel={remove.isPending ? "Deleting…" : "Delete log"}
        onConfirm={confirmDelete}
        busy={remove.isPending}
      />
      <ResponsiveDialog
        open={!!viewing}
        onClose={() => setViewing(null)}
        title="Screenshot"
        description={viewing?.what}
        size="xl"
        cancelLabel="Close"
      >
        {viewing && (
          <img
            src={viewing.url}
            alt={`Screenshot: ${viewing.what}`}
            className="max-h-[70dvh] w-full rounded-tile border border-line object-contain"
          />
        )}
      </ResponsiveDialog>
    </div>
  );
}
