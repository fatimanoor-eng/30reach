import { ChevronDown } from "lucide-react";
import { useId, type SelectHTMLAttributes } from "react";

/**
 * Labelled native select, same look as TextField (mono label, 44 px field). Slice 17c.
 * `hideLabel`: the label is read out but not shown (a row label beside it says the same, 18e fonts).
 */
export function SelectField({
  label,
  options,
  className = "",
  hideLabel = false,
  ...select
}: {
  label: string;
  options: { value: string; label: string }[];
  className?: string;
  hideLabel?: boolean;
} & Omit<SelectHTMLAttributes<HTMLSelectElement>, "className">) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-2 block mono-label text-muted"}>
        {label}
      </label>
      <div className="relative flex min-h-11 items-center rounded-control border border-line bg-surface focus-within:border-ink">
        <select
          id={id}
          className="min-h-11 w-full appearance-none rounded-control bg-transparent py-2.5 pr-9 pl-3 text-body outline-none"
          {...select}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="pointer-events-none absolute right-3 text-muted"
        />
      </div>
    </div>
  );
}
