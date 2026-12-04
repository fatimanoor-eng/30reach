import { format } from "date-fns";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { backState } from "../../lib/back-nav";
import { ModalPresence } from "../../components/ModalPresence";
import { buttonClass } from "../../components/button-class";
import { useClient, useClientPath } from "../../lib/useClient";
import { slidesLabel } from "./maker-logic";
import { useCardVisuals } from "./studio-api";
import { DownloadDialog } from "./DownloadDialog";
import { StatusPill } from "./StudioReview";
import { VisualThumb } from "./VisualThumb";

/**
 * 09 card drawer, top of Details: the visual attached to this card (Edit in Studio), or "No visual yet" with
 * Make a visual (opens the maker with this card; a draft made from it earlier opens again). Download (19g)
 * sits beside Edit in Studio.
 */
export function CardVisual({ cardId }: { cardId: string }) {
  const client = useClient();
  const path = useClientPath();
  const location = useLocation();
  const short = client.data?.short_name?.trim() || client.data?.name || "";
  const visuals = useCardVisuals(client.data?.id, [cardId]);
  const v = visuals.data?.get(cardId);
  // While loading: the "No visual yet" layout, so the drawer doesn't jump when the answer comes.
  const loading = visuals.isPending && visuals.fetchStatus !== "idle";
  const [downloadOpen, setDownloadOpen] = useState(false);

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
            state={backState(location)}
            aria-label="Open the visual in Studio"
            className="shrink-0"
          >
            <VisualThumb spec={v.spec} className="w-20 rounded-md" />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="text-body-sm">{slidesLabel(v.format, v.spec.slides.length)}</p>
            <p className="ui-label text-muted">
              Made in Studio · {format(new Date(v.created_at), "d MMM")}
            </p>
            {/* S4: sent, approved and posted together with this card (one Send for review below). */}
            {v.status !== "draft" && (
              <p className="mt-1">
                <StatusPill row={v} />
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Link
                to={path(`/studio/${v.id}`)}
                state={backState(location)}
                className={buttonClass("secondary")}
              >
                Edit in Studio
              </Link>
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className={buttonClass("secondary")}
              >
                Download
              </button>
            </div>
          </div>
          <ModalPresence open={downloadOpen}>
            <DownloadDialog open={downloadOpen} onClose={() => setDownloadOpen(false)} row={v} />
          </ModalPresence>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-body-sm font-medium">No visual yet</p>
            <p className="text-small text-muted">
              Studio makes 4 options from this card, in {short}’s brand.
            </p>
          </div>
          <Link
            to={path(`/studio/new?card=${cardId}`)}
            state={backState(location)}
            className={buttonClass("secondary")}
          >
            Make a visual
          </Link>
        </div>
      )}
    </section>
  );
}
