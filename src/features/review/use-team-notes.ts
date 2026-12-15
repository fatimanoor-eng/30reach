// Round D (15 Dec 2026): the team's notes on the open post, shared by the phone preview (pins and boxes, the new
// note's box under it) and the Notes rail (TeamFeedback): picking a note in the rail shows its slide on the phone.
import { useState } from "react";
import { useToast } from "../../components/toast-context";
import { useAuth } from "../../lib/auth/auth-context";
import { useCurrentUser } from "../../lib/auth/useCurrentUser";
import type { MediaPin } from "./pin-layer";
import type { PinSpot } from "./pin-rules";
import {
  type NoteView,
  type ReviewComment,
  type ReviewPost,
  type ReviewRound,
  useAddTeamComment,
} from "./review-api";
import type { ReviewPlatform } from "./review-rules";
import { railGroups } from "./round-rules";

type NewNoteInput = Parameters<ReturnType<typeof useAddTeamComment>["mutate"]>[0];

/** A pin or box being placed, and the phone view it's on. */
export type NoteDraft = PinSpot & { view: NoteView };

type NotesState = { key: string; slide: number; active: string | null; draft: NoteDraft | null };

/**
 * The team's notes on the open post (Round D): the rail's groups and numbers, the open notes' pins, the slide on
 * screen, the note picked, the pin or box being placed, and saving. Starts over for another post or platform.
 */
export function useTeamNotes({
  clientId,
  post,
  comments,
  platform,
  rounds,
  roundsLoading,
  currentRoundId,
  reviewer = null,
}: {
  clientId: string | undefined;
  post: ReviewPost | null;
  comments: ReviewComment[];
  platform: ReviewPlatform | null;
  rounds: ReviewRound[];
  roundsLoading: boolean;
  currentRoundId: string | null;
  /** The link's reviewer, for the rail's headings ("With Doug · 2nd look"). */
  reviewer?: string | null;
}) {
  const toast = useToast();
  const me = useCurrentUser();
  const { user } = useAuth();
  const add = useAddTeamComment(clientId ?? "");
  const key = `${post?.id ?? ""}:${platform ?? ""}`;
  const fresh: NotesState = { key, slide: 0, active: null, draft: null };
  const [state, setState] = useState<NotesState>(fresh);
  const now = state.key === key ? state : fresh;
  const update = (patch: Partial<NotesState>) =>
    setState((s) => ({ ...(s.key === key ? s : fresh), ...patch }));

  const groups = railGroups({
    notes: comments,
    rounds,
    currentRoundId,
    platform,
    me: user?.id ?? null,
    reviewer,
  });
  // The current round's group (or a draft's): its pins show and its numbers go on.
  const live = groups.find((g) => g.current) ?? groups.find((g) => !g.round) ?? null;
  const pins: MediaPin[] = (roundsLoading ? [] : (live?.notes ?? [])).flatMap(
    ({ note: c, number }) =>
      !c.resolved_at && number != null && c.pin_x != null && c.pin_y != null
        ? [{ id: c.id, n: number, slide: c.slide, x: c.pin_x, y: c.pin_y, w: c.box_w, h: c.box_h }]
        : [],
  );
  const nextNumber = (live?.notes.filter((n) => n.number != null).length ?? 0) + 1;

  const save = (body: string, extra: Partial<NewNoteInput>, done: () => void) => {
    if (!post || !body.trim() || add.isPending) return;
    add.mutate(
      {
        post_id: post.id,
        author_name: me.name || "Breakthirty",
        body: body.trim(),
        platform,
        view: "post",
        ...extra,
      },
      { onSuccess: done, onError: (e: Error) => toast.show({ title: e.message, pose: "error" }) },
    );
  };

  return {
    platform,
    groups,
    pins: roundsLoading ? [] : pins,
    nextNumber,
    slide: now.slide,
    setSlide: (slide: number) => update({ slide, active: null, draft: null }),
    active: now.active,
    setActive: (active: string | null) => update({ active }),
    /** Show a note: its slide, and its pin picked. */
    pick: (c: ReviewComment) => update({ slide: c.slide, active: c.id }),
    draft: now.draft,
    place: (draft: NoteDraft) => update({ draft, active: null }),
    cancel: () => update({ draft: null }),
    /** Save the note for the pin or box being placed. */
    addDraftNote: (body: string, hidden: boolean, mentions: string[] = []) => {
      const d = now.draft;
      if (!d) return;
      save(
        body,
        {
          slide: d.slide,
          pin_x: d.x,
          pin_y: d.y,
          box_w: d.w ?? null,
          box_h: d.h ?? null,
          view: d.view,
          hidden_from_client: hidden,
          mentions,
        },
        () => update({ draft: null }),
      );
    },
    save,
    busy: add.isPending,
  };
}

export type TeamNotes = ReturnType<typeof useTeamNotes>;
