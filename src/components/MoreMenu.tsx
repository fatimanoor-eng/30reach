import { MoreHorizontal } from "lucide-react";
import { usePopover } from "../lib/usePopover";

export type MoreMenuItem = {
  label: string;
  onSelect: () => void;
  /** Red text (Delete). */
  danger?: boolean;
};

/**
 * A row's ⋯ menu (4 Dec: chats and Studio posts). Always visible (never only on hover), 44 × 44 on phones.
 * Opens a small list under the button; Esc or a click outside closes it.
 */
export function MoreMenu({ label, items }: { label: string; items: MoreMenuItem[] }) {
  const { open, toggle, close, wrapRef, triggerRef, panelId } = usePopover();
  if (!items.length) return null;
  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
        className="inline-flex size-11 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink md:size-9"
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </button>
      {open && (
        <ul
          id={panelId}
          aria-label={label}
          className="absolute top-full right-0 z-40 mt-1 min-w-40 rounded-card border border-line bg-surface p-1 shadow-xl"
        >
          {items.map((it) => (
            <li key={it.label}>
              <button
                type="button"
                onClick={() => {
                  close();
                  it.onSelect();
                }}
                className={`flex min-h-11 w-full items-center rounded-control px-3 text-left text-body-sm hover:bg-bg md:min-h-9 ${it.danger ? "text-spark-text" : "text-ink"}`}
              >
                {it.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
