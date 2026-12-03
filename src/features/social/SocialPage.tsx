import { Info } from "lucide-react";
import { PageHeader } from "../../app/PageHeader";
import { BrandPills } from "../../components/BrandPills";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { KpiTile } from "../../components/KpiTile";
import { LoadError } from "../../components/LoadError";
import { Bone, Skeleton, SkeletonCard, SkeletonKpis } from "../../components/Skeleton";
import { useBrandSelection } from "../../lib/brand-selection-context";
import { type Platform, PLATFORM_NAME as NAME, TARGET_KEY, targetNoun } from "../../lib/platforms";
import { type Competitor, useBrandsWithSelf } from "../../lib/useCompetitors";
import { useOverviewFilters } from "../overview/filters";
import { type BrandRef, filterPosts, leaderboard } from "../overview/metrics";
import {
  DateRangeControl,
  DateRangeSelect,
  LastPulled,
  PlatformNav,
  PlatformPicker,
} from "../overview/OverviewControls";
import {
  type SavedPull,
  useFollowerTable,
  usePullPosts,
  useSavedPulls,
  useXCapped,
} from "../overview/useOverviewData";
import { LeaderboardCard } from "../overview/LeaderboardCard";
import { NoAccountsNote } from "../overview/NoAccountsNote";
import { brandRefs, rivalPosts } from "../overview/self-audit";
import { RefreshButton } from "../pulls/RefreshButton";
import { FormatsSideBySideCard, HashtagOverlapCard, HeadToHeadCard } from "./CompareCards";
import { BestTimesCard, FormatsCard, HashtagsCard, SocialTopPosts } from "./SocialCards";
import {
  facebookCapNote,
  facebookCappedBrands,
  X_CAP_NOTE,
  formatsByBrand,
  formatStats,
  hashtagOverlap,
  headToHead,
  heatmap,
  socialKpis,
  topHashtags,
} from "./social-metrics";

/**
 * Instagram, TikTok, LinkedIn and Facebook pages (06a all brands · 06b one brand · 06c compare 2–3;
 * M05 / M06). Same layout for all; TikTok shows views, LinkedIn reposts, Facebook shares + video views
 * (likes / reactions + comments still rank). LinkedIn (15b) and Facebook (16b) have no Figma frame: they
 * reuse these. Reads the last saved pull only — never fetches from Firecrawl. Date range from the URL,
 * brand pills shared with Overview. Mobile: one "Social" tab with a "Platform ⌄" bottom-sheet picker.
 */
export function SocialPage({ platform }: { platform: Platform }) {
  const saved = useSavedPulls();
  // Self-audit (2 Dec): the client's own row ("You") first, as on Overview.
  const competitors = useBrandsWithSelf();
  const { selected } = useBrandSelection();
  // Short names on pills, the leaderboard and charts (27 Nov); the full name stays in fullName.
  const brands: BrandRef[] = brandRefs(competitors.data ?? []);
  const chosen = selected
    .map((id) => brands.find((b) => b.id === id))
    .filter((b): b is BrandRef => !!b);

  const title =
    chosen.length === 0
      ? NAME[platform]
      : `${chosen.map((b) => b.name).join(" vs ")} on ${NAME[platform]}`;
  // Polish #18: one brand picked shows its name on phones too (the lit pill may be scrolled away).
  const mobileTitle = chosen.length >= 1 ? chosen.map((b) => b.name).join(" vs ") : "Social";
  const crumbs = [NAME[platform], ...(chosen.length >= 2 ? ["Compare"] : [])];
  const latest = saved.data?.latest ?? null;

  const header = (
    <>
      <PageHeader
        title={title}
        mobileTitle={mobileTitle}
        crumbs={crumbs}
        subline={
          latest && (
            <LastPulled
              startedAt={latest.started_at}
              carried={latest.carried}
              platform={platform}
              className="hidden md:flex"
            />
          )
        }
        actions={
          <>
            {/* Wrapper hides it on mobile: SegmentedControl sets inline-flex, which beats `hidden`. */}
            <span className="hidden md:inline-flex">
              <DateRangeControl />
            </span>
            <RefreshButton />
          </>
        }
      />
      {/* Phones (M05 Social tab): "Platform ⌄" chip → bottom sheet, platforms only (All is Overview). */}
      <PlatformPicker current={platform} className="mb-4 w-full md:hidden" />
      {/* Tablet/desktop: the same switch as Overview (All → /overview). */}
      <div className="mb-4 hidden md:flex">
        <PlatformNav current={platform} />
      </div>
      {latest && (
        <div className="mb-4 flex items-center justify-between gap-3 md:hidden">
          <LastPulled
            startedAt={latest.started_at}
            carried={latest.carried}
            platform={platform}
            className="flex min-w-0"
          />
          <DateRangeSelect />
        </div>
      )}
      <BrandPills brands={brands} />
      <NoAccountsNote className="mt-3" />
    </>
  );

  if (saved.isError || competitors.isError) {
    return (
      <>
        {header}
        <LoadError
          className="mt-6"
          title="The saved pull didn’t load"
          text="Check your connection and try again. Nothing was pulled or changed."
          onRetry={() => void Promise.all([saved.refetch(), competitors.refetch()])}
        />
      </>
    );
  }
  if (!saved.data || !competitors.data) {
    return (
      <>
        {header}
        <SocialSkeleton />
      </>
    );
  }
  if (!latest) {
    return (
      <>
        {header}
        <Card className="mt-6">
          <EmptyState
            label="No pull yet"
            title={`No ${NAME[platform]} posts yet`}
            text="Press Refresh to pull your competitors’ public posts. Overview shows what a pull costs first."
          />
        </Card>
      </>
    );
  }
  return (
    <>
      {header}
      <SocialBody
        latest={latest}
        previousId={saved.data?.previous?.id ?? null}
        platform={platform}
        brands={brands}
        chosen={chosen}
        competitors={competitors.data}
      />
      {platform === "youtube" && <YouTubeSource />}
    </>
  );
}

