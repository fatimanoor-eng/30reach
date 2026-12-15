import { ChevronDown } from "lucide-react";
import type { SelectHTMLAttributes } from "react";

/**
 * A native select with our chevron (Polish round, 16 Dec 2026): every dropdown in the app shows the same
 * chevron, 12 px in from the right border, and its text stops before it (pr-9). `wrapClassName` sizes the
 * box around it (e.g. `flex-1`, or `-mr-3` inside a field that already pads 12 px on the right).
 */
export function NativeSelect({
  className = "",
  wrapClassName = "",
  chevronSize = 16,
  ...select
}: SelectHTMLAttributes<HTMLSelectElement> & { wrapClassName?: string; chevronSize?: number }) {
  return (
    <span className={`relative flex min-w-0 items-center ${wrapClassName}`}>
      <select
        className={`w-full min-w-0 cursor-pointer appearance-none pr-9 disabled:cursor-not-allowed ${className}`}
        {...select}
      />
      <ChevronDown
        size={chevronSize}
        aria-hidden="true"
        data-testid="select-chevron"
        className="pointer-events-none absolute right-3 text-muted"
      />
    </span>
  );
}
