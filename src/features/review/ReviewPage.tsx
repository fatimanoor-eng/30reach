// Review, Part 1 (10 Dec 2026, Figma 22d "Review · add a post", 22e "Review · three preview views"): upload a
// post, see it the way people will on each platform, and add it to a review link. Desktop: composer left, preview
// right. Below 1200 px the preview goes under the composer.
// Part 2 (11 Dec): the open post's Feedback under the preview (the client's pins, resolve, reply), client status and
// unread counts in All posts.
// Review v2, Round A (14 Dec): the editor lives inside a link: /review/:linkId/:postId ("new" = a new post in that
// link) and /review/drafts/:postId for posts in no link. "‹ Week 4" goes back to the link. Files dropped or pasted on
// the link's page arrive in the navigation state; ⌘V here adds pasted images to the media (decision 9). The link's
// Copy link and settings moved to the link's page.
// Round B1 (14 Dec, 24c): a version per platform. The preview's tab is the version being edited, with the client's
// status; pasted images go to that version's media. Saving says which versions go back to the client as "To review",
// and asks first when one of them was approved.
// Round B2 (14 Dec): "new?kind=profile" starts a profile setup item: its own editor (ProfileComposer) and the page
// preview (ProfilePreview). Feedback shows the pins and decisions of the platform the preview shows.
// Round D (15 Dec 2026): the pins and boxes are on the phone. The notes' state (useTeamNotes) is here, shared by the
// phone (ReviewPreview) and the Notes rail (TeamFeedback).
// Overnight 1.2 (15 Dec): leaving with unsaved changes, by any way out (Back, another post, the sidebar), asks Save /
// Discard / Keep editing (LeaveDialog, with React Router's blocker). The header's ⋯ menu deletes the post.
// 17 Dec 2026 (real use): the notes moved into a drawer (NotesDrawer), closed by default and remembered for the
// session. The header's "Notes" button shows the open notes and a red dot for new client notes; a pin or box picked
// on the phone opens it at that note. Without the rail, the editor and the phone get the whole width. New client
// notes count as seen once the drawer is open (not just because the post is).
import { MessageSquare } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { BackLink } from "../../components/BackLink";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { LoadError } from "../../components/LoadError";
import { MoreMenu } from "../../components/MoreMenu";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { useClient, useClientPath } from "../../lib/useClient";
import { AllPostsDrawer } from "./AllPostsDrawer";
import { Composer } from "./Composer";
import type { SaveBlockers } from "./save-blockers";
import { deleteLabel } from "./delete-rules";
import { DeletePostDialog } from "./DeletePostDialog";
import { LeaveDialog } from "./LeaveDialog";
import { dropFiles, peekFiles, usePasteFiles } from "./home/paste";
import type { PreviewMedia } from "./identity";
import { IdentityContext, useTeamIdentity } from "./identity";
import {
  type ReviewComment,
  type ReviewPost,
  useMarkRead,
  useMediaUrls,
  useTeamGrid,
  useReviewComments,
  useReviewLinks,
  useReviewPosts,
  useReviewReads,
  useReviewRounds,
} from "./review-api";
import { RoundPill } from "./RoundPill";
import { currentRound } from "./round-rules";
import { seenStamp, unreadCount } from "./review-share";
import { NotesDrawer } from "./NotesDrawer";
import { useNotesDrawer } from "./use-notes-drawer";
import { NewNote, TeamFeedback } from "./TeamFeedback";
import { useTeamNotes } from "./use-team-notes";
import { domainOf, normalizeUrl } from "./review-formats";
import { etToIso } from "./review-rules";
import { captionFor } from "./review-formats";
import { ProfileGridContext, useGridState } from "./grid-context";
import { ProfileComposer } from "./ProfileComposer";
import { hasBanner, partImage } from "./profile-rules";
import { ProfilePreview } from "./ProfilePreview";
import { ReviewPreview } from "./ReviewPreview";
import { type ComposerItem, useComposer } from "./use-composer";
import { approvedConfirm, pendingResets, resetLine } from "./version-rules";

/** Where a post lives: /review/{link}/{post}, or /review/drafts/{post}. */
const postPath = (linkId: string | null, postId: string) =>
  `/review/${linkId ?? "drafts"}/${postId}`;

const DESCRIPTION = "Upload a post, see it the way people will, then send it to the client.";

