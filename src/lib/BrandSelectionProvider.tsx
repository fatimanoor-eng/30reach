import { useCallback, useMemo, useState, type ReactNode } from "react";
import { MAX_COMPARE, MAX_COMPARE_PHONE, toggleBrand } from "./brand-selection";
import { MQ_TABLET_UP, useMediaQuery } from "./useMediaQuery";
import { BrandSelectionContext } from "./brand-selection-context";

/**
 * `resetKey` = the client (Slice 17b): another client's brands start unselected.
 * `knownIds` = the client's current competitors (undefined while loading). A selected brand that is no
 * longer there (a teammate deleted it, the demo was reset) is dropped, so no page stays filtered to a
 * brand without a pill and it doesn't use up one of the compare slots (audit 1 Dec).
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
  const [chosen, setSelected] = useState<readonly string[]>([]);
  // 3 Dec: up to 4 from 768 px, 2 on phones. Picked on a wider screen, a phone shows the first two.
  const max = useMediaQuery(MQ_TABLET_UP) ? MAX_COMPARE : MAX_COMPARE_PHONE;
  const selected = useMemo(() => chosen.slice(0, max), [chosen, max]);
  const [selectedFor, setSelectedFor] = useState(resetKey);
  if (selectedFor !== resetKey) {
    setSelectedFor(resetKey);
    setSelected([]);
  }
  if (knownIds && chosen.some((id) => !knownIds.includes(id))) {
    setSelected(chosen.filter((id) => knownIds.includes(id)));
  }
  const toggle = useCallback(
    (id: string) => setSelected((s) => toggleBrand(s.slice(0, max), id, max)),
    [max],
  );
  const clear = useCallback(() => setSelected([]), []);
  const value = useMemo(() => ({ selected, max, toggle, clear }), [selected, max, toggle, clear]);
  return <BrandSelectionContext value={value}>{children}</BrandSelectionContext>;
}
