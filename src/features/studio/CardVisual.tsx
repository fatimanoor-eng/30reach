import { format } from "date-fns";
import { Link } from "react-router";
import { buttonClass } from "../../components/button-class";
import { useClient, useClientPath } from "../../lib/useClient";
import { slidesLabel } from "./maker-logic";
import { useCardVisuals } from "./studio-api";
import { VisualThumb } from "./VisualThumb";

/**
 * 09 card drawer, top of Details: the visual attached to this card (Edit in Studio), or "No visual yet" with
 * Make a visual (opens the maker with this card; a draft made from it earlier opens again).
 */
export function CardVisual({ cardId }: { cardId: string }) {
  const client = useClient();
  const path = useClientPath();
  const short = client.data?.short_name?.trim() || client.data?.name || "";
  const visuals = useCardVisuals(client.data?.id, [cardId]);
  const v = visuals.data?.get(cardId);
  // While loading: the "No visual yet" layout, so the drawer doesn't jump when the answer comes.
  const loading = visuals.isPending && visuals.fetchStatus !== "idle";

  return (
    <section
      aria-label="Visual"
      aria-busy={loading || undefined}
      className={`rounded-tile border border-line p-3 ${loading ? "invisible" : ""}`}
    >
      {v ? (
        <div className="flex items-center gap-4">
          <Link
            to={path(`/studio/${v.id}`)}
            aria-label="Open the visual in Studio"
            className="shrink-0"
          >
            <VisualThumb spec={v.spec} className="w-20 rounded-md" />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="text-body-sm">{slidesLabel(v.format, v.spec.slides.length)}</p>
            <p className="mono-label text-muted">
              Made in Studio · {format(new Date(v.created_at), "d MMM")}
            </p>
            <Link to={path(`/studio/${v.id}`)} className={buttonClass("secondary", "mt-2")}>
              Edit in Studio
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-body-sm font-medium">No visual yet</p>
            <p className="text-small text-muted">
              Studio makes 4 options from this card, in {short}’s brand.
            </p>
          </div>
          <Link to={path(`/studio/new?card=${cardId}`)} className={buttonClass("secondary")}>
            Make a visual
          </Link>
        </div>
      )}
    </section>
  );
}
