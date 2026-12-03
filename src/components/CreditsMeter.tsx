import { creditsFraction } from "../lib/format";
import { BlipError } from "./blip/BlipPoses";
import {
  creditsLeft,
  creditsSummary,
  formatResetDate,
  formatTime,
  type CreditsState,
} from "../lib/useCredits";

/**
 * Firecrawl credits meter (sidebar, More page). Live from the `credits` Edge Function.
 * Bar = credits LEFT as a share of the plan, in B30 Flash.
 * States: ready · loading ("— left", "Checking credits…") · error (Blip/Error + "Couldn't load
 * credits · Retry").
 * Stale (Firecrawl unreachable, cached reading): "live" becomes "as of 14:02".
 */
export function CreditsMeter({
  state,
  variant = "sidebar",
}: {
  state: CreditsState;
  /** compact (sidebar, 3 Dec): just "Firecrawl · 588 left"; the bar and reset date are on Usage. */
  variant?: "sidebar" | "card" | "compact";
}) {
  if (variant === "compact") return <CompactCredits state={state} />;
  const card = variant === "card";
  const ready = state.status === "ready" ? state.credits : null;
  // Bar caps at 100% — Firecrawl can report more credits than the plan (bonus credits).
  const pct = ready ? creditsFraction(ready.remaining, ready.plan) * 100 : 0;
  const reset = ready ? formatResetDate(ready.resetsAt) : null;

  return (
    <div
      className={card ? "on-dark rounded-card bg-ink p-4 text-white" : "text-white"}
      aria-busy={state.status === "loading" || undefined}
    >
      <div className="flex items-baseline justify-between gap-2">
        {/* The 216 px sidebar fits "Firecrawl · 588 left of 1,000" on one line; the More card says more. */}
        <span className="mono-label whitespace-nowrap text-sidebar-text">
          {card ? "Firecrawl credits" : "Firecrawl"}
        </span>
        <span className="mono-label whitespace-nowrap">
          {ready ? creditsLeft(ready.remaining, ready.plan) : "— left"}
        </span>
      </div>

      <div
        role="meter"
        aria-label="Firecrawl credits left"
        aria-valuemin={0}
        aria-valuemax={ready ? Math.max(ready.plan, ready.remaining) : 0}
        aria-valuenow={ready?.remaining ?? 0}
        aria-valuetext={creditsSummary(state)}
        className={`mt-2 h-1 overflow-hidden rounded-full ${card ? "bg-sidebar-2" : "bg-sidebar-line"}`}
      >
        <div
          className="h-full rounded-full bg-flash transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className={`mt-2 text-sidebar-text ${card ? "text-small" : "text-label"}`}>
        {state.status === "ready" && ready && (
          <p>
            {ready.stale ? `as of ${formatTime(ready.updatedAt)}` : "live"}
            {reset ? ` · resets ${reset}` : ""}
          </p>
        )}
        {state.status === "loading" && <p>Checking credits…</p>}
        {state.status === "error" && (
          <p className="flex items-center gap-1">
            <BlipError className={`h-auto shrink-0 ${card ? "mr-1 w-7" : "mr-0.5 w-5"}`} />
            <span role="alert">Couldn’t load credits</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={state.retry}
              className="-my-3 min-h-11 min-w-11 px-1 text-white underline-offset-2 hover:underline md:-my-1 md:min-h-6 md:min-w-0"
            >
              Retry
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

/** Live review test (3 Dec): the sidebar keeps a count only; Usage has the meter, reset date and history. */
function CompactCredits({ state }: { state: CreditsState }) {
  const ready = state.status === "ready" ? state.credits : null;
  if (state.status === "error")
    return (
      <p className="flex items-center gap-1 text-label text-sidebar-text">
        <BlipError className="mr-0.5 h-auto w-5 shrink-0" />
        <span role="alert">Couldn’t load credits</span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={state.retry}
          className="-my-1 min-h-6 px-1 text-white underline-offset-2 hover:underline"
        >
          Retry
        </button>
      </p>
    );
  return (
    <div
      role="meter"
      aria-label="Firecrawl credits left"
      aria-valuemin={0}
      aria-valuemax={ready ? Math.max(ready.plan, ready.remaining) : 0}
      aria-valuenow={ready?.remaining ?? 0}
      aria-valuetext={creditsSummary(state)}
      aria-busy={state.status === "loading" || undefined}
      className="flex items-baseline justify-between gap-2 text-white"
    >
      <span className="mono-label whitespace-nowrap text-sidebar-text">Firecrawl</span>
      <span className="mono-label whitespace-nowrap">
        {ready ? `${ready.remaining.toLocaleString("en-US")} left` : "— left"}
      </span>
    </div>
  );
}
