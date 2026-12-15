// The post editor's Notes drawer (17 Dec 2026, from real use: the notes rail took too much room). Closed by
// default; the header's "Notes" button opens it, and so does a pin or box picked on the phone. It slides over the
// page from the right (400 px from 768 px up, the whole width on phones) and doesn't push the editor. Not modal:
// the phone stays usable while it's open (pick another pin, draw a new note). Esc or the close button closes it.
// It stays mounted while closed (off-screen and inert), so what's folded or opened in it survives a close.
import { type ReactNode, type RefObject, useEffect, useRef } from "react";

export function NotesDrawer({
  open,
  onClose,
  focusOnOpen,
  returnFocus,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Opened with the Notes button: focus moves in. A pin on the phone leaves focus where it is. */
  focusOnOpen: boolean;
  /** Where focus goes back on close, when it was inside the drawer (the Notes button). */
  returnFocus: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open && focusOnOpen) ref.current?.focus({ preventScroll: true });
  }, [open, focusOnOpen]);

  // Esc closes it, unless something else used that Esc first (a menu, a mention list, a note being written, a
  // dialog). Focus goes back to the Notes button when it was in the drawer.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("dialog[open]")) return;
      const at = document.activeElement;
      const inside = !!at && !!ref.current?.contains(at);
      e.preventDefault();
      onClose();
      if (inside) returnFocus.current?.focus();
    };
    // On window: it hears Esc after the page's own listeners on document (menus, popovers) have had it.
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, returnFocus]);

  return (
    <aside
      ref={ref}
      id="notes-drawer"
      aria-label="Notes drawer"
      tabIndex={-1}
      inert={!open}
      data-open={open}
      data-testid="notes-drawer"
      className={`fixed inset-y-0 right-0 z-40 flex w-full flex-col overflow-y-auto overscroll-contain border-line bg-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl transition-[translate,visibility] duration-250 ease-out outline-none motion-reduce:transition-none md:w-100 md:border-l ${
        open ? "visible translate-x-0" : "invisible translate-x-full"
      }`}
    >
      {children}
    </aside>
  );
}
