// Review v2, Round A: the data the links list (24a), a link's page (24b) and the drafts page share: links, posts,
// comments, my reads, rounds (Round C), the rows worked out from them, and signed URLs for each post's cover.
import { useMemo } from "react";
import { useClient } from "../../../lib/useClient";
import {
  useMediaUrls,
  useReviewComments,
  useReviewLinks,
  useReviewPosts,
  useReviewReads,
  useReviewRounds,
} from "../review-api";
import { linkRows } from "./link-summary";

const NO_READS: ReadonlyMap<string, string> = new Map();

export function useReviewHome() {
  const client = useClient();
  const clientId = client.data?.id;
  const links = useReviewLinks(clientId);
  const posts = useReviewPosts(clientId);
  const comments = useReviewComments(clientId);
  const reads = useReviewReads(!!clientId);
  const rounds = useReviewRounds(clientId);

  const rows = useMemo(
    () => linkRows(links.data ?? [], posts.data ?? [], comments.data ?? [], reads.data ?? NO_READS),
    [links.data, posts.data, comments.data, reads.data],
  );
  const covers = useMemo(
    () => (posts.data ?? []).flatMap((p) => (p.media[0] ? [p.media[0].path] : [])),
    [posts.data],
  );
  const urls = useMediaUrls(covers);

  return {
    clientId,
    links,
    posts,
    comments: comments.data ?? [],
    reads: reads.data ?? NO_READS,
    rounds: rounds.data ?? [],
    rows,
    urls: urls.data,
    isError: client.isError || links.isError || posts.isError || rounds.isError,
    isPending: !clientId || links.isPending || posts.isPending || rounds.isPending,
    retry: () => {
      void links.refetch();
      void posts.refetch();
      void comments.refetch();
      void rounds.refetch();
    },
  };
}
