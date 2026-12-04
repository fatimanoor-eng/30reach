// Review flow (3 Dec 2026, from the live review test; no Figma frame yet: Figma catch-up). What the person
// asked to review sees at /studio/:id: Approve (the only primary) and Request changes, "Fatima asked: '…'",
// the post in a phone feed ("In the feed"), the checks, the comments and a quiet Download. No editing, no
// Attach to card, no Send for review: a reviewer answers, the author edits.
import { Download } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "../../app/PageHeader";
import { BackLink } from "../../components/BackLink";
import { useClientPath } from "../../lib/useClient";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { CardComments } from "../comments/CardComments";
import { FeedPreview } from "./FeedPreview";
import { ApproveButton, RequestChangesButton, ReviewNote, StatusPill } from "./StudioReview";
import type { VisualRow } from "./studio-api";
import type { VisualSpec } from "./visual-spec";

export function ReviewScreen({
  row,
  spec,
  meta,
  caption,
  checks,
  highlight,
  onDownload,
  modals,
}: {
  row: VisualRow;
  spec: VisualSpec;
  meta: string;
  caption: string | null | undefined;
  checks: ReactNode;
  highlight: string | null;
  onDownload: () => void;
  modals: ReactNode;
}) {
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const path = useClientPath();
  const quietDownload = (
    <button
      type="button"
      onClick={onDownload}
      className="inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-body-sm text-muted hover:text-ink md:min-h-10"
    >
      <Download size={16} aria-hidden="true" />
      Download
    </button>
  );
  const comments = (
    <section
      aria-labelledby="review-comments"
      className="rounded-card border border-line bg-surface p-5"
    >
      <h2 id="review-comments" className="mb-4 ui-label">
        Comments
      </h2>
      <CardComments
        visualId={row.id}
        highlight={highlight}
        variant={tabletUp ? "panel" : "sheet"}
      />
    </section>
  );
  const feed = (
    <section aria-labelledby="review-feed" className="rounded-card bg-soft p-4 md:p-6">
      <h2 id="review-feed" className="mb-4 ui-label text-muted">
        In the feed
      </h2>
      <FeedPreview spec={spec} caption={caption} platform={row.platform} format={row.format} />
    </section>
  );
  const checksCard = <div className="rounded-card border border-line bg-surface p-5">{checks}</div>;

  if (!tabletUp)
    return (
      <>
        <BackLink fallback={{ label: "Posts", to: path("/studio/posts") }} className="mb-3" />
        <h1 className="text-title">{row.title}</h1>
        <p className="mt-1 ui-label text-muted">{meta}</p>
        <p className="mt-2">
          <StatusPill row={row} />
        </p>
        <div className="mt-4 flex flex-col gap-4">
          <ReviewNote row={row} />
          {feed}
          <div className="flex flex-col gap-2">
            <ApproveButton row={row} fullWidth />
            <RequestChangesButton row={row} fullWidth />
            {quietDownload}
          </div>
          {checksCard}
          {comments}
        </div>
        {modals}
      </>
    );

  return (
    <>
      {/* 4 Dec: back to where it was opened from (Posts, a notification…), else Posts. */}
      <BackLink fallback={{ label: "Posts", to: path("/studio/posts") }} className="mb-2" />
      <PageHeader
        title={row.title}
        crumbs={["Studio", "Posts"]}
        subline={
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-muted">
            <span>{meta}</span>
            <StatusPill row={row} />
          </p>
        }
        actions={
          <div className="flex items-center gap-2">
            {quietDownload}
            <RequestChangesButton row={row} />
            <ApproveButton row={row} />
          </div>
        }
      />
      <ReviewNote row={row} className="mb-4" />
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_380px]">
        {feed}
        <div className="flex flex-col gap-4 xl:sticky xl:top-6">
          {checksCard}
          {comments}
        </div>
      </div>
      {modals}
    </>
  );
}
