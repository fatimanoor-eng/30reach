import { useState } from "react";
import { Card } from "../../components/Card";
import { compareColor, type CompareColor } from "../../lib/brand-selection";
import { useBrandSelection } from "../../lib/brand-selection-context";
import { formatCompact, plural, sharePct } from "../../lib/format";
import { InfoTip } from "../../components/InfoTip";
import { SegmentedControl } from "../../components/SegmentedControl";
import { type Platform, PLATFORM_ICON, PLATFORM_NAME, PLATFORMS } from "../../lib/platforms";
import { YouPill } from "../../components/YouPill";
import { formatDelta, formatFollowers, formatRate } from "./followers";
import { phoneRows, youSummary } from "./self-audit";
import { SMALL_SAMPLE, VIRAL_SHARE } from "./metrics";
import type { LeaderRow, LeaderSort } from "./metrics";

export const RATE_HELP =
  "Engagement rate = a typical post's engagement ÷ the brand's followers on that platform (the median post, so one viral post doesn't set it). It's fairer between big and small accounts. Followers come from your pulls; “—” means the count wasn't available.";

/** "2.1×", "0.8×". */
const times = (n: number | null) =>
  n === null ? "—" : `${n >= 10 ? Math.round(n) : n.toFixed(1)}×`;

const FILL: Record<CompareColor, string> = {
  ink: "bg-ink",
  pop: "bg-pop",
  blue: "bg-blue",
  fresh: "bg-fresh",
};
const MOBILE_ROWS = 4;

/**
 * Leaderboard (04 / M02): sorted by the typical post's engagement (median likes + comments; audit 1 Dec,
 * #10), or (26 Nov) by engagement rate. Followers + growth since the previous pull from the pulls. Click a
 * brand = select its pill. Bars: #1 ink, others grey; in compare mode the brands' compare colours. ▲/▼ =
 * rank change since the previous pull in the sort shown (05e, #11). Mean likes / comments: in the
 * engagement cell's tooltip.
 * All platforms (#9): "Vs. average" (each brand's typical post against the typical post on its own
 * platform) instead of raw engagement, and followers per platform, never added up.
 */
