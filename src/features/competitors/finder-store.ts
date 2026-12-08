// Find competitors fix (8 Dec 2026, a live test): closing the finder lost everything (the run stopped, the
// results and the typed names were gone, the credits spent anyway). Its state now lives here, one per
// client, outside the drawer: a run carries on in the background, reopening shows its progress or its
// results, and the typed names stay. Kept in memory for this tab (a reload starts again).
import { useCallback, useSyncExternalStore } from "react";
import type { CompetitorDraft } from "../clients/add/add-client-rules";
import type { SelfBrand } from "./find-competitors";

export type FinderPhase =
  | { kind: "start" }
  | { kind: "running"; step: number; of: number; label: string }
  | { kind: "review" }
  | { kind: "empty" }
  /** `retryAt` / `wait`: Firecrawl asked us to slow down (Try again counts down). */
  | { kind: "error"; message: string; retryAt?: number; wait?: number };

export type FinderState = {
  /** "Know any competitors already?": what the team typed. */
  known: string;
  phase: FinderPhase;
  rows: CompetitorDraft[];
  unresolved: string[];
  spent: number;
  scanId: string;
  tried: boolean;
  /** The client's own name and accounts (from the scan): never suggested as its own rival. */
  self: SelfBrand | null;
  /** Bumped by each run and by Stop: a run whose number is no longer current stops writing. */
  run: number;
};

const START: FinderState = {
  known: "",
  phase: { kind: "start" },
  rows: [],
  unresolved: [],
  spent: 0,
  scanId: "",
  tried: false,
  self: null,
  run: 0,
};

const states = new Map<string, FinderState>();
const listeners = new Set<() => void>();

export function getFinder(clientId: string): FinderState {
  return states.get(clientId) ?? START;
}

export type FinderPatch = Partial<FinderState> | ((s: FinderState) => Partial<FinderState>);

export function setFinder(clientId: string, patch: FinderPatch): void {
  const now = getFinder(clientId);
  states.set(clientId, { ...now, ...(typeof patch === "function" ? patch(now) : patch) });
  for (const l of listeners) l();
}

/** After adding (or Discard): back to the start, names cleared. A running run stops writing. */
export function resetFinder(clientId: string): void {
  setFinder(clientId, (s) => ({ ...START, run: s.run + 1 }));
}

/** Tests only: forget every client's finder. */
export function clearFinders(): void {
  states.clear();
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The client's finder state, and a setter for it. */
export function useFinder(clientId: string): [FinderState, (patch: FinderPatch) => void] {
  const state = useSyncExternalStore(subscribe, () => getFinder(clientId));
  const set = useCallback((patch: FinderPatch) => setFinder(clientId, patch), [clientId]);
  return [state, set];
}

/** The header button's words: "Finding competitors…" while it runs, "Review N found" when it's done. */
export function finderStatus(s: FinderState): { busy: boolean; label: string } | null {
  if (s.phase.kind === "running") return { busy: true, label: "Finding competitors…" };
  if (s.phase.kind === "review" && s.rows.length > 0)
    return { busy: false, label: `Review ${s.rows.length} found` };
  return null;
}
