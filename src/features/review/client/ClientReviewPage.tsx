// The client's review link, /r/{token} (Review Part 2, Figma 22a / 22b / 22c, 11 Dec 2026). No login: the token
// in the address is the key, checked by the review-public Edge Function on every call.
//   Desktop (≥ 1200 px, 22a / 22c): the link's posts on the left ("3 of 12 approved"), the post in the middle
//   (platform tabs, Post / On a phone / Profile grid), Feedback on the right.
//   Phone and tablet (22b): one post after another, each with its comments and Approve / Ask for changes,
//   centred at ~560 px on a tablet.
// The client's name is asked once (the first comment or decision) and kept in this browser. Media are signed
// URLs that last an hour: the page loads again every 50 minutes, and at once when a file fails to load.
// Round B2 (14 Dec 2026): decisions are per platform; after one, the page goes to the post's next platform still to
// review, else the next post. Profile setup items ("Profile setup · LinkedIn") sit in the list with the posts.
import { Lock } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Avatar } from "../../../components/Avatar";
import { Card } from "../../../components/Card";
import { EmptyState } from "../../../components/EmptyState";
import { LoadError } from "../../../components/LoadError";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { SkeletonCard } from "../../../components/Skeleton";
import { TextField } from "../../../components/TextField";
import { ToastProvider } from "../../../components/ToastProvider";
import { useToast } from "../../../components/toast-context";
import { initialsFor } from "../../../lib/auth/domain";
import { MQ_DESKTOP_UP, useMediaQuery } from "../../../lib/useMediaQuery";
import { type IdentityFor, IdentityContext, identityFrom, type PreviewMedia } from "../identity";
import { PLATFORM_LOGO } from "../PlatformChips";
import { profileLine } from "../profile-rules";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "../review-rules";
import {
  approvedProgress,
  cleanName,
  NAME_KEY,
  postsLine,
  postTitle,
  validUntil,
  weekdayDay,
} from "../review-share";
import { decidedToast, type NextStep, nextStep, withDecision } from "./decide-rules";
import { MediaView } from "../PhoneFrame";
import { PostReview, StatusPill } from "./PostReview";
import { LinkEnded, type PublicPost, type PublicReview, usePublicReview } from "./public-api";

export function ClientReviewPage() {
  return (
    <ToastProvider>
      <ClientReview />
    </ToastProvider>
  );
}

const readName = () => {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
};

function ClientReview() {
  const { token = "" } = useParams();
  const [search] = useSearchParams();
  // Read once: the name the client gave on this device; "?preview=1" from the team's Preview as client.
  const [opening] = useState(() => ({ name: readName(), preview: search.get("preview") === "1" }));
  const review = usePublicReview(token, opening);
  const lastLoad = useRef(0);
  useEffect(() => {
    if (review.dataUpdatedAt) lastLoad.current = review.dataUpdatedAt;
  }, [review.dataUpdatedAt]);

  useEffect(() => {
    const name = review.data?.client.name;
    document.title = name ? `Posts for ${name} · Breakthirty` : "Review · Breakthirty";
  }, [review.data?.client.name]);

  // A file that fails to load usually means its signed URL ran out: load again (at most once a minute).
  const onMediaError = () => {
    if (Date.now() - lastLoad.current > 60_000 && !review.isFetching) {
      lastLoad.current = Date.now();
      void review.refetch();
    }
  };

  if (review.error instanceof LinkEnded) return <Ended />;
  if (review.isError && !review.data)
    return (
      <Shell>
        <div className="mx-auto max-w-140 px-4 py-16">
          <LoadError title="Couldn’t load the posts" onRetry={() => void review.refetch()} />
        </div>
      </Shell>
    );
  if (!review.data)
    return (
      <Shell>
        <div
          aria-busy="true"
          aria-label="Loading the posts"
          className="mx-auto grid max-w-360 gap-6 px-4 py-8 xl:grid-cols-[22.5rem_1fr_21.25rem] xl:px-8"
        >
          <SkeletonCard className="h-120" />
          <SkeletonCard className="h-160" />
          <SkeletonCard className="hidden h-80 xl:block" />
        </div>
      </Shell>
    );
  return (
    <div onErrorCapture={onMediaError}>
      <Loaded token={token} data={review.data} />
    </div>
  );
}

