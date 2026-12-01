import { useCallback, useMemo, useState, type ReactNode } from "react";
import { toggleBrand } from "./brand-selection";
import { BrandSelectionContext } from "./brand-selection-context";

/**
 * `resetKey` = the client (Slice 17b): another client's brands start unselected.
 * `knownIds` = the client's current competitors (undefined while loading). A selected brand that is no
 * longer there (a teammate deleted it, the demo was reset) is dropped, so no page stays filtered to a
 * brand without a pill and it doesn't use up one of the 3 compare slots (audit 1 Dec).
 */
export function BrandSelectionProvider({
  children,
  resetKey,
  knownIds,
}: {
  children: ReactNode;
  resetKey?: string;
  knownIds?: readonly string[];
}) {
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [selectedFor, setSelectedFor] = useState(resetKey);
  if (selectedFor !== resetKey) {
    setSelectedFor(resetKey);
    setSelected([]);
  }
  if (knownIds && selected.some((id) => !knownIds.includes(id))) {
    setSelected(selected.filter((id) => knownIds.includes(id)));
  }
  const toggle = useCallback((id: string) => setSelected((s) => toggleBrand(s, id)), []);
  const clear = useCallback(() => setSelected([]), []);
  const value = useMemo(() => ({ selected, toggle, clear }), [selected, toggle, clear]);
  return <BrandSelectionContext value={value}>{children}</BrandSelectionContext>;
}
