import { useNavigate } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useClient, useClientPath } from "../../lib/useClient";
import { useBrand } from "../brand/brand-api";
import { isSetUp, studioReady } from "../brand/brand-rules";

/**
 * Studio (19e in B2; the post maker arrives in S2). A soft block until the brand is ready: Studio makes
 * posts in the client's colours, fonts and voice, so Look and Voice must be confirmed first. Before the
 * brand exists the button opens the Brand page (18a: find it, or start with a simple look); after a scan
 * it says "Check the brand".
 */
export function StudioPage() {
  const client = useClient();
  const clientId = client.data?.id;
  const brand = useBrand(clientId);
  const navigate = useNavigate();
  const path = useClientPath();
  const short = client.data?.short_name?.trim() || client.data?.name || "";
  const header = (
    <PageHeader
      title="Studio"
      description={
        short
          ? `What ${short}’s feed will look like. Every post starts from a calendar card.`
          : undefined
      }
    />
  );

  if (client.isError || brand.isError)
    return (
      <>
        {header}
        <LoadError title="Couldn’t load Studio" onRetry={() => void brand.refetch()} />
      </>
    );
  if (!clientId || brand.isPending)
    return (
      <>
        {header}
        <div aria-busy="true" aria-label="Loading Studio">
          <SkeletonCard className="h-72" />
        </div>
      </>
    );

  const b = brand.data;
  if (!studioReady(b)) {
    const started = isSetUp(b);
    return (
      <>
        {header}
        <section
          aria-labelledby="studio-not-ready"
          className="flex flex-col items-center gap-4 rounded-card border border-line bg-surface px-6 py-12 text-center md:py-20"
        >
          <BlipIdle className="h-auto w-16" />
          <h2 id="studio-not-ready" className="text-heading">
            Set up {short}’s brand first
          </h2>
          <p className="max-w-130 text-body text-muted">
            {started
              ? `Studio makes posts in ${short}’s colours, fonts and voice. Confirm the look and the voice on the Brand page first.`
              : `Studio makes posts in ${short}’s colours, fonts and voice. It takes Blip about a minute to find them.`}
          </p>
          <Button onClick={() => navigate(path("/brand"))}>
            {started ? "Check the brand" : `Find ${short}’s brand`}
          </Button>
        </section>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="rounded-card border border-line bg-surface">
        <EmptyState
          label="Coming next"
          title="The brand is ready"
          text="Making posts from calendar cards arrives with the next Studio update."
          actions={
            <Button variant="secondary" onClick={() => navigate(path("/calendar"))}>
              Open the calendar
            </Button>
          }
        />
      </div>
    </>
  );
}
