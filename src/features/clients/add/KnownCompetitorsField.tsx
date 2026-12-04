import { useId } from "react";

/**
 * Fix 2 Dec: "Know any competitors already? (optional)": names or websites, separated by commas, that
 * discovery starts from. Add client's Website step and Competitors › Find competitors. Enter = `onEnter`.
 */
export function KnownCompetitorsField({
  value,
  onChange,
  onEnter,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  className?: string;
}) {
  const knownId = useId();
  const knownHint = useId();
  return (
    <div className={`w-full text-left ${className}`}>
      <label htmlFor={knownId} className="mb-2 block ui-label text-muted">
        Know any competitors already? (optional)
      </label>
      <input
        id={knownId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEnter?.();
        }}
        placeholder="e.g. a brand name or website"
        aria-describedby={knownHint}
        autoCapitalize="none"
        spellCheck={false}
        maxLength={400}
        className="min-h-11 w-full rounded-control border border-line bg-surface px-3.5 text-body outline-none placeholder:text-muted focus:border-ink"
      />
      <p id={knownHint} className="mt-1.5 text-small text-muted">
        Names or websites, separated by commas. Blip starts from these.
      </p>
    </div>
  );
}
