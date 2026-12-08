import { useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useClient } from "../../lib/useClient";
import { useWatchTerms } from "./community-api";
import { WatchlistSetup } from "./WatchlistSetup";

/**
 * Community (Slice 19, Figma 21a / 21b / M21): conversations to join for the current client. Team only.
 * The watchlist (21b) shows on the first visit (no terms yet) and from the Watchlist button (?watchlist).
 */
export function CommunityPage() {
  const client = useClient();
  const terms = useWatchTerms();
  const [params, setParams] = useSearchParams();
  const name = client.data?.name ?? "the client";
  const showWatchlist = params.has("watchlist") || (terms.data?.length ?? 0) === 0;

  if (terms.isError) {
    return (
      <>
        <PageHeader title="Community" />
        <LoadError title="Couldn’t load the watchlist" onRetry={() => void terms.refetch()} />
      </>
    );
  }
  if (!terms.data) {
    return (
      <>
        <PageHeader title="Community" />
        <SkeletonCard className="h-64" />
      </>
    );
  }

  if (showWatchlist) {
    return (
      <>
        <PageHeader
          title="Community"
          description={`Pick where ${name}’s people talk. 30reach finds new posts there for the team to join.`}
        />
        <WatchlistSetup
          saved={terms.data}
          saveLabel="Save"
          onSaved={() => setParams({}, { replace: true })}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Community"
        description={`Conversations to join for ${name}`}
        actions={
          <Button variant="secondary" onClick={() => setParams({ watchlist: "" })}>
            Watchlist
          </Button>
        }
      />
      {/* Slice 19c adds Find posts, 19d the feed. */}
      <EmptyState
        label="Community"
        title="No posts yet"
        text="The watchlist is saved. Finding posts arrives in the next update."
      />
    </>
  );
}
