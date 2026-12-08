import { useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useClient } from "../../lib/useClient";
import { useWatchTerms } from "./community-api";
import { FindPostsButton, FindPostsDialog } from "./FindPosts";
import { useFindPosts } from "./useFindPosts";
import { WatchlistSetup } from "./WatchlistSetup";

/**
 * Community (Slice 19, Figma 21a / 21b / M21): conversations to join for the current client. Team only.
 * The watchlist (21b) shows on the first visit (no terms yet) and from the Watchlist button (?watchlist).
 * Find posts (19c): cost dialog first; "Save and find posts" opens it too.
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
    <>
      <PageHeader
        title="Community"
        description={`Conversations to join for ${name}`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setParams({ watchlist: "" })}>
              Watchlist
            </Button>
            <FindPostsButton progress={find.progress} onClick={find.open} />
          </>
        }
      />
      {/* Slice 19d adds the feed. */}
      <EmptyState
        label="Community"
        title="No posts yet"
        text="Press Find posts to look for new conversations on the watchlist."
      />
      {dialog}
    </>
  );
}
