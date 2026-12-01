import { Checkbox } from "../../components/Checkbox";
import type { PhotoSource } from "./brand-rules";

/**
 * B5: where the scan takes photos from: their website (free, from the page Blip reads anyway), their
 * Instagram (2 credits), or both. At least one stays ticked. No Instagram handle → that box is off.
 */
export function PhotoChoice({
  value,
  onChange,
  instagram,
  dark = false,
}: {
  value: PhotoSource[];
  onChange: (next: PhotoSource[]) => void;
  instagram: string | null;
  dark?: boolean;
}) {
  const toggle = (source: PhotoSource) => {
    const next = value.includes(source) ? value.filter((v) => v !== source) : [...value, source];
    if (next.length) onChange((["website", "instagram"] as const).filter((s) => next.includes(s)));
  };
  const options: { source: PhotoSource; label: string; note: string; disabled: boolean }[] = [
    { source: "website", label: "Their website", note: "Free", disabled: false },
    {
      source: "instagram",
      label: instagram ? `Instagram (@${instagram})` : "Instagram",
      note: instagram ? "2 credits" : "No account yet",
      disabled: !instagram,
    },
  ];
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className={`mb-1 mono-label ${dark ? "" : "text-muted"}`}>Photos from</legend>
      {options.map((o) => {
        const checked = value.includes(o.source) && !o.disabled;
        const last = checked && value.filter((v) => v !== o.source).length === 0;
        return (
          <label
            key={o.source}
            className={`flex min-h-11 items-center gap-3 md:min-h-9 ${o.disabled ? "text-muted" : "cursor-pointer"}`}
          >
            <Checkbox
              checked={checked}
              disabled={o.disabled || last}
              onChange={() => toggle(o.source)}
              aria-describedby={`photo-note-${o.source}`}
            />
            <span className="text-body-sm">{o.label}</span>
            <span id={`photo-note-${o.source}`} className="ml-auto mono-label text-muted">
              {o.note}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
