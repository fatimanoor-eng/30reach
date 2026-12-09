import { useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useClient } from "../../lib/useClient";
import { useWatchTerms } from "./community-api";
import { CommunityFeed } from "./CommunityFeed";
import { FindPostsDialog } from "./FindPosts";
import { useFindPosts } from "./useFindPosts";
import { WatchlistSetup } from "./WatchlistSetup";

/**
 * Community (Slice 19, Figma 21a / 21b / M21): conversations to join for the current client. Team only.
 * The watchlist (21b) shows on the first visit (no terms yet) and from the Watchlist button (?watchlist).
 * Find posts (19c): cost dialog first; "Save and find posts" opens it too. The feed (19d): CommunityFeed.
 */
export function CommunityPage() {
  const client = useClient();
  const terms = useWatchTerms();
  const [params, setParams] = useSearchParams();
  const name = client.data?.name ?? "the client";
  const clientId = client.data?.id ?? null;
  const find = useFindPosts(clientId);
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

  const dialog = clientId && (
    <FindPostsDialog
      clientId={clientId}
      open={find.dialogOpen}
      onClose={find.close}
      onStarted={(runId, taskIds) => void find.drive(runId, taskIds)}
    />
  );

  if (showWatchlist) {
    return (
      <>
        <PageHeader
          title="Community"
          description={`Pick where ${name}’s people talk. 30reach finds new posts there for the team to join.`}
        />
        <WatchlistSetup
          saved={terms.data}
          saveLabel="Save and find posts"
          onSaved={() => {
            setParams({}, { replace: true });
            if (!find.running) find.open();
          }}
        />
        {dialog}
      </>
    );
  }

  return (
    <CommunityFeed
      name={name}
      terms={terms.data}
      find={find}
      onWatchlist={() => setParams({ watchlist: "" })}
      dialog={dialog}
    />
  );
}
