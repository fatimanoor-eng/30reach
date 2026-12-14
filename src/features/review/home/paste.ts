// Review v2 (decision 9, 14 Dec 2026): paste images with ⌘V. On a link's page a paste starts a new post with the
// files; in the post editor it adds them to the media. Files travel from the link's page to the editor in memory
// (a key in the navigation state), never in the URL or storage.
import { useEffect, useRef } from "react";

/** Files on the clipboard (a screenshot, copied images). Text-only pastes give none. */
export function pastedFiles(data: Pick<DataTransfer, "files" | "items"> | null): File[] {
  if (!data) return [];
  if (data.files?.length) return [...data.files];
  const out: File[] = [];
  for (const item of data.items ? [...data.items] : []) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file) out.push(file);
  }
  return out;
}

/** ⌘V on Mac, Ctrl+V elsewhere (the hint on the Add post tile). */
export const pasteKeys = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
    ? "⌘V"
    : "Ctrl+V";

/**
 * Listen for pastes anywhere on the page while `enabled`. A paste with files calls `onFiles` (and the browser
 * doesn't paste them into a text field); a text paste is left alone.
 * It listens in the capture phase, before the idea board's app-wide ⌘V (IdeaCaptureProvider), which skips a
 * paste that's already handled: on Review pages a pasted image belongs to the post, not a new idea.
 */
export function usePasteFiles(onFiles: (files: File[]) => void, enabled = true) {
  const latest = useRef(onFiles);
  useEffect(() => {
    latest.current = onFiles;
  });
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = pastedFiles(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      latest.current(files);
    };
    window.addEventListener("paste", onPaste, { capture: true });
    return () => window.removeEventListener("paste", onPaste, { capture: true });
  }, [enabled]);
}

const stash = new Map<string, File[]>();

/** Keep files for the editor; returns the key to pass in the navigation state. */
export function stashFiles(files: File[]): string {
  const key = crypto.randomUUID();
  stash.set(key, files);
  return key;
}

/** The files kept under `key` (still kept: React may start the same new post twice in development). */
export function peekFiles(key: unknown): File[] {
  return typeof key === "string" ? (stash.get(key) ?? []) : [];
}

/** The files under `key` were added: forget them. */
export function dropFiles(key: unknown) {
  if (typeof key === "string") stash.delete(key);
}
