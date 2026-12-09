import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { Bone } from "../../components/Skeleton";
import { BlipScanning } from "../../components/blip/BlipPoses";
import { creditsOf, formatNumber, plural } from "../../lib/format";
import {
  findCostLine,
  type FindProgress,
  findStart,
  type FindStartResponse,
  type FindTaskInfo,
  type PlatformCost,
  type TaskState,
  taskLine,
} from "./community-find";
import { COMMUNITY_PLATFORM_NAME, type CommunityPlatform, PAGE_COST } from "./community-rules";
import { COMMUNITY_ICON } from "./WatchlistSetup";

const TITLE = "Find new posts?";

/**
 * "Find posts" in the page header; "Finding posts… 2 of 5" while it runs. Phones (M21): a round outlined
 * button with the icon only, spinning while it runs.
 */
export function FindPostsButton({
  progress,
  onClick,
  disabled = false,
}: {
  progress: FindProgress | null;
  onClick: () => void;
  /** Nothing to find yet (an empty watchlist). */
  disabled?: boolean;
}) {
  const label = progress ? `Finding posts… ${progress.done} of ${progress.total}` : "Find posts";
  const icon = (size: number) => (
    <RefreshCw
      size={size}
      aria-hidden="true"
      className={progress ? "motion-safe:animate-spin" : ""}
    />
  );
  return (
    <>
      {/* The wrapper hides it: Button always sets inline-flex, which would beat `hidden`. */}
      <span className="hidden md:inline-flex">
        <Button
          onClick={onClick}
          disabled={disabled || progress !== null}
          aria-busy={progress !== null || undefined}
          icon={icon(16)}
        >
          {label}
        </Button>
      </span>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || progress !== null}
        aria-busy={progress !== null || undefined}
        aria-label={label}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink hover:bg-soft disabled:opacity-60 md:hidden"
      >
        {icon(20)}
      </button>
    </>
  );
}

/**
 * While Find posts runs (Fatima, 9 Dec): Blip's Scanning pose, a live checklist (✓ with what each term
 * found, a spinner on the one it's on, the rest waiting) and skeleton post cards that give way to the real
 * posts as they arrive. `big` = the page has no posts yet (centred, more skeletons).
 */
