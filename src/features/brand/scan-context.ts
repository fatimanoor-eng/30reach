import { createContext, useContext } from "react";
import type { Pending, PhotoSource, ScanFound, ScanNotes, ScanStep } from "./brand-rules";

/** Whose brand is being found (it keeps going when you switch pages or clients, like a pull). */
export type ScanOwner = {
  id: string;
  slug: string;
  /** "Acme" in "Blip’s reading Acme’s brand…". */
  shortName: string;
  website: string | null;
  instagram: string | null;
  /** Scan again (B3): results wait for Keep / Use new instead of becoming the brand. */
  again?: boolean;
  /** B5: photos from the website, Instagram or both (the team picks). */
  photos: PhotoSource[];
};

/**
 * idle     nothing running in this tab (a brand can still be "scanning" in the database: a scan that
 *          stopped part way, shown on the Brand page with Continue)
 * running  steps in flight; cardOpen = 18b visible (Keep working hides it)
 * failed   a step didn't work: 18b shows why, with Try again
 */
export type ScanState =
  | { kind: "idle" }
  | {
      kind: "running" | "failed";
      owner: ScanOwner;
      current: ScanStep | null;
      steps: ScanNotes["steps"];
      found: ScanFound;
      credits: number;
      cardOpen: boolean;
      error: string | null;
    };

export type ScanApi = {
  state: ScanState;
  /** Start (or carry on with) a scan: `notes` = what a stopped scan already did. */
  start: (owner: ScanOwner, notes?: ScanNotes | null) => void;
  /** Scan again (18h), or carry on with one that stopped part way. */
  startAgain: (owner: ScanOwner, pending?: Pending | null) => void;
  retry: () => void;
  hideCard: () => void;
  showCard: () => void;
  /** Close 18b after a failure (the scan stays "stopped part way" on the Brand page). */
  dismiss: () => void;
};

export const ScanContext = createContext<ScanApi | null>(null);

export function useBrandScan(): ScanApi {
  const value = useContext(ScanContext);
  if (!value) throw new Error("useBrandScan must be used inside <BrandScanProvider>");
  return value;
}

/** Is this client's scan being driven in this tab? */
export const scanningHere = (state: ScanState, clientId: string | undefined) =>
  state.kind !== "idle" && state.owner.id === clientId;
