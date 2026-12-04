import { Check } from "lucide-react";
import { BlipIdle, BlipScanning } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { type BrandPart, type OpenProblem, problemsHeadline } from "./brand-rules";

const PART_LABEL: Record<BrandPart, string> = {
  look: "Look",
  voice: "Voice",
  pillars: "Pillars",
  rules: "Rules",
};

/**
 * 18d: the dark bar on the first visit after a scan. Each part shows confirmed (✓) or not (○); "Confirm all"
 * for speed. Studio unlocks once Look and Voice are confirmed; Pillars and Rules are optional.
 */
export function ConfirmBar({
  confirmed,
  onConfirmAll,
  busy,
  error,
}: {
  confirmed: Record<BrandPart, boolean>;
  onConfirmAll: () => void;
  busy: boolean;
  error: string | null;
}) {
  return (
    <section
      aria-labelledby="brand-check-title"
      className="flex flex-col gap-4 rounded-card bg-ink px-5 py-4 text-white md:flex-row md:items-center md:gap-6 md:px-6"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <BlipIdle still className="mt-0.5 h-auto w-7 shrink-0" />
        <div className="min-w-0">
          <h2 id="brand-check-title" className="text-body font-medium">
            Check what Blip found
          </h2>
          <p className="text-small text-white/70">
            Confirm each part, or fix it. Studio unlocks once Look and Voice are confirmed.
          </p>
          {error && (
            <p role="alert" className="mt-1 text-small text-spark">
              {error}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <ul aria-label="Parts" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {(Object.keys(PART_LABEL) as BrandPart[]).map((part) => (
            <li key={part} className="flex items-center gap-1.5 text-body-sm">
              {confirmed[part] ? (
                <span
                  aria-hidden="true"
                  className="inline-flex size-4.5 items-center justify-center rounded-full bg-white text-ink"
                >
                  <Check size={11} strokeWidth={3} />
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className="inline-block size-4.5 rounded-full border-2 border-white/70"
                />
              )}
              {PART_LABEL[part]}
              <span className="sr-only">{confirmed[part] ? ", confirmed" : ", to check"}</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={onConfirmAll}
          disabled={busy}
          className="inline-flex min-h-11 items-center rounded-control bg-white px-4 text-body-sm font-medium text-ink hover:bg-white/90 disabled:opacity-60 md:min-h-10"
        >
          {busy ? "Confirming…" : "Confirm all"}
        </button>
      </div>
    </section>
  );
}

/**
 * 18g: the scan finished with problems. Calm, not red: what's missing and why in plain words. Each fix
 * sits where it belongs (photos, fonts); the bar offers the one fix that isn't anywhere else (Instagram).
 */
export function ProblemsBar({
  problems,
  onRetryPhotos,
  retrying,
  error,
}: {
  problems: OpenProblem[];
  onRetryPhotos?: () => void;
  retrying: boolean;
  error: string | null;
}) {
  return (
    <section
      aria-labelledby="brand-problems-title"
      className="flex flex-col gap-3 rounded-card border border-ink bg-surface px-5 py-4 md:flex-row md:items-center md:gap-6 md:px-6"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <BlipIdle still className="mt-0.5 h-auto w-7 shrink-0" />
        <div className="min-w-0">
          <h2 id="brand-problems-title" className="text-body font-medium">
            {problemsHeadline(problems.length)}
          </h2>
          <p className="text-small text-muted">{problems.map((p) => p.text).join(" ")}</p>
          {error && (
            <p role="alert" className="mt-1 text-small text-spark-text">
              {error}
            </p>
          )}
        </div>
      </div>
      {onRetryPhotos && (
        <Button variant="secondary" onClick={onRetryPhotos} disabled={retrying}>
          {retrying ? "Trying…" : "Try Instagram again"}
        </Button>
      )}
    </section>
  );
}

/** While a scan runs (card hidden), or after one stopped part way (a reload, a failed step). */
export function ScanStatus({
  running,
  name,
  onShow,
  onContinue,
  onStartOver,
}: {
  running: boolean;
  name: string;
  onShow: () => void;
  onContinue: () => void;
  onStartOver: () => void;
}) {
  return (
    <section
      aria-live="polite"
      className="flex flex-col items-center gap-4 rounded-card border border-line bg-surface px-6 py-10 text-center"
    >
      <BlipScanning still={!running} className="h-auto w-20" />
      <div>
        <h2 className="text-heading">
          {running ? `Blip’s reading ${name}’s brand…` : "Finding the brand stopped part way"}
        </h2>
        <p className="mt-1 text-body text-muted">
          {running
            ? "Keep using 30reach, we’ll let you know when it’s done."
            : "Carry on from where it stopped. Credits already spent aren’t spent again."}
        </p>
      </div>
      {running ? (
        <Button variant="secondary" onClick={onShow}>
          Show progress
        </Button>
      ) : (
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="secondary" onClick={onStartOver}>
            Start with a simple look
          </Button>
          <Button onClick={onContinue}>Carry on</Button>
        </div>
      )}
    </section>
  );
}

/** 18d card actions: "Fix" (opens the editor) and "Looks right" (confirms as found). */
export function CheckActions({
  onFix,
  onConfirm,
  busy,
  canConfirm = true,
}: {
  onFix: () => void;
  onConfirm: () => void;
  busy: boolean;
  canConfirm?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={onFix}
        className="inline-flex min-h-11 min-w-11 items-center justify-center text-body-sm text-muted hover:text-ink hover:underline md:min-h-8 md:min-w-0"
      >
        Fix
      </button>
      <button
        type="button"
        onClick={onConfirm}
        disabled={busy || !canConfirm}
        className="inline-flex min-h-11 items-center rounded-control border border-ink bg-surface px-3 text-body-sm font-medium hover:bg-soft disabled:opacity-40 md:min-h-8"
      >
        {busy ? "Saving…" : "Looks right"}
      </button>
    </div>
  );
}

/**
 * Scan again (B3): changes waiting after 18h was closed, or a re-scan that stopped part way. Calm, like
 * 18g: nothing is blocked, the brand stays as it was until someone picks.
 */
export function RescanBar({
  waiting,
  onReview,
  onCarryOn,
  onDiscard,
  busy,
}: {
  /** Changes waiting; null = a re-scan that stopped part way. */
  waiting: number | null;
  onReview: () => void;
  onCarryOn: () => void;
  onDiscard: () => void;
  busy: boolean;
}) {
  return (
    <section
      aria-labelledby="brand-rescan-title"
      className="flex flex-col gap-3 rounded-card border border-ink bg-surface px-5 py-4 md:flex-row md:items-center md:gap-6 md:px-6"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <BlipIdle still className="mt-0.5 h-auto w-7 shrink-0" />
        <div className="min-w-0">
          <h2 id="brand-rescan-title" className="text-body font-medium">
            {waiting === null
              ? "Scan again stopped part way"
              : `${waiting} ${waiting === 1 ? "change" : "changes"} from the new scan ${waiting === 1 ? "is" : "are"} waiting`}
          </h2>
          <p className="text-small text-muted">
            {waiting === null
              ? "Carry on from where it stopped, or drop it. The brand stays as it is."
              : "Nothing changes until you pick what to use."}
          </p>
        </div>
      </div>
      {waiting === null ? (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onDiscard} disabled={busy}>
            Drop it
          </Button>
          <Button onClick={onCarryOn} disabled={busy}>
            Carry on
          </Button>
        </div>
      ) : (
        <Button onClick={onReview}>See what changed</Button>
      )}
    </section>
  );
}
