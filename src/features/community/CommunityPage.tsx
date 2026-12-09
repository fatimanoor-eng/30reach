import { useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { BackLink } from "../../components/BackLink";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useClient } from "../../lib/useClient";
import { useLastCommunityRun, useWatchTerms } from "./community-api";
import { lastRunLine } from "./community-feed";
import { CommunityFeed } from "./CommunityFeed";
import { FindPostsButton, FindPostsDialog } from "./FindPosts";
import { useFindPosts } from "./useFindPosts";
import { WatchlistSetup } from "./WatchlistSetup";

/**
 * Community (Slice 19, Figma 21a / 21b / M21): conversations to join for the current client. Team only.
 * The watchlist (21c, 11 Dec) shows on the first visit (no terms yet) and from the Watchlist button
 * (?watchlist); its changes save at once. Find posts (19c): cost dialog first, from either page; once it
 * starts, the feed shows it running. The feed (19d): CommunityFeed.
 */
export function CommunityPage() {
  const client = useClient();
  const terms = useWatchTerms();
  const [params, setParams] = useSearchParams();
  const name = client.data?.name ?? "the client";
  const clientId = client.data?.id ?? null;
  const find = useFindPosts(clientId);
  const location = useLocation();
  // First visit: stay on the watchlist after the first term is added (until Back or Find posts), so it isn't
  // swapped for the feed under the person's hands.
  const [stay, setStay] = useState(false);
  if (terms.data?.length === 0 && !stay) setStay(true);
  const showWatchlist = params.has("watchlist") || (terms.data?.length ?? 0) === 0 || stay;
  const lastRun = useLastCommunityRun();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a fresh clock with each run
  const now = useMemo(() => new Date(), [lastRun.data]);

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
      onStarted={(runId, taskIds) => {
        void find.drive(runId, taskIds);
        // From the watchlist: over to the feed, where the run shows.
        setStay(false);
        if (params.has("watchlist")) setParams({}, { replace: true });
      }}
    />
  );

  if (showWatchlist) {
    const lastLine = lastRun.data && !find.progress ? lastRunLine(lastRun.data, now) : "";
    return (
      <>
        {terms.data.length > 0 && (
          <BackLink
            fallback={{ label: "Community", to: location.pathname }}
            onClick={() => setStay(false)}
            className="mb-2"
          />
        )}
        <PageHeader
          title="Watchlist"
          crumbs={["Community", "Watchlist"]}
          description={`30reach searches these for ${name} when you press Find posts.`}
          // Phones: the line goes under the title, so Find posts stays next to it (as on the feed).
          subline={
            lastLine ? <p className="text-small text-muted md:hidden">{lastLine}</p> : undefined
          }
          actions={
            <>
              {lastLine && (
                <span className="hidden text-small text-muted md:inline">{lastLine}</span>
              )}
              <FindPostsButton
                progress={find.progress}
                onClick={find.open}
                disabled={terms.data.length === 0}
              />
            </>
          }
        />
        <WatchlistSetup saved={terms.data} />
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
