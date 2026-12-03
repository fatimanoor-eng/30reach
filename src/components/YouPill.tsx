/**
 * Self-audit (2 Dec 2026, Figma 06e–06f / M06e): the "YOU" pill on the client's own row and summary line
 * (ink), and the tag on its lit compare chip (`onInk`: Flash, so it reads on the ink pill). Figma draws it
 * at 9–10 px; it uses the 11 px label size (the app's minimum).
 */
export function YouPill({
  onInk = false,
  className = "",
}: {
  onInk?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-1.5 mono-label leading-4 ${onInk ? "bg-flash text-ink" : "bg-ink text-white"} ${className}`}
    >
      You
    </span>
  );
}
