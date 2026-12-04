import { createContext, useContext } from "react";

export type BrandSelectionValue = {
  selected: readonly string[];
  /** How many can be compared here: 4 from 768 px, 2 on phones. */
  max: number;
  toggle: (id: string) => void;
  clear: () => void;
};

export const BrandSelectionContext = createContext<BrandSelectionValue | null>(null);

/** Shared brand pill selection (Overview, Instagram, TikTok). */
export function useBrandSelection(): BrandSelectionValue {
  const value = useContext(BrandSelectionContext);
  if (!value) throw new Error("useBrandSelection must be used inside <BrandSelectionProvider>");
  return value;
}