export function ReviewPage({ drafts = false }: { drafts?: boolean }) {
  const client = useClient();
  const clientId = client.data?.id;
  const links = useReviewLinks(clientId);
  const posts = useReviewPosts(clientId);
  const comments = useReviewComments(clientId);
  const reads = useReviewReads(!!clientId);
  const rounds = useReviewRounds(clientId);
  const markRead = useMarkRead();
  const identity = useTeamIdentity();
  const composer = useComposer(clientId);
  const toast = useToast();
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const path = useClientPath();
  /** The link in the address (none for drafts) and the post ("new" = start one). */
  const routeLink = drafts ? null : (params.linkId ?? null);
  const wanted = params.postId ?? "new";
  const isNewRoute = wanted === "new";
  const [search] = useSearchParams();
  const newKind = search.get("kind") === "profile" ? "profile" : "post";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notesOpen, setNotesOpenState] = useNotesDrawer();
  /** Opened with the Notes button (focus moves in), not by a pin on the phone. */
  const [notesFocus, setNotesFocus] = useState(false);
  const notesButton = useRef<HTMLButtonElement>(null);
  const setNotesOpen = useCallback(
    (open: boolean, focus = false) => {
      setNotesFocus(focus);
      setNotesOpenState(open);
    },
    [setNotesOpenState],
  );
  const closeNotes = useCallback(() => setNotesOpen(false), [setNotesOpen]);
  /** Leaving a post with unsaved changes: what to do once they choose (Save or Discard). */
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [leaving, setLeaving] = useState<"saving" | "discarding" | null>(null);
  const [blockers, setBlockers] = useState<SaveBlockers>({ add: [], draft: [] });
  const [deleteOpen, setDeleteOpen] = useState(false);
  /** Set while we navigate on purpose (after a save, discard or delete), so the blocker lets it through. */
  const passing = useRef(false);
  /** Saving would undo an approval: the save to run once they agree. */
  const [confirmSave, setConfirmSave] = useState<"draft" | "in_review" | null>(null);

  const { state, load } = composer;

  // "new": a fresh post in the address's link, each time we arrive there. Files from the link's page come along
  // (kept until the new post is on screen, then added below).
  const pendingFiles = useRef<{ postId: string; key: unknown; files: File[] } | null>(null);
  useEffect(() => {
    if (!isNewRoute || !clientId) return;
    const postId = load(null, routeLink, newKind);
    const key = (location.state as { files?: unknown } | null)?.files;
    const files = peekFiles(key);
    pendingFiles.current = files.length ? { postId, key, files } : null;
  }, [isNewRoute, routeLink, location.key, clientId, load, location.state, newKind]);
  // A post id: open it (on arrival, the back button, or from All posts); unknown → back to the link.
  useEffect(() => {
    if (isNewRoute || !posts.data || wanted === state.postId) return;
    const post = posts.data.find((p) => p.id === wanted);
    if (post) load(post);
    else navigate(path(routeLink ? `/review/${routeLink}` : "/review/drafts"), { replace: true });
  }, [isNewRoute, wanted, posts.data, state.postId, load, navigate, path, routeLink]);

  const allPosts = useMemo(() => posts.data ?? [], [posts.data]);
  const savedPost = allPosts.find((p) => p.id === state.postId && !state.isNew) ?? null;
  const paths = useMemo(() => {
    const out = [
      ...state.items,
      ...Object.values(state.own).flat(),
      ...state.thread.flatMap((p) => p.items),
    ]
      .filter((i) => !i.localUrl)
      .map((i) => i.path);
    for (const p of allPosts) if (p.media[0]) out.push(p.media[0].path);
    for (const m of savedPost?.media ?? []) out.push(m.path);
    return out;
  }, [state.items, state.own, state.thread, allPosts, savedPost]);

  const commentRows = comments.data;
  const commentsByPost = useMemo(() => {
    const out = new Map<string, ReviewComment[]>();
    for (const c of commentRows ?? []) out.set(c.post_id, [...(out.get(c.post_id) ?? []), c]);
    return out;
  }, [commentRows]);
  const unread = useMemo(() => {
    const out = new Map<string, number>();
    for (const [postId, list] of commentsByPost) {
      const n = unreadCount(list, reads.data?.get(postId));
      if (n) out.set(postId, n);
    }
    return out;
  }, [commentsByPost, reads.data]);
  // With the Notes drawer open, a post's comments (and new client comments on it) count as seen, for me.
  const openUnread = savedPost ? (unread.get(savedPost.id) ?? 0) : 0;
  const { mutate: markSeen } = markRead;
  useEffect(() => {
    if (notesOpen && savedPost && openUnread > 0 && reads.data)
      markSeen({
        postId: savedPost.id,
        seen_at: seenStamp(Date.now(), commentsByPost.get(savedPost.id) ?? []),
      });
  }, [notesOpen, savedPost, openUnread, reads.data, markSeen, commentsByPost]);
  const urls = useMediaUrls(paths);

  const toPreview = (items: ComposerItem[]): PreviewMedia[] =>
    items
      .filter((i) => !i.error)
      .map((i) => ({
        key: i.key,
        type: i.type,
        url: i.localUrl ?? urls.data?.get(i.path) ?? null,
        width: i.width,
        height: i.height,
        pages: i.pages,
        ...(i.part ? { part: i.part } : {}),
      }));
  const media = toPreview(state.items);
  const ownPreview = Object.fromEntries(
    Object.entries(state.own).map(([p, items]) => [p, toPreview(items!)]),
  );
  // Round F: the real profile grid for the platform on the preview (this link's posts from what's loaded here).
  const gridPlatform =
    state.selected && composer.platforms.includes(state.selected)
      ? state.selected
      : (composer.platforms[0] ?? null);
  const gridData = useTeamGrid(
    clientId,
    gridPlatform,
    state.linkId,
    state.kind !== "profile" && !!gridPlatform,
  );
  const grid = useGridState({
    current: {
      key: state.postId,
      date: state.goesLive ? etToIso(state.goesLive) : null,
      caption: gridPlatform
        ? captionFor(gridPlatform, state.caption, state.captions)
        : state.caption,
    },
    link:
      state.linkId && gridPlatform
        ? allPosts
            .filter(
              (p) =>
                p.review_link_id === state.linkId &&
                p.id !== state.postId &&
                p.kind !== "profile" &&
                p.platforms.includes(gridPlatform),
            )
            .map((p) => ({
              key: p.id,
              date: p.goes_live_at,
              caption: captionFor(gridPlatform, p.caption, p.captions),
              media: p.media[0]
                ? { ...p.media[0], key: p.id, url: urls.data?.get(p.media[0].path) ?? null }
                : null,
              approved: p.versions.some(
                (v) => v.platform === gridPlatform && v.status === "approved",
              ),
            }))
        : [],
    data: gridData.data,
    who: client.data?.name ?? "the client",
  });

  // The pins are on the saved media of the platform the preview shows: its own, else the main media.
  const feedbackPlatform =
    state.selected && savedPost?.platforms.includes(state.selected)
      ? state.selected
      : (savedPost?.platforms[0] ?? null);
  const savedVersion = savedPost?.versions.find((v) => v.platform === feedbackPlatform);
  const savedMedia = (savedVersion?.media ?? savedPost?.media ?? []).map((m) => ({
    ...m,
    key: m.path,
    url: urls.data?.get(m.path) ?? null,
  }));
  const postComments = savedPost ? (commentsByPost.get(savedPost.id) ?? []) : [];
  const postLink = links.data?.find((l) => l.id === savedPost?.review_link_id) ?? null;
  const postRounds = (rounds.data ?? []).filter((r) => r.link_id === postLink?.id);
  const notes = useTeamNotes({
    clientId,
    post: savedPost,
    comments: postComments,
    platform: feedbackPlatform,
    rounds: postRounds,
    roundsLoading: !!postLink && rounds.isPending,
    currentRoundId: postLink?.current_round_id ?? null,
    reviewer: postLink?.reviewer_name ?? null,
  });
  const openNotes = notes.groups.reduce((n, g) => n + g.open, 0);
  /** Picking a note in the drawer shows it on the phone; on a phone the drawer gets out of the way. */
  const drawerNotes = {
    ...notes,
    pick: (c: ReviewComment) => {
      notes.pick(c);
      if (!window.matchMedia("(min-width: 48rem)").matches) closeNotes();
    },
  };
  const noteRound = postRounds.find((r) => r.id === postLink?.current_round_id) ?? null;
  const noteReviewer =
    noteRound?.kind === "client" ? (postLink?.reviewer_name ?? "the client") : null;

  const showError = (title: string) => toast.show({ title, pose: "error" });

  const { addFiles, selectedTarget } = composer;
  /** Pasted or handed-over files go to the media of the version being edited. */
  const addToMedia = (files: File[]) => {
    const errors = addFiles(files, selectedTarget);
    if (errors.length) showError(errors.join(" "));
  };
  // The new post is on screen: add the files that came from the link's page.
  useEffect(() => {
    const pending = pendingFiles.current;
    if (!pending || pending.postId !== state.postId) return;
    pendingFiles.current = null;
    dropFiles(pending.key);
    addToMedia(pending.files);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the post the files came for
  }, [state.postId]);
  // ⌘V anywhere on the editor adds pasted images to the post's media.
  usePasteFiles(addToMedia, !!clientId);

  const linkName = (id: string | null) =>
    id ? (links.data?.find((l) => l.id === id)?.name ?? "Review link") : "Drafts";
  const home = state.linkId ? `/review/${state.linkId}` : "/review/drafts";

  const unsaved = composer.dirty || composer.uploading;
  const unsavedRef = useRef(unsaved);
  useEffect(() => {
    unsavedRef.current = unsaved;
  });
  /** Any navigation away from this post (the sidebar, the browser's Back) while it has unsaved work. */
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !passing.current && unsavedRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  /** Navigate on purpose: the blocker lets it through. */
  const pass = (go: () => void) => {
    passing.current = true;
    try {
      go();
    } finally {
      setTimeout(() => (passing.current = false), 0);
    }
  };
  /** Run `go` now, or after Save / Discard when the open post has unsaved work. */
  const leave = (go: () => void) => {
    if (unsaved) setPending(() => go);
    else go();
  };
  const leaveOpen = !!pending || blocker.state === "blocked";
  /** Go where they were going (after Save or Discard). */
  const goOn = () => {
    const go = pending;
    setPending(null);
    if (blocker.state === "blocked") pass(() => blocker.proceed());
    else if (go) pass(go);
  };
  const stay = () => {
    setPending(null);
    if (blocker.state === "blocked") blocker.reset();
  };
  const startNew = () =>
    leave(() => {
      setDrawerOpen(false);
      navigate(path(`${home}/new`));
    });
  const open = (post: ReviewPost) =>
    leave(() => {
      setDrawerOpen(false);
      load(post);
      navigate(path(postPath(post.review_link_id, post.id)));
    });

  const reviewer = links.data?.find((l) => l.id === state.linkId)?.reviewer_name ?? null;
  // Round C: the round of the link this post is in (24c's pill), and the saved post's link for its notes.
  const headerRound = currentRound(
    links.data?.find((l) => l.id === state.linkId),
    rounds.data,
  );
  const statuses = Object.fromEntries(
    (savedPost?.versions ?? []).map((v) => [v.platform, v.status]),
  );
  // Only while there are changes: a saved post never says it would send anything back.
  const resets = composer.dirty
    ? pendingResets(savedPost, composer.draftOf(null))
    : { platforms: [], approved: [] };
  const resetNote = resetLine(resets.platforms, savedPost?.versions.length ?? 0, reviewer);

  /** Save, asking first when it would send an approved version back to the client. */
  function requestSave(status: "draft" | "in_review") {
    if (resets.approved.length) setConfirmSave(status);
    else void save(status);
  }

  /** Save; then `then` (leaving), else the address follows the post. False when it didn't save. */
  async function save(status: "draft" | "in_review", then?: () => void): Promise<boolean> {
    try {
      const post = await composer.submit(status);
      const link = links.data?.find((l) => l.id === post.review_link_id)?.name;
      toast.show({
        title: status === "in_review" ? `Added to ${link ?? "the review link"}` : "Draft saved",
        pose: "success",
      });
      if (then) then();
      else {
        // The address follows the post: its id once saved, its link if it moved.
        const to = path(postPath(post.review_link_id, post.id));
        if (location.pathname !== to) pass(() => navigate(to, { replace: true }));
      }
      return true;
    } catch (e) {
      showError(e instanceof Error ? e.message : "Couldn’t save the post. Try again.");
      return false;
    }
  }
  // The leave dialog saves the post as it is: in review stays in review, anything else is a draft.
  const leaveStatus = state.status === "in_review" ? "in_review" : "draft";
  const leaveBlocked = (leaveStatus === "in_review" ? blockers.add : blockers.draft)[0] ?? null;
  const leaveSaveLabel = resets.approved.length
    ? "Save and send back"
    : leaveStatus === "in_review"
      ? "Save changes"
      : "Save draft";

  const header = (
    <>
      <BackLink
        fallback={{ label: linkName(state.linkId), to: path(home) }}
        onClick={(e) => {
          if (!unsaved) return;
          e.preventDefault();
          setPending(() => () => navigate(path(home)));
        }}
        className="mb-2"
      />
      <PageHeader
        title={linkName(state.linkId)}
        crumbs={[
          "Review",
          linkName(state.linkId),
          `${state.isNew ? "New" : "Edit"} ${state.kind === "profile" ? "profile setup" : "post"}`,
        ]}
        description={DESCRIPTION}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {headerRound && <RoundPill round={headerRound} reviewer={reviewer} />}
            {savedPost && (
              <MoreMenu
                label={`More for this ${state.kind === "profile" ? "profile setup" : "post"}`}
                items={[
                  {
                    label: deleteLabel(savedPost),
                    danger: true,
                    onSelect: () => setDeleteOpen(true),
                  },
                ]}
              />
            )}
            {savedPost && (
              <Button
                ref={notesButton}
                variant="secondary"
                aria-label={`Notes, ${openNotes} open${openUnread > 0 ? `, ${openUnread} new from the client` : ""}`}
                aria-expanded={notesOpen}
                aria-controls="notes-drawer"
                onClick={() => setNotesOpen(!notesOpen, true)}
              >
                <MessageSquare size={16} aria-hidden="true" />
                Notes
                <span data-testid="notes-count" className="font-mono text-small text-muted">
                  {openNotes}
                </span>
                {openUnread > 0 && (
                  <span
                    aria-hidden="true"
                    data-testid="notes-new"
                    className="size-2 rounded-full bg-spark"
                  />
                )}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setDrawerOpen(true)} disabled={!posts.data}>
              All posts
              <span className="font-mono text-small text-muted">{allPosts.length}</span>
              {unread.size > 0 && (
                <span className="sr-only">
                  , {[...unread.values()].reduce((a, b) => a + b, 0)} unread comments
                </span>
              )}
              {unread.size > 0 && (
                <span aria-hidden="true" className="size-2 rounded-full bg-spark" />
              )}
            </Button>
          </div>
        }
      />
    </>
  );

  if (client.isError || links.isError || posts.isError)
    return (
      <>
        {header}
        <LoadError
          title="Couldn’t load Review"
          onRetry={() => {
            void links.refetch();
            void posts.refetch();
          }}
        />
      </>
    );
  if (!clientId || links.isPending || posts.isPending)
    return (
      <>
        {header}
        <div
          aria-busy="true"
          aria-label="Loading Review"
          className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)]"
        >
          <SkeletonCard className="h-160" />
          <SkeletonCard className="h-160" />
        </div>
      </>
    );

  const profile = state.kind === "profile";

  return (
    <IdentityContext.Provider value={identity}>
      {header}
      {/* Composer | preview (the notes are in the drawer, 17 Dec). */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr]">
        <div className="min-w-0 self-stretch xl:row-span-2">
          {profile ? (
            <ProfileComposer
              composer={composer}
              clientId={clientId}
              links={links.data ?? []}
              urls={urls.data}
              onSave={requestSave}
              onError={(messages) => showError(messages.join(" "))}
              onBlockers={setBlockers}
            />
          ) : (
            <Composer
              composer={composer}
              clientId={clientId}
              links={links.data ?? []}
              urls={urls.data}
              statuses={statuses}
              resetNote={resetNote}
              onSave={requestSave}
              onError={(messages) => showError(messages.join(" "))}
              onBlockers={setBlockers}
            />
          )}
        </div>
        {/* Polish round (16 Dec): the preview stays in view while the composer scrolls (from 1280 px, where they sit
            side by side). Its grid area runs the whole height, so it has room to stick. */}
        <div
          data-testid="preview-column"
          className="flex min-w-0 flex-col gap-6 xl:sticky xl:top-6 xl:row-span-2"
        >
          {profile ? (
            <ProfilePreview
              platform={composer.platforms[0] ?? "linkedin"}
              banner={
                hasBanner(composer.platforms[0] ?? "linkedin") ? partImage(media, "banner") : null
              }
              avatar={partImage(media, "avatar")}
              bio={state.caption}
            />
          ) : (
            <ProfileGridContext.Provider value={grid}>
              <ReviewPreview
                // A new or opened post starts on its first platform's feed, the same way every time.
                key={state.postId}
                platforms={composer.platforms}
                platform={state.selected}
                onPlatform={composer.select}
                statuses={statuses}
                formats={composer.formats}
                caption={state.caption}
                captions={state.captions}
                media={media}
                own={ownPreview}
                goesLiveAt={state.goesLive ? etToIso(state.goesLive) : null}
                poll={state.poll}
                thread={state.thread.map((p) => ({ text: p.text, media: toPreview(p.items) }))}
                sound={state.sound}
                notes={
                  savedPost && !(!!postLink && rounds.isPending)
                    ? {
                        platform: feedbackPlatform,
                        media: savedMedia,
                        pins: notes.pins,
                        active: notes.active,
                        // A pin or box on the phone opens the drawer at its note.
                        onPin: (id: string) => {
                          notes.setActive(id);
                          setNotesOpen(true);
                        },
                        slide: notes.slide,
                        onSlide: notes.setSlide,
                        draft: notes.draft,
                        onPlace: notes.place,
                        composer: notes.draft ? (
                          <NewNote
                            key={`${notes.draft.slide}`}
                            n={notes.nextNumber}
                            box={notes.draft.w != null}
                            reviewer={noteReviewer}
                            busy={notes.busy}
                            onCancel={notes.cancel}
                            onAdd={notes.addDraftNote}
                          />
                        ) : null,
                      }
                    : undefined
                }
                link={
                  normalizeUrl(state.link.input)
                    ? (state.link.card ?? {
                        url: normalizeUrl(state.link.input)!,
                        domain: domainOf(normalizeUrl(state.link.input)!),
                        title: null,
                        image: null,
                      })
                    : null
                }
              />
            </ProfileGridContext.Provider>
          )}
        </div>
      </div>

      {savedPost && (
        <NotesDrawer
          open={notesOpen}
          onClose={closeNotes}
          focusOnOpen={notesFocus}
          returnFocus={notesButton}
        >
          <TeamFeedback
            key={`feedback-${savedPost.id}`}
            clientId={clientId}
            post={savedPost}
            notes={drawerNotes}
            roundsLoading={!!postLink && rounds.isPending}
            withClient={noteRound?.kind === "client"}
            reviewer={postLink?.reviewer_name ?? null}
            onClose={() => {
              closeNotes();
              notesButton.current?.focus();
            }}
          />
        </NotesDrawer>
      )}

      <AllPostsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        clientId={clientId}
        posts={allPosts}
        unread={unread}
        links={links.data ?? []}
        urls={urls.data}
        currentId={state.postId}
        onOpen={open}
        onNew={startNew}
        onDeleted={(post) => {
          toast.show({ title: "Post deleted", pose: "success" });
          if (post.id === state.postId) pass(() => navigate(path(home), { replace: true }));
        }}
        onError={showError}
      />

      <ConfirmDialog
        open={!!confirmSave}
        onClose={() => setConfirmSave(null)}
        {...approvedConfirm(resets.approved, reviewer)}
        confirmLabel="Save and send back"
        cancelLabel="Keep editing"
        onConfirm={() => {
          const status = confirmSave;
          setConfirmSave(null);
          if (status) void save(status);
        }}
      />

      <LeaveDialog
        open={leaveOpen}
        isNew={state.isNew}
        saveLabel={leaveSaveLabel}
        blockedBy={leaveBlocked}
        resetNote={resetNote || null}
        busy={!!leaving}
        onStay={stay}
        onSave={() => {
          setLeaving("saving");
          void save(leaveStatus, goOn).finally(() => setLeaving(null));
        }}
        onDiscard={() => {
          setLeaving("discarding");
          void composer
            .discard()
            .catch(() => undefined)
            .finally(() => {
              setLeaving(null);
              goOn();
            });
        }}
      />

      <DeletePostDialog
        post={deleteOpen ? savedPost : null}
        clientId={clientId}
        onClose={() => setDeleteOpen(false)}
        onDeleted={(post) => {
          setDeleteOpen(false);
          toast.show({
            title: post.kind === "profile" ? "Profile setup deleted" : "Post deleted",
            pose: "success",
          });
          pass(() => navigate(path(home), { replace: true }));
        }}
      />
    </IdentityContext.Provider>
  );
}