export function LeaderboardCard({
  rowsFor,
  rankDelta,
  firstPull,
  title = "Leaderboard",
  allPlatforms = false,
}: {
  /** The rows in the chosen order. */
  rowsFor: (sortBy: LeaderSort) => LeaderRow[];
  /** Rank changes since the previous pull, per sort. */
  rankDelta?: Partial<Record<LeaderSort, Map<string, number>>>;
  /** Brands that weren't in the previous pull: "First pull", never a move. */
  firstPull?: Set<string>;
  title?: string;
  /** Overview's All view (relative scores, followers per platform). */
  allPlatforms?: boolean;
}) {
  const { selected, toggle } = useBrandSelection();
  const [showAll, setShowAll] = useState(false);
  const [sortBy, setSortBy] = useState<LeaderSort>("engagement");
  const rows = rowsFor(sortBy);
  // Self-audit (06e / M06e): "You" in its real place, tinted, with where you rank under the title.
  const you = youSummary(rows, sortBy, allPlatforms);
  const compare = selected.length >= 2;
  const max = Math.max(...rows.map((r) => r.share), 0.0001);

  const isPicked = (row: LeaderRow) => selected.includes(row.brand.id);
  const barColor = (row: LeaderRow) => {
    const c = compare ? compareColor(selected, row.brand.id) : null;
    if (c) return FILL[c];
    return row.rank === 1 || isPicked(row) ? "bg-ink" : "bg-sidebar-text";
  };
  // One brand picked: its row is marked (audit 1 Dec), like its lit pill.
  const rowTone = (row: LeaderRow) =>
    row.brand.isSelf ? "bg-tint-you" : selected.length === 1 && isPicked(row) ? "bg-bg" : "";
  const rankTone = (row: LeaderRow) => (row.brand.isSelf ? "font-semibold text-ink" : "text-muted");

  // Plain render helpers (not components) so React doesn't remount them on every render.
  const delta = (id: string) => {
    if (firstPull?.has(id))
      return tag("First pull", "Not in the previous pull, so there’s no move yet");
    const d = rankDelta?.[sortBy]?.get(id);
    if (!d) return null;
    return (
      <span
        className={`ml-2 font-mono text-label whitespace-nowrap ${d > 0 ? "text-fresh" : "text-spark"}`}
      >
        <span aria-hidden="true">{d > 0 ? "▲" : "▼"}</span> {Math.abs(d)}
        <span className="sr-only"> {d > 0 ? "up" : "down"} since the last pull</span>
      </span>
    );
  };

  const tag = (text: string, help: string) => (
    <span
      title={help}
      className="ml-2 rounded-sm bg-soft px-1 font-mono text-label whitespace-nowrap text-muted"
    >
      {text}
    </span>
  );
  const sampleHint = (row: LeaderRow) => (
    <>
      {row.smallSample &&
        tag(
          "small sample",
          `Fewer than ${SMALL_SAMPLE} posts in this range, so numbers can swing a lot`,
        )}
      {row.viral &&
        tag(
          "mostly one viral post",
          `One post holds ${Math.round(VIRAL_SHARE * 100)}% or more of this brand's engagement here; the typical post is ranked, not the average`,
        )}
    </>
  );

  /** The engagement cell: "Vs. average" on All, the typical post's engagement elsewhere. */
  const engValue = (row: LeaderRow) =>
    !row.counted ? "—" : allPlatforms ? times(row.relative) : formatCompact(row.typicalEngagement);
  const engTitle = (row: LeaderRow) =>
    row.counted
      ? `${allPlatforms ? `Typical post ${times(row.relative)} the typical post on its platform (all brands here). ` : ""}Average: ${formatCompact(row.avgLikes)} likes + ${formatCompact(row.avgComments)} comments per post`
      : undefined;

  /** On All: each platform's count with its icon (never a sum). */
  const followersBy = (row: LeaderRow, className = "") => {
    const list = PLATFORMS.filter((p) => row.followersBy[p] !== undefined);
    if (!list.length) return <span className={className}>—</span>;
    return (
      <span className={`inline-flex flex-wrap gap-x-2 gap-y-0.5 ${className}`}>
        {list.map((p: Platform) => {
          const Icon = PLATFORM_ICON[p];
          return (
            <span key={p} className="inline-flex items-center gap-1 whitespace-nowrap">
              <Icon size={12} aria-label={PLATFORM_NAME[p]} />
              {formatFollowers(row.followersBy[p])}
            </span>
          );
        })}
      </span>
    );
  };

  const growth = (row: LeaderRow) => {
    const d = formatDelta(row.followers.delta);
    if (!d) return null;
    const up = (row.followers.delta ?? 0) > 0;
    return (
      <span className={`block font-mono text-label ${up ? "text-fresh" : "text-spark-text"}`}>
        {d} <span aria-hidden="true">{up ? "↑" : "↓"}</span>
        <span className="sr-only"> since the last pull</span>
      </span>
    );
  };

  const bar = (row: LeaderRow, className = "") => (
    <div className={`h-1.5 overflow-hidden rounded-full bg-soft ${className}`} aria-hidden="true">
      <div
        className={`h-full rounded-full ${barColor(row)}`}
        style={{ width: `${(row.share / max) * 100}%` }}
      />
    </div>
  );

  return (
    <Card
      title={title}
      subline={
        you && (
          <p className="flex items-center gap-2 text-small text-muted">
            <YouPill />
            <span className="hidden md:inline">{you.long}</span>
            <span className="md:hidden">{you.short}</span>
          </p>
        )
      }
      action={
        <span className="flex items-center gap-2">
          <SegmentedControl
            label="Sort the leaderboard by"
            value={sortBy}
            onChange={setSortBy}
            options={[
              { value: "engagement", label: "Engagement" },
              { value: "rate", label: "Engagement rate" },
            ]}
          />
          <InfoTip text={RATE_HELP} label="What is engagement rate?" />
        </span>
      }
    >
      {/* Tablet / desktop: full table */}
      {/* overflow-x-auto: a long name or tags never widen the page (768 px) */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-line mono-label text-muted">
              <th className="py-2 pr-4 font-normal">Brand</th>
              <th className="py-2 pr-4 font-normal">Posts</th>
              <th className="py-2 pr-4 font-normal">Followers</th>
              <th className="py-2 pr-4 font-normal">
                {allPlatforms ? "Vs. average" : "Typical eng."}
              </th>
              <th className="py-2 pr-4 font-normal">Eng. rate</th>
              <th className="py-2 pr-4 font-normal">Share of engagement</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.brand.id} className={`text-body ${rowTone(row)}`}>
                <td className="py-2.5 pr-3">
                  <button
                    type="button"
                    onClick={() => toggle(row.brand.id)}
                    aria-pressed={selected.includes(row.brand.id)}
                    className={`inline-flex min-h-9 items-center gap-3 text-left hover:underline ${isPicked(row) || row.brand.isSelf ? "font-medium" : ""}`}
                  >
                    <span className={`font-mono text-label ${rankTone(row)}`}>
                      {String(row.rank).padStart(2, "0")}
                    </span>
                    {row.brand.name}
                    {row.brand.isSelf && <YouPill />}
                  </button>
                  {delta(row.brand.id)}
                  {(row.smallSample || row.viral) && (
                    <div className="flex flex-wrap gap-1 [&>span]:ml-0">{sampleHint(row)}</div>
                  )}
                </td>
                <td className="py-2.5 pr-4">{row.posts}</td>
                <td className="py-2.5 pr-4">
                  {allPlatforms ? (
                    followersBy(row, "font-mono text-label")
                  ) : (
                    <>
                      {formatFollowers(row.followers.count)}
                      {growth(row)}
                    </>
                  )}
                </td>
                <td className="py-2.5 pr-4" title={engTitle(row)}>
                  {engValue(row)}
                </td>
                <td className="py-2.5 pr-4">{formatRate(row.engagementRate)}</td>
                <td className="py-2.5 pr-4">
                  <div className="flex items-center gap-3">
                    {bar(row, "w-24 xl:w-28")}
                    <span className="font-mono text-label text-muted">{sharePct(row.share)}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: compact list (M02) */}
      <ol className="divide-y divide-line md:hidden">
        {phoneRows(rows, MOBILE_ROWS, showAll).map((row) => (
          // The You tint runs edge to edge in M06e: past the card's padding.
          <li
            key={row.brand.id}
            className={`${rowTone(row)} ${row.brand.isSelf ? "-mx-4 px-4" : ""}`}
          >
            <button
              type="button"
              onClick={() => toggle(row.brand.id)}
              aria-pressed={selected.includes(row.brand.id)}
              className="flex min-h-14 w-full items-center gap-3 py-2 text-left"
            >
              <span className={`font-mono text-label ${rankTone(row)}`}>
                {String(row.rank).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-body ${row.brand.isSelf ? "font-medium" : ""}`}>
                  {row.brand.name}
                  {row.brand.isSelf && <YouPill className="ml-2 align-middle" />}
                  {delta(row.brand.id)}
                  {sampleHint(row)}
                </span>
                {allPlatforms ? (
                  followersBy(row, "font-mono text-label text-muted")
                ) : (
                  <span className="block font-mono text-label text-muted">
                    {row.followers.count !== null
                      ? `${formatFollowers(row.followers.count)} followers`
                      : "Followers —"}
                    {formatDelta(row.followers.delta)
                      ? ` · ${formatDelta(row.followers.delta)}`
                      : ""}
                  </span>
                )}
                {bar(row, "mt-1.5 w-full max-w-44")}
              </span>
              <span className="text-right text-body">
                {sortBy === "rate" ? formatRate(row.engagementRate) : engValue(row)}
                <span className="block font-mono text-label text-muted">
                  {sortBy === "rate"
                    ? row.posts
                      ? engValue(row)
                      : ""
                    : formatRate(row.engagementRate)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {rows.length > MOBILE_ROWS && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-1 min-h-11 text-body-sm text-blue hover:underline md:hidden"
        >
          {showAll ? "Show fewer" : `Show all ${plural(rows.length, "brand")}`}
        </button>
      )}

      <p className="mt-4 hidden font-mono text-label text-muted md:block">
        <span className="uppercase">How to read this</span> ·{" "}
        {allPlatforms
          ? "Vs. average = a brand’s typical post against the typical (median) post on its own platform, all brands here (2× = twice as engaging), so TikTok and Instagram numbers aren’t mixed. Followers are per platform."
          : "Typical eng. = likes + comments on the median post, so one viral post doesn’t decide the rank."}{" "}
        Eng. rate = that ÷ followers. Longer bar = bigger share. Small sample = fewer than 10 posts.
      </p>
    </Card>
  );
}
