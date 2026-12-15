// The client's review link, /r/{token}. No login: the token in the address is the key, checked by the review-public
// Edge Function on every call.
// Review v2, Round E (15 Dec 2026, Figma 23c–23k), the client page redesign:
//   Top bar   "breakthirty × obu.health", "Week 4 · 28 Dec to 3 Jan" / "Post 1 of 4" with prev / next and a segment
//             per post, "Private link · until 8 Jan" and the reviewer (TopBar.tsx).
//   Intro     23g, once per link on this device (Screens.tsx).
//   Computer  (≥ 1200 px, 23c / 23d) the posts as a thumbnail rail, the post with its phones side by side and the
//             decision beside its title, the notes on the right; any phone opens big (23f, PhoneGallery.tsx).
//   Phone and tablet (23j / 23k) one post at a time, Approve pinned at the bottom, a tap opens a note sheet
//             (MobileReview.tsx). Tablets get the same layout, centred.
//   All done  23h after the last decision (and when the client comes back to a link they've finished).
//   Ended     23i: both logos, Blip, and one email to ask for a new link.
// After a decision the page goes to the post's next platform still to review, else the next post still to review,
// else All done. The client's name is asked once (their first note or decision) and kept in this browser; the
// reviewer's name the team set fills it in. Media are signed URLs that last an hour: the page loads again every 50
// minutes, and at once when a file fails to load.
import { Eye } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Card } from "../../../components/Card";
import { EmptyState } from "../../../components/EmptyState";
import { LoadError } from "../../../components/LoadError";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { SkeletonCard } from "../../../components/Skeleton";
import { TextField } from "../../../components/TextField";
import { ToastProvider } from "../../../components/ToastProvider";
import { useToast } from "../../../components/toast-context";
import { MQ_DESKTOP_UP, useMediaQuery } from "../../../lib/useMediaQuery";
import { type IdentityFor, IdentityContext, identityFrom } from "../identity";
import type { PreviewView } from "../review-formats";
import type { ReviewPlatform } from "../review-rules";
import { cleanName, NAME_KEY } from "../review-share";
import { decidedToast, type NextStep, nextStep, withDecision } from "./decide-rules";
import { MobileReview } from "./MobileReview";
import {
  allReviewed,
  introSeen,
  markIntroSeen,
  markTourSeen,
  tourSeen,
  nextToReview,
  startPost,
  toneOf,
  weekLine,
} from "./page-rules";
import { NotesPanel } from "./parts";
import { PhoneGallery } from "./PhoneGallery";
import { PostRail, PostStage } from "./PostStage";
import {
  LinkEnded,
  type PublicPost,
  type PublicReview,
  usePublicGrid,
  usePublicReview,
} from "./public-api";
import { AllDone, EndedPage, IntroDialog } from "./Screens";
import { ClientTopBar } from "./TopBar";
import { GuidedTour } from "./GuidedTour";
import { usePostReview } from "./use-post-review";
import { captionFor, previewViews } from "../review-formats";
import { type GridLinkPost, ProfileGridContext, useGridState } from "../grid-context";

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
  const wide = useMediaQuery(MQ_DESKTOP_UP);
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

  if (review.error instanceof LinkEnded)
    return <EndedPage link={review.error.link} phone={!wide} />;
  if (review.isError && !review.data)
    return (
      <div className="min-h-dvh bg-bg text-ink">
        <ClientTopBar client={null} progress={null} expiresAt={null} you={null} phone={!wide} />
        <div className="mx-auto max-w-140 px-4 py-16">
          <LoadError title="Couldn’t load the posts" onRetry={() => void review.refetch()} />
        </div>
      </div>
    );
  if (!review.data)
    return (
      <div className="min-h-dvh bg-bg text-ink">
        <ClientTopBar client={null} progress={null} expiresAt={null} you={null} phone={!wide} />
        <div
          aria-busy="true"
          aria-label="Loading the posts"
          className="mx-auto grid max-w-360 gap-6 px-4 py-6 xl:grid-cols-[5.25rem_1fr_21.25rem] xl:px-6"
        >
          <SkeletonCard className="hidden h-80 xl:block" />
          <SkeletonCard className="h-160" />
          <SkeletonCard className="hidden h-120 xl:block" />
        </div>
      </div>
    );
  return (
    <div onErrorCapture={onMediaError}>
      <Loaded token={token} data={review.data} wide={wide} />
    </div>
  );
}

