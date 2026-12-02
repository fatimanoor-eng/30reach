// Studio S2: the post maker's draft. Edits show at once and are saved ~0.8 s after the last change (one
// version per person per 5 minutes, merged in the database); an option pick or a restore saves straight away.
import { useCallback, useEffect, useRef, useState } from "react";
import { useSaveVisual, type VisualRow } from "./studio-api";
import { changeNote, type VisualSpec } from "./visual-spec";

export type SaveState = "saved" | "saving" | "error";
const DELAY_MS = 800;

export function useAutoSave(row: VisualRow) {
  const save = useSaveVisual(row.id);
  const [spec, setSpec] = useState<VisualSpec>(row.spec);
  const [state, setState] = useState<SaveState>("saved");
  const [savedAt, setSavedAt] = useState(() => new Date(row.updated_at));
  // "saved just now" for a minute after a save, then "saved 14:32".
  const [fresh, setFresh] = useState(() => Date.now() - Date.parse(row.updated_at) < 60_000);
  const freshTimer = useRef<number | null>(null);
  const saved = useRef<VisualSpec>(row.spec);
  const timer = useRef<number | null>(null);
  const pending = useRef<VisualSpec | null>(null);
  const mutate = save.mutateAsync;

  const flush = useCallback(
    async (next: VisualSpec, reason: "edit" | "option" | "restore", note?: string) => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
      pending.current = null;
      setState("saving");
      try {
        await mutate({ spec: next, reason, note: note ?? changeNote(saved.current, next) });
        saved.current = next;
        setSavedAt(new Date());
        setFresh(true);
        if (freshTimer.current) window.clearTimeout(freshTimer.current);
        freshTimer.current = window.setTimeout(() => setFresh(false), 60_000);
        // Typing went on while this saved: the next save is already waiting.
        if (!pending.current) setState("saved");
      } catch {
        pending.current ??= next;
        setState("error");
      }
    },
    [mutate],
  );

  /** An edit: shown now, saved after a short pause. */
  const edit = useCallback(
    (next: VisualSpec) => {
      setSpec(next);
      pending.current = next;
      setState("saving");
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(next, "edit"), DELAY_MS);
    },
    [flush],
  );

  /** An option pick or a restore: saved straight away. */
  const commit = useCallback(
    (next: VisualSpec, reason: "option" | "restore", note: string) => {
      setSpec(next);
      void flush(next, reason, note);
    },
    [flush],
  );

  const retry = useCallback(() => {
    if (pending.current) void flush(pending.current, "edit");
  }, [flush]);

  // Leaving the page mid-pause: save what's there.
  useEffect(
    () => () => {
      if (timer.current && pending.current) {
        window.clearTimeout(timer.current);
        void mutate({
          spec: pending.current,
          reason: "edit",
          note: changeNote(saved.current, pending.current),
        }).catch(() => undefined);
      }
    },
    [mutate],
  );

  useEffect(
    () => () => {
      if (freshTimer.current) window.clearTimeout(freshTimer.current);
    },
    [],
  );

  return { spec, edit, commit, retry, state, savedAt, fresh };
}
