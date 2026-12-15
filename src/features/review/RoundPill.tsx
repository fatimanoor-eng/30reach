// Review v2, Round C (Figma 24b / 24c): the link's round, beside its "Open until" pill and in the editor's header.
// "● Internal review" (grey) while only the team sees it; "● With Doug" (blue) once sent, "With Doug · 2nd look" after.
import { type RoundLike, roundName } from "./round-rules";

export function RoundPill({
  round,
  reviewer,
  className = "",
}: {
  round: RoundLike;
  /** The link's reviewer ("With Doug"); null: "With the client". */
  reviewer: string | null;
  className?: string;
}) {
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
      {roundName(round, reviewer)}
    </span>
  );
}