function Loaded({ token, data, wide }: { token: string; data: PublicReview; wide: boolean }) {
  const toast = useToast();
  const identity: IdentityFor = useMemo(() => identityFrom(data.client), [data.client]);
  const posts = data.posts;
  const reviewer = data.link.reviewer_name?.trim() || null;
  const [name, setName] = useState(readName);
  const [asking, setAsking] = useState<((name: string) => void) | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(() => startPost(posts));
  const current = posts.find((p) => p.id === currentId) ?? posts[0] ?? null;
  const at = current ? posts.indexOf(current) : -1;
  // A client coming back to a link they've finished sees the thank-you first.
  const [done, setDone] = useState(() => allReviewed(posts));
  const [intro, setIntro] = useState(() => posts.length > 0 && !done && !introSeen(token));
  // Polish round (16 Dec 2026): the guided tour, after the intro, once per link on this device ("?" replays it).
  const [tour, setTour] = useState(
    () => posts.length > 0 && !done && introSeen(token) && !tourSeen(token),
  );
  const endTour = useCallback(() => {
    markTourSeen(token);
    setTour(false);
  }, [token]);

  const requireName = useCallback(
    (then: (name: string) => void) => {
      if (name) then(name);
      else setAsking(() => then);
    },
    [name],
  );

  const goTo = (id: string) => {
    setCurrentId(id);
    setDone(false);
    window.scrollTo({ top: 0 });
  };

  const onDecided = (
    post: PublicPost,
    decided: ReviewPlatform | "all",
    decision: "approved" | "changes",
  ): ReviewPlatform | null => {
    const fresh = posts.map((p) => (p.id === post.id ? withDecision(p, decided, decision) : p));
    const inPost = nextStep(fresh, post.id, decided);
    const nextId = inPost?.to === "platform" ? null : nextToReview(fresh, post.id);
    const next: NextStep =
      inPost?.to === "platform" ? inPost : nextId ? { to: "post", id: nextId } : null;
    toast.show({
      title: decidedToast(
        decision,
        decided,
        next,
        post.platforms.length === 1 || post.kind === "profile",
      ),
      pose: "success",
    });
    if (next?.to === "platform") return next.platform;
    if (next?.to === "post") goTo(next.id);
    else if (allReviewed(fresh)) {
      setDone(true);
      window.scrollTo({ top: 0 });
    }
    return null;
  };

  const progress = current
    ? {
        week: weekLine(data.link.name, posts),
        label: done
          ? `All ${posts.length} reviewed`
          : wide
            ? `Post ${at + 1} of ${posts.length}`
            : `Post ${at + 1} of ${posts.length} · ${posts.filter((p) => p.client_status === "approved").length} approved`,
        tones: posts.map((p) => toneOf(p, !done && p.id === current.id)),
        onPrev: at > 0 ? () => goTo(posts[at - 1].id) : undefined,
        onNext: at < posts.length - 1 ? () => goTo(posts[at + 1].id) : undefined,
      }
    : null;

  const you = name || reviewer;

  return (
    <IdentityContext.Provider value={identity}>
      <div
        className={
          wide && current && !done
            ? "flex h-dvh flex-col overflow-hidden bg-bg text-ink"
            : "flex min-h-dvh flex-col bg-bg text-ink"
        }
      >
        <ClientTopBar
          client={data.client}
          progress={progress}
          expiresAt={data.link.expires_at}
          you={you}
          phone={!wide}
          onHelp={current && !done ? () => setTour(true) : undefined}
        />
        {data.preview === "draft" && (
          <p
            role="status"
            data-testid="draft-preview"
            className="flex items-center justify-center gap-2 border-b border-line bg-soft px-4 py-2 text-center text-body-sm"
          >
            <Eye size={16} aria-hidden="true" className="shrink-0 text-muted" />
            Preview: not sent to {reviewer ?? "the client"} yet. Notes and decisions here aren’t
            saved.
          </p>
        )}
        {!current ? (
          // The link works, there's just nothing in review on it yet.
          <main className="mx-auto w-full max-w-140 px-4 py-10 md:py-16">
            <h1 className="sr-only">{data.link.name}</h1>
            <Card>
              <EmptyState
                label={data.link.name}
                title="Nothing to review yet"
                text="We’ll add posts here soon."
              />
            </Card>
          </main>
        ) : done ? (
          <AllDone
            posts={posts}
            expiresAt={data.link.expires_at}
            onAgain={() => goTo(posts[0].id)}
          />
        ) : (
          <PostView
            key={current.id}
            post={current}
            posts={posts}
            token={token}
            preview={data.preview === "draft"}
            wide={wide}
            requireName={requireName}
            onDecided={onDecided}
            onPick={goTo}
          />
        )}
      </div>

      <IntroDialog
        open={intro}
        onStart={() => {
          markIntroSeen(token);
          setIntro(false);
          if (!tourSeen(token)) setTour(true);
        }}
        client={data.client}
        linkName={data.link.name}
        reviewer={reviewer}
        posts={posts}
      />

      <GuidedTour open={tour && !intro && !!current && !done} phone={!wide} onClose={endTour} />

      <NameDialog
        open={!!asking}
        initial={reviewer ?? ""}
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

/** One post: the computer layout (rail, the post, notes, the big phone) or the phone / tablet one. */
function PostView({
  post,
  posts,
  token,
  preview,
  wide,
  requireName,
  onDecided,
  onPick,
}: {
  post: PublicPost;
  posts: PublicPost[];
  token: string;
  /** "Preview as client" (the team): the grid of a link not sent yet. */
  preview: boolean;
  wide: boolean;
  requireName: (then: (name: string) => void) => void;
  onDecided: (
    post: PublicPost,
    decided: ReviewPlatform | "all",
    decision: "approved" | "changes",
  ) => ReviewPlatform | null;
  onPick: (id: string) => void;
}) {
  const s = usePostReview({ post, token, requireName, onDecided });
  const [asking, setAsking] = useState(false);
  const [big, setBig] = useState<PreviewView | null>(null);
  const format = s.shown.formats[s.platform] ?? null;
  const views = previewViews(s.platform, format).map((v) => v.view);

  // Round F: the real profile grid for this post and platform (only where there is a profile screen).
  const gridData = usePublicGrid(token, s.platform, {
    preview,
    enabled: post.kind !== "profile" && views.includes("profile"),
  });
  const grid = useGridState({
    current: {
      key: post.id,
      date: post.goes_live_at,
      caption: captionFor(s.platform, s.shown.caption, s.shown.captions),
    },
    link: linkPostsFor(posts, post.id, s.platform),
    data: gridData.data,
    who: "your",
  });

  if (!wide)
    return (
      <ProfileGridContext.Provider value={grid}>
        <main className="mx-auto w-full max-w-140 px-4 pt-4">
          <MobileReview s={s} post={post} />
        </main>
      </ProfileGridContext.Provider>
    );

  const nextId = nextToReview(posts, post.id);
  return (
    <ProfileGridContext.Provider value={grid}>
      <main className="mx-auto grid min-h-0 w-full max-w-400 flex-1 grid-cols-[5.25rem_minmax(0,1fr)_21.25rem] gap-6 px-6 py-6">
        <PostRail posts={posts} currentId={post.id} onPick={onPick} />
        <PostStage s={s} post={post} onAsk={() => setAsking(true)} onOpen={setBig} />
        <NotesPanel
          s={s}
          post={post}
          asking={asking}
          onAsked={() => setAsking(false)}
          page={post.kind === "profile" ? "desktop" : "phone"}
        />
        {post.kind !== "profile" && (
          <PhoneGallery
            s={s}
            post={post}
            views={views}
            view={big}
            onView={setBig}
            onClose={() => {
              s.cancelDraft();
              setBig(null);
            }}
            onNextPost={nextId ? () => onPick(nextId) : null}
          />
        )}
      </main>
    </ProfileGridContext.Provider>
  );
}

/** The link's other posts on this platform, for the grid: their cover there and whether it's approved. */
function linkPostsFor(
  posts: readonly PublicPost[],
  currentId: string,
  platform: ReviewPlatform,
): GridLinkPost[] {
  return posts
    .filter((p) => p.id !== currentId && p.kind !== "profile" && p.platforms.includes(platform))
    .map((p) => ({
      key: p.id,
      date: p.goes_live_at,
      caption: captionFor(platform, p.caption, p.captions),
      media: p.own_media?.[platform]?.[0] ?? p.media[0] ?? null,
      approved: p.versions.some((v) => v.platform === platform && v.status === "approved"),
    }));
}

function NameDialog({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [value, setValue] = useState(initial);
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