function Loaded({ token, data }: { token: string; data: PublicReview }) {
  const wide = useMediaQuery(MQ_DESKTOP_UP);
  const toast = useToast();
  const identity: IdentityFor = useMemo(() => identityFrom(data.client), [data.client]);
  const [name, setName] = useState(readName);
  const [asking, setAsking] = useState<((name: string) => void) | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const posts = data.posts;
  const current = posts.find((p) => p.id === selected) ?? posts[0] ?? null;
  const progress = approvedProgress(posts);

  const requireName = useCallback(
    (then: (name: string) => void) => {
      if (name) then(name);
      else setAsking(() => then);
    },
    [name],
  );

  // The profile grid shows the link's other posts (not its profile setup items).
  const others = (post: PublicPost): PreviewMedia[] =>
    posts
      .filter((p) => p.id !== post.id && p.kind !== "profile" && p.media[0])
      .map((p) => ({ ...p.media[0], key: p.id }));

  const onDecided = (
    post: PublicPost,
    decided: ReviewPlatform | "all",
    decision: "approved" | "changes",
  ): NextStep => {
    const fresh = posts.map((p) => (p.id === post.id ? withDecision(p, decided, decision) : p));
    const next = nextStep(fresh, post.id, decided);
    toast.show({
      title: decidedToast(
        decision,
        decided,
        next,
        post.platforms.length === 1 || post.kind === "profile",
      ),
      pose: "success",
    });
    if (next?.to !== "post") return next;
    if (wide) setSelected(next.id);
    else
      requestAnimationFrame(() =>
        document.getElementById(`post-${next.id}`)?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
          block: "start",
        }),
      );
    return next;
  };

  const header = (
    <TopBar
      clientName={data.client.name}
      linkName={data.link.name}
      expiresAt={data.link.expires_at}
      name={name}
      // No posts, no "0 of 0 approved".
      progress={posts.length ? progress.label : ""}
      wide={wide}
    />
  );

  return (
    <IdentityContext.Provider value={identity}>
      {/* Desktop: one screen, no page scroll (the post list and Feedback scroll inside themselves). */}
      <div
        className={
          wide && posts.length
            ? "flex h-dvh flex-col overflow-hidden bg-bg text-ink"
            : "min-h-dvh bg-bg text-ink"
        }
      >
        {header}
        {posts.length === 0 ? (
          // The link works, there's just nothing in review on it yet.
          <main className="mx-auto max-w-140 px-4 py-10 md:py-16">
            {wide && <h1 className="sr-only">{data.link.name}</h1>}
            <Card>
              <EmptyState
                label={data.link.name}
                title="Nothing to review yet"
                text="We’ll add posts here soon."
              />
            </Card>
          </main>
        ) : wide ? (
          <main className="mx-auto grid min-h-0 w-full max-w-360 flex-1 grid-cols-[22.5rem_minmax(0,1fr)] gap-7 px-8 py-7">
            <PostList
              title={data.link.name}
              posts={posts}
              currentId={current!.id}
              onPick={setSelected}
            />
            <PostReview
              key={current!.id}
              post={current!}
              others={others(current!)}
              token={token}
              layout="wide"
              requireName={requireName}
              onDecided={onDecided}
            />
          </main>
        ) : (
          <main className="mx-auto flex max-w-140 flex-col gap-10 px-4 pt-5 pb-12">
            {posts.map((post) => (
              <PostReview
                key={post.id}
                post={post}
                others={others(post)}
                token={token}
                layout="narrow"
                requireName={requireName}
                onDecided={onDecided}
              />
            ))}
          </main>
        )}
      </div>

      <NameDialog
        open={!!asking}
        onClose={() => setAsking(null)}
        onSave={(typed) => {
          try {
            window.localStorage.setItem(NAME_KEY, typed);
          } catch {
            // Private browsing: we ask again next time.
          }
          setName(typed);
          const then = asking;
          setAsking(null);
          then?.(typed);
        }}
      />
    </IdentityContext.Provider>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <header className="border-b border-line bg-surface px-4 py-4 xl:px-8">
        <span className="text-card font-semibold">Breakthirty</span>
      </header>
      {children}
    </div>
  );
}

/** Revoked, expired or never a link: the same page for all three. */
function Ended() {
  useEffect(() => {
    document.title = "Link ended · Breakthirty";
  }, []);
  return (
    <Shell>
      <main className="mx-auto max-w-140 px-4 py-20 text-center">
        <Lock size={28} aria-hidden="true" className="mx-auto text-muted" />
        <h1 className="mt-4 text-heading">This link has ended</h1>
        <p className="mt-3 text-body-sm text-muted">
          Ask Breakthirty for a new one. Your earlier comments and approvals are kept.
        </p>
      </main>
    </Shell>
  );
}

