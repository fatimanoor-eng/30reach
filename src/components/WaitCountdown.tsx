// Groq rate-limit waits (3 Dec 2026): a small ring that empties as the wait runs down, a step each second,
// with the seconds left beside it. Used wherever a request waits and then sends again by itself (Studio chat,
// Ask Blip, Plan). Reduced motion: the ring jumps each second instead of sliding.

/** The ring and "12 s". `seconds` = left, `total` = the whole wait (the ring is full at the start). */
export function WaitCountdown({
  seconds,
  total,
  className = "",
}: {
  seconds: number;
  total: number;
  className?: string;
}) {
  const left = Math.max(0, Math.min(total > 0 ? total : Infinity, Math.ceil(seconds)));
  const share = total > 0 ? Math.min(1, left / total) : 0;
  const r = 6;
  const c = 2 * Math.PI * r;
  return (
    <span className={`inline-flex items-center gap-1.5 tabular-nums ${className}`}>
      <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0 -rotate-90">
        <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2" className="stroke-line" />
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - share)}
          className="stroke-ink transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
        />
      </svg>
      <span>{left} s</span>
    </span>
  );
}
