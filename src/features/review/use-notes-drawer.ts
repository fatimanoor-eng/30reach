// The Notes drawer's open / closed state (17 Dec 2026), remembered for this browser tab's session.
import { useCallback, useState } from "react";

const KEY = "30reach.review.notes-drawer";

/** Open or closed, remembered for this browser tab's session. */
export function useNotesDrawer(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return sessionStorage.getItem(KEY) === "open";
    } catch {
      return false;
    }
  });
  const set = useCallback((next: boolean) => {
    setOpen(next);
    try {
      sessionStorage.setItem(KEY, next ? "open" : "closed");
    } catch {
      // Private mode without storage: it just isn't remembered.
    }
  }, []);
  return [open, set];
}
