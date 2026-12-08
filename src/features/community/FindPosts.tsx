import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/Button";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { creditsOf, formatNumber } from "../../lib/format";
import {
  findCostLine,
  type FindProgress,
  findStart,
  type FindStartResponse,
} from "./community-find";

const TITLE = "Find new posts?";

/** "Find posts" in the page header; "Finding posts… 2 of 5" while it runs. */
export function FindPostsButton({
  progress,
  onClick,
}: {
  progress: FindProgress | null;
  onClick: () => void;
}) {
  return (
    <Button
      onClick={onClick}
      disabled={progress !== null}
      aria-busy={progress !== null || undefined}
      icon={<RefreshCw size={16} aria-hidden="true" className={progress ? "animate-spin" : ""} />}
    >
      {progress ? `Finding posts… ${progress.done} of ${progress.total}` : "Find posts"}
    </Button>
  );
}

type Preview =
  | { kind: "ready"; data: FindStartResponse }
  | { kind: "running"; runId: string }
  | { kind: "busy"; status: "pull_running" | "other_running"; clientName: string }
  | { kind: "error"; code: string };

/** 21a "Find posts": the cost first (live balance, 0 credits), then start. */
export function FindPostsDialog({
  clientId,
  open,
  onClose,
  onStarted,
}: {
  clientId: string;
  open: boolean;
  onClose: () => void;
  onStarted: (runId: string, taskIds?: number[]) => void;
}) {
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const preview = useQuery({
    queryKey: ["community-preview", clientId],
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: async (): Promise<Preview> => {
      const res = await findStart(clientId, true);
      if (res.ok) return { kind: "ready", data: res.data };
      const d = res.data ?? {};
      if (res.status === 409 && d.status === "running" && typeof d.runId === "string")
        return { kind: "running", runId: d.runId };
      if (res.status === 409 && (d.status === "pull_running" || d.status === "other_running"))
        return {
          kind: "busy",
          status: d.status,
          clientName: typeof d.clientName === "string" ? d.clientName : "Another client",
        };
      return { kind: "error", code: typeof d.error === "string" ? d.error : `http_${res.status}` };
    },
  });

  async function start() {
    setStarting(true);
    setStartError(null);
    const res = await findStart(clientId);
    setStarting(false);
    if (res.ok && res.data.status === "started" && res.data.runId) {
      return onStarted(res.data.runId, res.data.taskIds);
    }
    const d = res.ok ? null : res.data;
    if (d?.status === "running" && typeof d.runId === "string") return onStarted(d.runId);
    if (res.ok && res.data.status === "insufficient") {
      setStartError("Not enough credits left this month.");
      return void preview.refetch();
    }
    setStartError("Couldn’t start. Try again.");
  }

  const p = preview.data;
  const close = () => {
    setStartError(null);
    onClose();
  };

  if (p?.kind === "running") {
    return (
      <ResponsiveDialog
        open={open}
        onClose={close}
        title="Find posts is already running"
        description="Someone started it a moment ago. Carry it on here; nothing is fetched twice."
        primary={{ label: "Carry on", onClick: () => onStarted(p.runId) }}
      />
    );
  }
  if (p?.kind === "busy") {
    return (
      <ResponsiveDialog
        open={open}
        onClose={close}
        title={
          p.status === "pull_running" ? "A pull is running" : "Another client is finding posts"
        }
        description={`${p.clientName} ${
          p.status === "pull_running" ? "is pulling" : "is finding posts"
        } right now. Try again in a few minutes.`}
        primary={{ label: "OK", onClick: close }}
        cancelLabel={null}
      />
    );
  }
  if (p?.kind === "error" || preview.isError) {
    const code = p?.kind === "error" ? p.code : "network";
    return (
      <ResponsiveDialog
        open={open}
        onClose={close}
        title={TITLE}
        description={
          code === "no_terms"
            ? "The watchlist is empty. Add a hashtag, search term or subreddit first."
            : code === "demo_client"
              ? "The Demo client’s posts are made up, so it doesn’t find posts."
              : "Couldn’t check the cost. Nothing was charged."
        }
        primary={
          code === "no_terms" || code === "demo_client"
            ? { label: "OK", onClick: close }
            : { label: "Try again", onClick: () => void preview.refetch() }
        }
      />
    );
  }

  const data = p?.kind === "ready" ? p.data : null;
  const fits = data ? data.status !== "insufficient" : true;
  return (
    <ResponsiveDialog
      open={open}
      onClose={close}
      title={TITLE}
      description="Looks for new posts on every term in the watchlist, from the last 7 days."
      primary={{
        label: starting ? "Starting…" : "Find posts",
        icon: <RefreshCw size={16} aria-hidden="true" />,
        onClick: () => void start(),
        disabled: !data || !fits || starting,
      }}
    >
      {!data ? (
        <p className="text-small text-muted" aria-live="polite">
          Checking the cost…
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-tile bg-soft px-4 py-3 text-small">
            <dt className="text-muted">Estimated cost</dt>
            <dd className={`text-right font-mono ${fits ? "" : "text-spark-text"}`}>
              {findCostLine(data.estimate)}
            </dd>
            <dt className="whitespace-nowrap text-muted">Credits left this month</dt>
            <dd className="text-right font-mono">
              {creditsOf(data.credits.remaining, data.credits.plan)}
            </dd>
            <dt className="whitespace-nowrap text-muted">After this</dt>
            <dd className="text-right font-mono">
              about {formatNumber(Math.max(0, data.credits.remaining - data.estimate))}
            </dd>
          </dl>
          {!fits && (
            <p className="text-small text-spark-text">
              Not enough credits left this month. Unpick some terms in the watchlist.
            </p>
          )}
          {startError && (
            <p role="alert" className="text-small text-spark-text">
              {startError}
            </p>
          )}
        </div>
      )}
    </ResponsiveDialog>
  );
}
