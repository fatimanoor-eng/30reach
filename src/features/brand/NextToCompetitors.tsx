// 18c / 18i "Next to competitors": the states of the comparison (the tile is CompetitorsTile in BrandTiles.tsx).
import type { PullLook } from "./look-rules";

export type LookState =
  | { kind: "no_pull" }
  | { kind: "making" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; look: PullLook };
