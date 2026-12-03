import { LayoutList } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { LoadError } from "../../components/LoadError";
import { SkeletonCard } from "../../components/Skeleton";
import { useAuth } from "../../lib/auth/auth-context";
import { useClient, useClientPath } from "../../lib/useClient";
import { useBrand } from "../brand/brand-api";
import { isSetUp, studioReady } from "../brand/brand-rules";
import { BlipStart } from "./BlipStart";
import { waitingForMe } from "./posts-logic";
import { useClientPosts, useClientReviews } from "./review-api";

/**
 * Studio (19e in B2). Design with Blip (2 Dec): once the brand is ready it opens as a conversation (19m,
 * BlipStart), replacing the week plan (19a). A soft block until the brand is ready: Studio makes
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
      <PostsLink clientId={clientId} />
      <BlipStart />
    </>
  );
}

/** Review flow (3 Dec): the Posts view, with how many are waiting for you. */
function PostsLink({ clientId }: { clientId: string }) {
  const path = useClientPath();
  const { user } = useAuth();
  const posts = useClientPosts(clientId);
  const reviews = useClientReviews(clientId);
  const waiting = user
    ? (posts.data ?? []).filter((r) => waitingForMe(r, reviews.data ?? [], user.id)).length
    : 0;
  return (
    <div className="flex justify-end">
      <Link
        to={path(waiting ? "/studio/posts?filter=waiting" : "/studio/posts")}
        className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-body-sm font-medium hover:bg-soft md:min-h-9"
      >
        <LayoutList size={16} aria-hidden="true" />
        Posts
        {waiting > 0 && (
          <span className="rounded-full bg-ink px-2 py-0.5 text-small text-white">
            {waiting} waiting for you
          </span>
        )}
      </Link>
    </div>
  );
}