function TopBar({
  clientName,
  linkName,
  expiresAt,
  name,
  progress,
  wide,
}: {
  clientName: string;
  linkName: string;
  expiresAt: string;
  name: string;
  progress: string;
  wide: boolean;
}) {
  if (!wide)
    return (
      <header className="border-b border-line bg-surface px-4 py-4">
        <div className="mx-auto flex max-w-140 items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-card font-semibold">Breakthirty</p>
            <h1 className="mt-1 text-body-sm text-muted">
              {linkName} for {clientName}
            </h1>
          </div>
          {progress && (
            <p className="shrink-0 pt-0.5 text-small font-medium text-fresh">{progress}</p>
          )}
        </div>
        <p className="mx-auto mt-2 flex max-w-140 items-center gap-1.5 text-small text-muted">
          <Lock size={12} aria-hidden="true" />
          Private link · valid until {validUntil(expiresAt)}
        </p>
      </header>
    );
  return (
    <header className="flex h-16 shrink-0 items-center gap-4 border-b border-line bg-surface px-8">
      <span className="text-card font-semibold">Breakthirty</span>
      <span aria-hidden="true" className="h-5.5 w-px bg-line" />
      <span className="text-body-sm text-muted-strong">Posts for {clientName}</span>
      <span className="ml-auto flex items-center gap-1.5 text-small text-muted">
        <Lock size={14} aria-hidden="true" />
        Private link · valid until {validUntil(expiresAt)}
      </span>
      {name && (
        <span className="flex items-center gap-2 text-body-sm font-medium">
          <Avatar initials={initialsFor(name, "")} tone="brand" size="md" />
          {name}
        </span>
      )}
    </header>
  );
}

/** 22a's left column: the link's posts, "3 of 12 approved", the first five and "+ N more". */
function PostList({
  title,
  posts,
  currentId,
  onPick,
}: {
  title: string;
  posts: PublicPost[];
  currentId: string;
  onPick: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const progress = approvedProgress(posts);
  const at = posts.findIndex((p) => p.id === currentId);
  const cap = Math.max(5, at + 1);
  const shown = all ? posts : posts.slice(0, cap);
  return (
    <nav aria-label="Posts" className="flex min-h-0 flex-col overflow-y-auto">
      <h1 className="text-heading-md">{title}</h1>
      <p className="mt-3 text-body-sm text-muted">{postsLine(posts)}</p>
      <div className="mt-4">
        <p className="text-small font-medium">{progress.label}</p>
        <div
          role="progressbar"
          aria-label="Approved"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-soft"
        >
          <div
            className="h-full rounded-full bg-fresh"
            style={{ width: `${progress.share * 100}%` }}
          />
        </div>
      </div>
      <ul className="mt-4 flex flex-col gap-3.5">
        {shown.map((post) => (
          <li key={post.id}>
            <PostRow post={post} current={post.id === currentId} onPick={() => onPick(post.id)} />
          </li>
        ))}
      </ul>
      {!all && posts.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-3 inline-flex min-h-10 items-center self-start text-small text-muted hover:text-ink"
        >
          + {posts.length - shown.length} more
        </button>
      )}
    </nav>
  );
}

function PostRow({
  post,
  current,
  onPick,
}: {
  post: PublicPost;
  current: boolean;
  onPick: () => void;
}) {
  const cover = post.media[0];
  return (
    <button
      type="button"
      onClick={onPick}
      aria-current={current || undefined}
      className={`flex w-full items-center gap-3 rounded-card bg-surface p-3 text-left ${
        current ? "border-2 border-ink" : "border border-line hover:border-line-strong"
      }`}
    >
      <span className="h-17 w-14 shrink-0 overflow-hidden rounded-control bg-soft">
        {cover && cover.type !== "pdf" && <MediaView media={cover} className="size-full" />}
      </span>
      <span className="min-w-0 flex-1">
        {post.kind === "profile" ? (
          <span className="block text-small text-muted">{profileLine(post.platforms[0])}</span>
        ) : (
          post.goes_live_at && (
            <span className="block text-small text-muted">{weekdayDay(post.goes_live_at)}</span>
          )
        )}
        <span className="mt-0.5 line-clamp-2 block text-body-sm font-medium">
          {postTitle(post)}
        </span>
        <span
          className="mt-1.5 flex items-center gap-1.5 text-muted"
          aria-label={post.platforms.map((p) => REVIEW_PLATFORM_NAME[p]).join(", ")}
        >
          {post.platforms.map((p) => {
            const Logo = PLATFORM_LOGO[p];
            return <Logo key={p} size={14} />;
          })}
        </span>
      </span>
      <StatusPill status={post.client_status} />
    </button>
  );
}

function NameDialog({
  open,
  onClose,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [value, setValue] = useState("");
  const typed = cleanName(value);
  const save = () => {
    if (typed) onSave(typed);
  };
  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title="What’s your name?"
      description="So the team knows who said what. We keep it in this browser, so we only ask once."
      primary={{ label: "Continue", onClick: save, disabled: !typed }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <TextField
          label="Your name"
          value={value}
          autoFocus
          maxLength={60}
          autoComplete="name"
          onChange={(e) => setValue(e.target.value)}
        />
      </form>
    </ResponsiveDialog>
  );
}
