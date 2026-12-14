// Review v2, Round C (Figma 24b / 24c): the link's round, beside its "Open until" pill and in the editor's header.
// "● Round 1 · Internal" (grey) while only the team sees it; "● Round 2 · With the client" (blue) once sent.
import { roundLabel, type RoundLike } from "./round-rules";

export function RoundPill({ round, className = "" }: { round: RoundLike; className?: string }) {
  const client = round.kind === "client";
  return (
    <span
      data-testid="round-pill"
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-small whitespace-nowrap ${
        client ? "bg-tint-blue text-blue" : "bg-soft text-muted-strong"
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${client ? "bg-blue" : "bg-muted-strong"}`}
      />
      {roundLabel(round)}
    </span>
  );
}