function SocialBody({
  latest,
  previousId,
  platform,
  brands,
  chosen,
  competitors,
}: {
  latest: SavedPull;
  /** The pull before, for follower growth (26 Nov). */
  previousId: string | null;
  platform: Platform;
  brands: BrandRef[];
  chosen: BrandRef[];
  competitors: Competitor[];
}) {
  const { days } = useOverviewFilters();
  const { selected } = useBrandSelection();
  const latestPosts = usePullPosts(latest.id);
  const xCapped = useXCapped(latest.id, platform === "x");
  const followers = useFollowerTable(latest.id, previousId);

  if (latestPosts.isError) {
    return (
      <LoadError
        className="mt-6"
        title="Posts didn’t load"
        text="Check your connection and try again. Nothing was pulled or changed."
        onRetry={() => void latestPosts.refetch()}
      />
    );
  }
  if (!latestPosts.data) return <SocialSkeleton />;

  const allBrandPosts = filterPosts(
    latestPosts.data,
    { platform, days, brandIds: [] },
    latest.started_at,
    latest.carried,
  );
  const posts = selected.length
    ? allBrandPosts.filter((p) => selected.includes(p.competitor_id))
    : allBrandPosts;

  const hasHandle = (c: Competitor) => !!c[TARGET_KEY[platform]];
  // Polish #17: the picked brands with no account here (any number of them, not only one).
  const noAccount = chosen.filter((b) => competitors.some((c) => c.id === b.id && !hasHandle(c)));
  // Self-audit: your own accounts are added in Client settings, not on Competitors.
  const addWhere = (bs: BrandRef[]) =>
    bs.every((b) => b.isSelf)
      ? "Add yours in Client settings."
      : bs.some((b) => b.isSelf)
        ? "Add them on Competitors and in Client settings."
        : "Add one on Competitors.";
  const listNames = (bs: BrandRef[]) =>
    bs.length === 1
      ? bs[0].name
      : `${bs
          .slice(0, -1)
          .map((b) => b.name)
          .join(", ")} and ${bs.at(-1)!.name}`;
  const missingHandle = chosen.length > 0 && noAccount.length === chosen.length;
  // Opened by link while no competitor has an account here (the switch hides it then, Slice 16b).
  const nobody = !competitors.some((c) => !c.is_self && hasHandle(c));

  if (posts.length === 0) {
    return (
      <Card className="mt-6">
        <EmptyState
          label="Nothing here"
          title={
            nobody
              ? `No competitor has a ${NAME[platform]} ${targetNoun(platform)} yet`
              : missingHandle
                ? `${listNames(chosen)} ${chosen.length === 1 ? "has" : "have"} no ${NAME[platform]} ${targetNoun(platform)}`
                : `No ${NAME[platform]} posts in the last ${days} days`
          }
          text={
            nobody
              ? "Add one on Competitors; it’s pulled on the next Refresh."
              : missingHandle
                ? `${addWhere(chosen)} It’s pulled on the next Refresh.`
                : days === 7
                  ? "Try 30 days, another platform, or All brands."
                  : "Try another platform or All brands."
          }
        />
      </Card>
    );
  }

  // Facebook stops at 12 posts per brand (16b); X at ~60 posts across brands (17g): say so when that
  // cut the range.
  const capNote =
    platform === "facebook"
      ? facebookCapNote(facebookCappedBrands(latestPosts.data, chosen.length ? chosen : brands))
      : platform === "x" && xCapped
        ? X_CAP_NOTE
        : null;
  const cap = capNote && (
    <p className="mt-3 flex items-start gap-2 text-small text-muted">
      <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
      {capNote}
    </p>
  );

  // Polish #17: in compare mode, a picked brand with no account here is said, not an empty column.
  const noAccountNote = noAccount.length > 0 && (
    <p className="mt-3 flex items-start gap-2 text-small text-muted">
      <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
      {`${listNames(noAccount)} ${noAccount.length === 1 ? "has" : "have"} no ${NAME[platform]} ${targetNoun(platform)}, so ${noAccount.length === 1 ? "its" : "their"} column is empty. ${addWhere(noAccount)}`}
    </p>
  );
  if (chosen.length >= 2) {
    return (
      <div className="mt-6 flex flex-col gap-6">
        <div>
          <HeadToHeadCard cols={headToHead(posts, chosen, followers.data, platform)} days={days} />
          {cap}
          {noAccountNote}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
          <FormatsSideBySideCard rows={formatsByBrand(posts, chosen)} brands={chosen} />
          <HashtagOverlapCard columns={hashtagOverlap(posts, chosen)} brands={chosen} />
        </div>
      </div>
    );
  }

  // "N brands" and "#2 of N" count brands with an account on this platform, not every competitor.
  const onPlatform = brands.filter((b) => competitors.some((c) => c.id === b.id && hasHandle(c)));
  // Self-audit: what's working for competitors (KPIs, formats, hashtags, best times) leaves your own
  // posts out unless you're picked; the leaderboard and top posts show you as "You".
  const working = rivalPosts(posts, brands, selected);
  const kpis = socialKpis({
    posts: working,
    allBrandPosts: selected.length ? allBrandPosts : rivalPosts(allBrandPosts, brands),
    brands: selected.length ? onPlatform : onPlatform.filter((b) => !b.isSelf),
    selected,
    platform,
    days,
  });
  return (
    <>
      <div className="mt-6 grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        {kpis.map((k) => (
          <KpiTile key={k.label} label={k.label} value={k.value} caption={k.caption} />
        ))}
      </div>
      {cap}
      {/* 26 Nov: followers, growth and engagement rate per brand on this platform. Like Overview, it
          follows the brand pills (audit 1 Dec: it used to list every brand with Oatside picked). */}
      <div className="mt-6">
        <LeaderboardCard
          rowsFor={(sortBy) =>
            leaderboard(posts, selected.length ? chosen : onPlatform, {
              followers: followers.data,
              platform,
              sortBy,
            })
          }
        />
      </div>
      <div className="mt-6">
        <SocialTopPosts posts={posts} brands={brands} platform={platform} />
      </div>
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <FormatsCard stats={formatStats(working)} platform={platform} />
          <HashtagsCard tags={topHashtags(working)} />
        </div>
        <BestTimesCard
          map={heatmap(working)}
          scope={chosen.length === 1 ? `for ${chosen[0].name}` : "across all brands"}
        />
      </div>
    </>
  );
}

