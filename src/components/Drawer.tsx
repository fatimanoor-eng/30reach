import { ChevronLeft, X } from "lucide-react";
import { useEffect, useId, type ReactNode } from "react";
import { useNativeModal } from "./useNativeModal";

/**
 * Drawer (DESIGN_SYSTEM › Drawer, Figma 07b): right side, 480 px, dimmed page, from 768 px up.
 * Slides in from the right (250 ms, ease-out) over a fading backdrop and slides back out on close
 * (styles/index.css › Modal motion; fade only with reduced motion). Wrap a conditionally rendered drawer
 * in <ModalPresence> so it can finish sliding out before it unmounts.
 * On mobile it's a full-screen page. Header (title + close) and footer (actions) stay put; the body scrolls.
 * Native <dialog>: focus trap, Esc and inert page for free.
 * `header` replaces the plain title (09 card detail: meta line + editable title); `title` then names
 * the dialog for screen readers. `backLabel` shows "‹ {backLabel}" instead of ✕ on mobile (M08).
 * `hideClose` drops the ✕ (09 has none in Figma: Esc, the dimmed page or "‹ back" on mobile close it).
 * `wide` = 600 px instead of 480 (10 Plan {month}).
 */
export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  header,
  backLabel,
  hideClose = false,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  header?: ReactNode;
  backLabel?: string;
  hideClose?: boolean;
  wide?: boolean;
}) {
  const titleId = useId();
  const descId = useId();
  const modal = useNativeModal(open, onClose);
  // showModal() focuses the first focusable element (the close button). A field marked
  // data-autofocus (e.g. the handle "Fix handle" points at) gets focus instead. Runs after the
  // modal effect above, because effects run in order.
  const { ref } = modal;
  // Polish #25: with no such field, the drawer itself takes focus (its name is read out), not the
  // "‹ Calendar" back button, which showed a hard focus box on phones as soon as a card opened.
  useEffect(() => {
    if (!open) return;
    const field = ref.current?.querySelector<HTMLElement>("[data-autofocus]");
    if (field) field.focus();
    else ref.current?.focus();
  }, [open, ref]);
  return (
    <dialog
      {...modal}
      aria-labelledby={header ? undefined : titleId}
      aria-label={header ? title : undefined}
      aria-describedby={description && !header ? descId : undefined}
      data-motion="drawer"
      tabIndex={-1}
      className={`m-0 h-dvh w-full bg-surface text-ink outline-none md:ml-auto md:shadow-xl ${wide ? "md:w-150" : "md:w-120"}`}
    >
      <div className="flex h-full flex-col">
        {backLabel && (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center gap-1 self-start px-3 pt-[env(safe-area-inset-top)] text-body text-ink md:hidden"
          >
            <ChevronLeft size={20} aria-hidden="true" />
            {backLabel}
          </button>
        )}
        <header
          className={`flex items-start justify-between gap-3 px-4 md:px-7 md:pt-7 ${backLabel ? "pt-2" : "pt-[calc(env(safe-area-inset-top)+1rem)]"}`}
        >
          <div className="min-w-0 flex-1">
            {header ?? (
              <>
                <h2 id={titleId} className="text-heading">
                  {title}
                </h2>
                {description && (
                  <p id={descId} className="mt-3 text-body-sm text-muted">
                    {description}
                  </p>
                )}
              </>
            )}
          </div>
          {!hideClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={`-mt-2 -mr-2 size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-soft hover:text-ink ${backLabel ? "hidden md:inline-flex" : "inline-flex"}`}
            >
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-7">{children}</div>
        {footer && (
          <footer className="border-t border-line px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] md:mx-7 md:px-0 md:pb-7">
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  );
}
