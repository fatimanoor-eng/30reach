import { X } from "lucide-react";

/**
 * The one close button for drawers, sheets and panels (3 Dec): the X icon from our set, top right,
 * named "Close" for screen readers, 44 × 44 so it's easy to tap. Clicking outside and Esc still close them.
 */
export function CloseButton({
  onClick,
  className = "",
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Close"
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-soft hover:text-ink ${className}`}
    >
      <X size={20} aria-hidden="true" />
    </button>
  );
}
