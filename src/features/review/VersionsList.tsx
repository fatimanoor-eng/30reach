// Review v2, Round B1 (14 Dec 2026, Figma 24c "Versions · One idea, shaped per platform"): one row per platform. An on
// version shows its cover, "Carousel · main media" (or what it still needs) and its status dot; pressing it opens it in
// the panel below and on the preview. An off version is a dashed row with a "+": pressing it turns it on.
import { FileText, Plus } from "lucide-react";
import type { VersionStatus } from "../../../supabase/functions/_shared/review-versions";
import { PLATFORM_LOGO } from "./PlatformChips";
import { REVIEW_PLATFORM_NAME, REVIEW_PLATFORMS, type ReviewPlatform } from "./review-rules";
import type { Composer, ComposerItem } from "./use-composer";
import {
  needsLine,
  offLine,
  VERSION_STATUS_DOT,
  VERSION_STATUS_LABEL,
  versionLine,
} from "./version-rules";

export function VersionsList({
  composer,
  statuses,
  urls,
}: {
  composer: Composer;
  /** The client's decision on each saved version. */
  statuses: Partial<Record<ReviewPlatform, VersionStatus>>;
  urls: Map<string, string> | undefined;
}) {
  const { state } = composer;
  return (
    <div>
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <h3 id="versions-label" className="text-body-sm font-medium">
          Versions
        </h3>
        <span className="text-small text-muted">One idea, shaped per platform</span>
      </div>
      <ul aria-labelledby="versions-label" className="flex flex-col gap-2">
        {REVIEW_PLATFORMS.map((p) => {
          const Logo = PLATFORM_LOGO[p];
          const name = REVIEW_PLATFORM_NAME[p];
          if (!state.platforms.includes(p))
            return (
              <li key={p}>
                <button
                  type="button"
                  onClick={() => composer.setPlatform(p, true)}
                  aria-label={`Turn on ${name}`}
                  className="flex min-h-14 w-full items-center gap-2.5 rounded-control border border-dashed border-line-dash px-3 py-2.5 text-left text-muted hover:border-ink hover:text-ink"
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex h-9.5 w-7.5 shrink-0 items-center justify-center rounded-xs border border-line"
                  >
                    <Plus size={12} />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-body-sm">
                      <Logo size={12} />
                      {name}
                    </span>
                    <span className="block text-small">{offLine(p, state.items)}</span>
                  </span>
                </button>
              </li>
            );

          const items = composer.itemsFor(p);
          const needs = needsLine(p, items);
          const line = needs
            ? needs.charAt(0).toUpperCase() + needs.slice(1)
            : versionLine(p, composer.formats[p] ?? null, {
                own: !!state.own[p],
                files: items.length,
                parts: state.thread.length,
              });
          const status = statuses[p];
          const current = state.selected === p;
          return (
            <li key={p}>
              <button
                type="button"
                onClick={() => composer.select(p)}
                aria-current={current || undefined}
                aria-label={`${name}, ${line}${status ? `, ${VERSION_STATUS_LABEL[status].toLowerCase()}` : ""}`}
                className={`flex min-h-14 w-full items-center gap-2.5 rounded-control border bg-surface px-3 py-2.5 text-left ${
                  current ? "border-ink ring-1 ring-ink" : "border-line hover:border-ink"
                }`}
              >
                <Cover item={items[0]} urls={urls} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-body-sm font-medium">
                    <Logo size={12} />
                    {name}
                  </span>
                  <span
                    className={`block truncate text-small ${needs ? "text-spark-text" : "text-muted"}`}
                  >
                    {line}
                  </span>
                </span>
                {status && (
                  <span
                    aria-hidden="true"
                    title={VERSION_STATUS_LABEL[status]}
                    data-testid="version-status"
                    data-status={status}
                    className={`size-2 shrink-0 rounded-full ${VERSION_STATUS_DOT[status]}`}
                  />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Cover({
  item,
  urls,
}: {
  item: ComposerItem | undefined;
  urls: Map<string, string> | undefined;
}) {
  const box = "h-9.5 w-7.5 shrink-0 overflow-hidden rounded-xs bg-soft";
  if (!item) return <span aria-hidden="true" className={box} />;
  if (item.type === "pdf")
    return (
      <span
        aria-hidden="true"
        className={`${box} inline-flex items-center justify-center text-muted`}
      >
        <FileText size={14} />
      </span>
    );
  const url = item.localUrl ?? urls?.get(item.path) ?? null;
  return (
    <span aria-hidden="true" className={box}>
      {url &&
        (item.type === "video" ? (
          <video
            src={`${url}#t=0.1`}
            muted
            playsInline
            preload="metadata"
            className="size-full object-cover"
          />
        ) : (
          <img src={url} alt="" className="size-full object-cover" />
        ))}
    </span>
  );
}
