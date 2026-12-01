import { Check } from "lucide-react";
import { BlipError, BlipScanning } from "../../components/blip/BlipPoses";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import {
  type ChecklistRow,
  readsInstagram,
  scanChecklist,
  scanCostLabel,
  scanSourcesLine,
} from "./brand-rules";
import { useBrandScan } from "./scan-context";

/**
 * 18b Brand · finding the brand. Same pattern as the pull card (05b): Blip, a progress bar and a live
 * checklist (done = check, current = turning ring on a soft row, upcoming = empty circle). "Keep working"
 * hides it; the scan carries on and a toast says when the brand is ready. A failed step says why here,
 * with Try again.
 */
export function BrandScanDialog() {
  const { state, hideCard, retry, dismiss } = useBrandScan();
  // Shown by BrandScanProvider inside <ModalPresence>; while it slides out the scan may be idle already.
  const run = state.kind === "idle" ? null : state;
  const hasInstagram = readsInstagram(run?.owner.instagram, run?.owner.photos);
  const fromWebsite = !!run?.owner.photos.includes("website");
  const again = !!run?.owner.again;
  const rows = scanChecklist(
    run?.found ?? {},
    run?.steps,
    run?.current ?? null,
    hasInstagram,
    again,
    fromWebsite,
  );
  const total = hasInstagram ? 4 : 3; // site, voice, (photos,) finish
  const done = Object.values(run?.steps ?? {}).filter((s) => s !== "skipped").length;
  const fraction = Math.min(1, done / total);
  const failed = run?.kind === "failed";
  const whose = run ? `${run.owner.shortName}’s` : "the";
  const creditsLine = `${run?.credits ?? 0} of ${scanCostLabel(hasInstagram)} used`;

  return (
    <ResponsiveDialog
      open
      onClose={failed ? dismiss : hideCard}
      align="center"
      size="lg"
      illustration={failed ? <BlipError /> : <BlipScanning />}
      title={
        failed
          ? again
            ? "Scan again stopped"
            : `Finding ${whose} brand stopped`
          : `Blip’s reading ${whose} brand${again ? " again" : ""}…`
      }
      description={
        run
          ? scanSourcesLine(run.owner.website, hasInstagram ? run.owner.instagram : null)
          : undefined
      }
      primary={
        failed
          ? { label: "Try again", onClick: retry }
          : { label: "Keep working", variant: "secondary", onClick: hideCard }
      }
      cancelLabel={failed ? "Close" : null}
      footer={<p className="mono-label text-muted">{creditsLine}</p>}
    >
      <div className="flex flex-col gap-4 text-left">
        <div
          role="progressbar"
          aria-label="Finding the brand"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
          className="h-1.5 overflow-hidden rounded-full bg-soft"
        >
          <div
            className="h-full rounded-full bg-ink transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${fraction * 100}%` }}
          />
        </div>
        <ul
          aria-label="What Blip is finding"
          className="divide-y divide-line rounded-tile border border-line"
        >
          {rows.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </ul>
        <p className="sr-only" aria-live="polite">
          {rows.find((r) => r.state === "current")?.label ?? ""}
        </p>
        {failed && run?.error && (
          <p role="alert" className="text-small text-spark-text">
            {run.error}
          </p>
        )}
      </div>
    </ResponsiveDialog>
  );
}

function Row({ row }: { row: ChecklistRow }) {
  const word = { done: "done", current: "in progress", next: "next", problem: "needs you" }[
    row.state
  ];
  return (
    <li
      className={`flex min-h-11 items-center gap-3 px-4 py-2.5 ${row.state === "current" ? "bg-soft/60" : ""}`}
    >
      <StateIcon state={row.state} />
      <span
        className={`min-w-0 flex-1 text-body ${row.state === "next" ? "text-muted" : "text-ink"}`}
      >
        {row.label}
        <span className="sr-only">: {word}</span>
      </span>
      {row.note && (
        <span
          className={`max-w-[55%] truncate text-right mono-label ${
            row.state === "next" ? "text-muted" : row.state === "problem" ? "text-spark-text" : ""
          }`}
          title={row.note}
        >
          {row.note}
        </span>
      )}
    </li>
  );
}

function StateIcon({ state }: { state: ChecklistRow["state"] }) {
  if (state === "done")
    return (
      <span
        aria-hidden="true"
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-ink text-white"
      >
        <Check size={12} strokeWidth={3} />
      </span>
    );
  if (state === "current")
    return (
      <span
        aria-hidden="true"
        className="inline-block size-5 shrink-0 rounded-full border-2 border-line border-t-ink motion-safe:animate-spin"
      />
    );
  if (state === "problem")
    return (
      <span
        aria-hidden="true"
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-spark-text font-mono text-[11px] leading-none font-bold text-spark-text"
      >
        !
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className="inline-block size-5 shrink-0 rounded-full border-2 border-line"
    />
  );
}
