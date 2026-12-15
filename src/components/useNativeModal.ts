import {
  type MouseEvent,
  type PointerEvent,
  type SyntheticEvent,
  useContext,
  useEffect,
  useRef,
} from "react";
import { ModalPresenceContext } from "./modal-presence";

/** Exit animations to wait for before closing (styles/index.css › Modal motion). */
const EXIT_ANIMATIONS = new Set(["modal-drawer-out", "modal-sheet-out", "modal-fade-out"]);
const EXIT_FALLBACK_MS = 600; // never leave a modal stuck open if an animation event goes missing

/**
 * When one modal is swapped for another in the same commit (e.g. 05 "Checking credits…" → confirm
 * cost), the new one appears without sliding in again. Set on unmount of an open modal.
 */
let lastSwapOutAt = -Infinity;

/**
 * Drives a native <dialog> as a modal: showModal() gives focus trapping, Esc, inert page and a backdrop
 * for free. The dialog's single child fills it, so a click whose target is the <dialog> itself can only
 * be a click on the dimmed backdrop.
 *
 * Motion: opening is pure CSS (`dialog[open]` keyframes). Closing sets `data-closing`, waits for the exit
 * animation (if the element has one) and only then calls close() — and tells a surrounding
 * <ModalPresence> it may unmount. Components without motion (Dialog) close at once.
 */
export function useNativeModal(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const presence = useContext(ModalPresenceContext);
  const isOpen = open && (presence?.open ?? true);
  const onExited = presence?.onExited;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (isOpen) {
      el.removeAttribute("data-closing");
      if (!el.open) {
        if (performance.now() - lastSwapOutAt < 100) el.setAttribute("data-instant", "");
        el.showModal();
        // showModal() focuses the first button; a [data-autofocus] element (e.g. Save, not Discard) goes first.
        el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
      }
      return;
    }
    if (!el.open) {
      onExited?.();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeAttribute("data-closing");
      el.close();
      onExited?.();
    };
    el.removeAttribute("data-instant");
    el.setAttribute("data-closing", "");
    const exits = (el.getAnimations?.({ subtree: true }) ?? []).filter(
      (a) => a instanceof CSSAnimation && EXIT_ANIMATIONS.has(a.animationName),
    );
    if (exits.length === 0) {
      finish();
      return;
    }
    const timer = setTimeout(finish, EXIT_FALLBACK_MS);
    void Promise.all(exits.map((a) => a.finished)).then(finish, finish);
    return () => {
      done = true; // reopened (or unmounted) mid-exit: don't close it behind the user's back
      clearTimeout(timer);
    };
  }, [isOpen, onExited]);

  // Unmounted while still open (swapped for another modal): remember it, see lastSwapOutAt.
  useEffect(() => {
    const el = ref.current;
    return () => {
      if (el?.open) lastSwapOutAt = performance.now();
    };
  }, []);

  return {
    ref,
    onCancel: (e: SyntheticEvent) => {
      // React passes a nested dialog's cancel (Esc) up to this one too (a confirm inside a
      // drawer): only close for our own, or one Esc would close both.
      if (e.target !== e.currentTarget) return;
      e.preventDefault(); // we close via state so React stays the source of truth
      onClose();
    },
    // Overnight 1.3: only a press that started on the backdrop closes it. A tap that opened the modal (a note
    // placed on pointer-up) is followed by its click, which lands on the new backdrop and closed it at once.
    onPointerDown: (e: PointerEvent<HTMLDialogElement>) => {
      pressedBackdrop.current = e.target === e.currentTarget;
    },
    onClick: (e: MouseEvent<HTMLDialogElement>) => {
      const fromBackdrop = pressedBackdrop.current;
      pressedBackdrop.current = false;
      if (e.target === e.currentTarget && fromBackdrop) onClose();
    },
  };
}
