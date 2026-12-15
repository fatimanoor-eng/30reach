// Review v2, Round E (15 Dec 2026): one post's state on the client's page, shared by the desktop card (23c / 23d),
// the enlarged phone (23f) and the phone layout (23j / 23k): the platform tab, the slide, this round's notes and
// pins, the pin or box being written, and sending a note or a decision.
// Notes left on another tab stay there (older ones, with no platform, show on every tab). This round's notes are the
// thread and the pins; earlier rounds' are read-only.
import { useState } from "react";
import { useToast } from "../../../components/toast-context";
import type { PinSpot } from "../pin-rules";
import type { MediaPin } from "../pin-layer";
import type { PreviewView } from "../review-formats";
import type { ReviewPlatform } from "../review-rules";
import { pinNumbers } from "../review-share";
import { slidesOf } from "../views/shape";
import type { NoteView } from "../review-api";
import {
  type PublicComment,
  type PublicPost,
  useComment,
  useDecide,
  useDeleteNote,
  useEditNote,
} from "./public-api";

export type Draft = PinSpot & { view: PreviewView };

/** The view a note is saved with: a profile page's own, else the phone's view (feed / opened / full). */
const noteViewFor = (post: PublicPost, view: PreviewView | null, page: "desktop" | "phone") =>
  (post.kind === "profile"
    ? page === "desktop"
      ? "page_desktop"
      : "page_phone"
    : view && view !== "profile"
      ? view
      : "post") as NoteView;

export function usePostReview({
  post,
  token,
  requireName,
  onDecided,
}: {
  post: PublicPost;
  token: string;
  /** Runs `then` with the client's name, asking for it first if we don't have it. */
  requireName: (then: (name: string) => void) => void;
  /** A decision is in: the page says so and moves on. Returns the platform to show next, if it's this post's. */
  onDecided: (
    post: PublicPost,
    decided: ReviewPlatform | "all",
    decision: "approved" | "changes",
  ) => ReviewPlatform | null;
}) {
  const toast = useToast();
  const comment = useComment(token);
  const decide = useDecide(token);
  const editNote = useEditNote(token);
  const deleteNote = useDeleteNote(token);
  const [picked, setPicked] = useState<ReviewPlatform | null>(null);
  const platform = picked && post.platforms.includes(picked) ? picked : post.platforms[0];
  const version = post.versions.find((v) => v.platform === platform) ?? null;
  // Round B1: a version with its own media shows it on its tab.
  const shown: PublicPost = { ...post, media: post.own_media?.[platform] ?? post.media };
  const [slide, setSlideState] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [active, setActive] = useState<string | null>(null);
  // For bots only: people never see or fill this in.
  const [website, setWebsite] = useState("");

  const tabNotes = post.comments.filter((c) => !c.platform || c.platform === platform);
  const notes = tabNotes.filter((c) => c.current !== false);
  const earlier = tabNotes.filter((c) => c.current === false);
  const numbers = pinNumbers(notes.filter((c) => !c.parent_id));
  const pins: MediaPin[] = notes
    .filter((c) => !c.parent_id && !c.resolved_at && c.pin_x != null && c.pin_y != null)
    .map((c) => ({
      id: c.id,
      n: numbers.get(c.id)!,
      slide: c.slide,
      x: c.pin_x!,
      y: c.pin_y!,
      w: c.box_w,
      h: c.box_h,
    }));
  const open = notes.filter((c) => !c.parent_id && !c.resolved_at).length;
  /** The number the note being written will get. */
  const nextNumber = numbers.size + 1;
  const many = slidesOf(shown.media).length > 1;
  const pdf = shown.media[0]?.type === "pdf";
  const busy = comment.isPending || decide.isPending;

  const showError = (e: unknown) =>
    toast.show({
      title: e instanceof Error ? e.message : "Couldn’t send it. Try again.",
      pose: "error",
    });

  const pickPlatform = (p: ReviewPlatform) => {
    setPicked(p);
    setSlideState(0);
    setDraft(null);
    setActive(null);
  };
  const setSlide = (s: number) => {
    setSlideState(s);
    setActive(null);
  };
  const place = (spot: PinSpot, view: PreviewView) => {
    setDraft({ ...spot, view });
    setActive(null);
  };

  /** A note: on the draft's spot (`spot`) or on the whole post. Resolves true once it's saved. */
  const send = (
    body: string,
    { spot = null, page = "phone" }: { spot?: Draft | null; page?: "desktop" | "phone" } = {},
  ) =>
    new Promise<boolean>((resolve) => {
      const note = body.trim();
      if (!note || busy) return resolve(false);
      requireName((name) =>
        comment.mutate(
          {
            postId: post.id,
            name,
            body: note,
            spot,
            platform,
            view: noteViewFor(post, spot?.view ?? null, page),
            website,
          },
          {
            onSuccess: () => {
              if (spot) setDraft(null);
              resolve(true);
            },
            onError: (e) => {
              showError(e);
              resolve(false);
            },
          },
        ),
      );
    });

  /** Approve this platform (or all), or ask for changes on it with a note. Resolves true once it's in. */
  const decideAs = (
    decision: "approved" | "changes",
    target: ReviewPlatform | "all",
    note = "",
    page: "desktop" | "phone" = "phone",
  ) =>
    new Promise<boolean>((resolve) => {
      const body = note.trim();
      if (busy || (decision === "changes" && !body)) return resolve(false);
      requireName((name) =>
        decide.mutate(
          {
            post,
            name,
            decision,
            platform: target,
            note: decision === "changes" ? body : "",
            spot: null,
            view: noteViewFor(post, null, page),
            website,
          },
          {
            onSuccess: () => {
              const next = onDecided(post, target, decision);
              if (next) pickPlatform(next);
              resolve(true);
            },
            onError: (e) => {
              showError(e);
              resolve(false);
            },
          },
        ),
      );
    });

  /**
   * Polish round (16 Dec 2026): the client can change a note they left from this browser, in this round, until
   * the team replies or resolves it (review-public checks the same).
   */
  const canChange = (c: PublicComment) =>
    !!c.mine &&
    c.author_kind === "client" &&
    !c.parent_id &&
    c.current !== false &&
    !c.resolved_at &&
    !post.comments.some((r) => r.parent_id === c.id && r.author_kind === "team");
  const fail = (e: Error) => toast.show({ title: e.message, pose: "error" });
  const own = {
    canChange,
    busy: editNote.isPending || deleteNote.isPending,
    edit: (c: PublicComment, body: string) =>
      editNote
        .mutateAsync({ postId: post.id, noteId: c.id, body: body.trim() })
        .then(() => toast.show({ title: "Note changed" }))
        .catch((e: Error) => {
          fail(e);
          throw e;
        }),
    remove: (c: PublicComment) =>
      deleteNote
        .mutateAsync({ postId: post.id, noteId: c.id })
        .then(() => {
          if (active === c.id) setActive(null);
          toast.show({ title: "Note deleted" });
        })
        .catch((e: Error) => {
          fail(e);
          throw e;
        }),
  };

  return {
    own,
    platform,
    pickPlatform,
    version,
    shown,
    slide,
    setSlide,
    draft,
    place,
    cancelDraft: () => setDraft(null),
    active,
    setActive,
    notes,
    earlier,
    numbers,
    pins,
    open,
    nextNumber,
    many,
    pdf,
    busy,
    send,
    decideAs,
    website,
    setWebsite,
  };
}

export type PostReviewState = ReturnType<typeof usePostReview>;
