// Review v2, Round F (15 Dec 2026, Figma 23c 7972:2): "On 28 Dec / After all 4" above a profile screen, and where its
// real posts come from ("From your accounts, pulled 3 days ago"). Reads the page's grid (grid-context); shows nothing
// without one.
import { SegmentedControl } from "../../components/SegmentedControl";
import type { GridMode } from "../../../supabase/functions/_shared/profile-grid";
import { useProfileGrid } from "./grid-context";

export function GridSwitch({
  className = "",
  pulled = true,
}: {
  className?: string;
  /** Say where the real posts come from under the switch (the stage says it in the column's subtitle). */
  pulled?: boolean;
}) {
  const grid = useProfileGrid();
  if (!grid || (!grid.afterLabel && !(pulled && grid.pulled))) return null;
  return (
    // data-own-keys: the enlarged phone leaves its arrow keys alone (they move the switch, not the view).
    <div data-own-keys="" className={`flex flex-col items-center gap-1 ${className}`}>
      {grid.afterLabel && (
        <SegmentedControl<GridMode>
          label="Profile grid"
          value={grid.mode}
          onChange={grid.setMode}
          options={[
            { value: "on", label: grid.onLabel },
            { value: "after", label: grid.afterLabel },
          ]}
        />
      )}
      {pulled && grid.pulled && (
        <p data-testid="grid-pulled" className="text-center text-small text-muted">
          {grid.pulled}
        </p>
      )}
    </div>
  );
}