/** 06a in its real shape: KPI tiles, the top posts strip, then formats + hashtags and best times. */
function SocialSkeleton() {
  return (
    <Skeleton label="Loading the saved pull" className="mt-6">
      <SkeletonKpis />
      <SkeletonCard className="mt-6">
        <div className="-mx-4 flex gap-3 overflow-hidden px-4 md:mx-0 md:grid md:grid-cols-3 md:gap-4 md:px-0 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex w-55 shrink-0 flex-col gap-2 md:w-auto">
              <Bone className="h-23" />
              <Bone className="h-3 w-1/3" />
              <Bone className="h-3.5 w-5/6" />
              <Bone className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      </SkeletonCard>
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <SkeletonCard>
            <div className="flex flex-col gap-4">
              {["w-11/12", "w-2/3", "w-2/5"].map((w) => (
                <div key={w} className="flex items-center gap-3">
                  <Bone className="h-3.5 w-20 shrink-0" />
                  <Bone className={`h-2.5 ${w}`} />
                </div>
              ))}
            </div>
          </SkeletonCard>
          <SkeletonCard>
            <div className="flex flex-wrap gap-2">
              {["w-28", "w-16", "w-24", "w-32", "w-20", "w-24"].map((w, i) => (
                <Bone key={i} className={`h-6 rounded-full ${w}`} />
              ))}
            </div>
          </SkeletonCard>
        </div>
        <SkeletonCard>
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: 35 }, (_, i) => (
              <Bone key={i} className="h-5 rounded-sm" />
            ))}
          </div>
        </SkeletonCard>
      </div>
    </Skeleton>
  );
}

/**
 * YouTube (Slice 18): the YouTube API Services rules ask apps to show YouTube as the source and link to
 * YouTube's Terms of Service.
 */
function YouTubeSource() {
  return (
    <p className="mt-6 font-mono text-label text-muted">
      Data from YouTube ·{" "}
      <a
        href="https://www.youtube.com/t/terms"
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-11 items-center underline hover:text-ink md:min-h-0"
      >
        YouTube Terms of Service
      </a>
    </p>
  );
}