export function FindingPosts({
  progress,
  tasks,
  big = false,
}: {
  progress: FindProgress;
  tasks: readonly FindTaskInfo[];
  big?: boolean;
}) {
  const line = `${progress.done} of ${plural(progress.total, "search", "searches")} · ${plural(
    progress.newPosts,
    "new post",
  )} so far`;
  return (
    <div className={big ? "py-6 md:py-10" : "mb-4"}>
      <section
        aria-labelledby="finding-title"
        className="rounded-card border border-line bg-surface p-4 md:p-5"
      >
        <div className="flex items-center gap-4">
          <BlipScanning className="h-auto w-12 shrink-0 md:w-14" />
          <div className="min-w-0" role="status">
            <h2 id="finding-title" className="text-body font-medium">
              Finding posts…
            </h2>
            <p className="mt-0.5 ui-label text-muted">{line}</p>
          </div>
        </div>
        {tasks.length > 0 && (
          <ul className="mt-4 flex flex-col gap-2 border-t border-line pt-4" aria-label="Searches">
            {tasks.map((t) => (
              <ChecklistRow key={t.id} task={t} state={progress.tasks[t.id] ?? { state: "todo" }} />
            ))}
          </ul>
        )}
        {big && (
          <p className="mt-4 text-small text-muted">
            Keep using 30reach; the posts show here as they’re found.
          </p>
        )}
      </section>
      <div aria-hidden="true" className="mt-3 flex flex-col gap-3">
        {Array.from({ length: big ? 3 : 2 }, (_, i) => (
          <PostSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

function ChecklistRow({ task, state }: { task: FindTaskInfo; state: TaskState }) {
  const Icon = COMMUNITY_ICON[task.platform];
  const label = task.terms.join(", ");
  return (
    <li className="flex min-h-7 items-center gap-3 text-body-sm">
      <span className="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
        {state.state === "done" ? (
          <Check size={16} className="text-fresh" />
        ) : state.state === "failed" ? (
          <X size={16} className="text-spark-text" />
        ) : state.state === "running" ? (
          <Loader2 size={16} className="text-ink motion-safe:animate-spin" />
        ) : (
          <span className="size-1.5 rounded-full bg-line" />
        )}
      </span>
      <Icon size={16} className="shrink-0" />
      <span className={`min-w-0 flex-1 truncate ${state.state === "todo" ? "text-muted" : ""}`}>
        <span className="sr-only">{COMMUNITY_PLATFORM_NAME[task.platform]}: </span>
        {label}
      </span>
      <span
        className={`shrink-0 font-mono text-small ${
          state.state === "failed" ? "text-spark-text" : "text-muted"
        }`}
      >
        {taskLine(state)}
      </span>
    </li>
  );
}

/** A post card's shape (21a) while posts are on their way. */
function PostSkeleton() {
  return (
    <div className="flex gap-4 rounded-card border border-line bg-surface p-4">
      <Bone className="hidden h-27.5 w-22 shrink-0 sm:block" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Bone className="h-4 w-40" />
        <Bone className="h-4 w-full" />
        <Bone className="h-4 w-2/3" />
      </div>
    </div>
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
  onStarted: (runId: string, tasks?: FindTaskInfo[]) => void;
}) {
  const [starting, setStarting] = useState(false);
  // Platforms NOT ticked this time (9 Dec: all ticked by default, like Refresh).
  const [off, setOff] = useState<CommunityPlatform[]>([]);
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
    const on = (preview.data?.kind === "ready" ? (preview.data.data.byPlatform ?? []) : [])
      .map((r) => r.platform)
      .filter((p) => !off.includes(p));
    const res = await findStart(clientId, false, on.length ? on : null);
    setStarting(false);
    if (res.ok && res.data.status === "started" && res.data.runId) {
      setOff([]);
      return onStarted(res.data.runId, res.data.tasks);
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
    setOff([]);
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
  const rows = data?.byPlatform ?? [];
  const picked = rows.filter((r) => !off.includes(r.platform));
  // Older functions (before 9 Dec) send no rows: their estimate covers every platform.
  const estimate = rows.length
    ? picked.reduce((sum, r) => sum + r.credits, 0)
    : (data?.estimate ?? 0);
  const left = data?.credits.remaining ?? 0;
  const fits = data ? estimate <= left : true;
  const toggle = (p: CommunityPlatform) =>
    setOff((o) => (o.includes(p) ? o.filter((x) => x !== p) : [...o, p]));
  return (
    <ResponsiveDialog
      open={open}
      onClose={close}
      title={TITLE}
      description="Looks for new posts on the platforms you tick, from the last 7 days."
      primary={{
        label: starting ? "Starting…" : "Find posts",
        icon: <RefreshCw size={16} aria-hidden="true" />,
        onClick: () => void start(),
        disabled: !data || !fits || starting || (rows.length > 0 && picked.length === 0),
      }}
    >
      {!data ? (
        <p className="text-small text-muted" aria-live="polite">
          Checking the cost…
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {rows.length > 0 && (
            <fieldset className="divide-y divide-line overflow-hidden rounded-tile border border-line">
              <legend className="sr-only">Platforms to search</legend>
              {rows.map((r) => (
                <PlatformRow
                  key={r.platform}
                  row={r}
                  on={!off.includes(r.platform)}
                  onToggle={() => toggle(r.platform)}
                />
              ))}
            </fieldset>
          )}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-tile bg-soft px-4 py-3 text-small">
            <dt className="text-muted">Estimated cost</dt>
            <dd className={`text-right font-mono ${fits ? "" : "text-spark-text"}`}>
              {findCostLine(estimate)}
            </dd>
            <dt className="whitespace-nowrap text-muted">Credits left this month</dt>
            <dd className="text-right font-mono">{creditsOf(left, data.credits.plan)}</dd>
            <dt className="whitespace-nowrap text-muted">After this</dt>
            <dd className="text-right font-mono">
              about {formatNumber(Math.max(0, left - estimate))}
            </dd>
          </dl>
          {!fits && (
            <p className="text-small text-spark-text">
              Not enough credits left this month. Untick a platform or some terms in the watchlist.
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

/** A platform in the Find posts dialog (like Refresh, 05): tick, icon, name, terms, cost. X: one search. */
function PlatformRow({
  row,
  on,
  onToggle,
}: {
  row: PlatformCost;
  on: boolean;
  onToggle: () => void;
}) {
  const Icon = COMMUNITY_ICON[row.platform];
  return (
    <label className="flex min-h-12 cursor-pointer items-start gap-3 px-4 py-3">
      <Checkbox checked={on} onChange={onToggle} className="mt-0.5" />
      <Icon size={18} className="mt-0.5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-body">{COMMUNITY_PLATFORM_NAME[row.platform]}</span>
          <span className="text-small text-muted">{plural(row.terms, "term")}</span>
          <span className="ml-auto font-mono text-small text-muted">
            {plural(row.credits, "credit")}
          </span>
        </span>
        {row.platform === "x" && (
          <span className="block text-small text-muted">
            X is {plural(PAGE_COST.x, "credit")} for all X terms together (one search).
          </span>
        )}
      </span>
    </label>
  );
}
