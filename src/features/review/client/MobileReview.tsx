// Review v2, Round E (15 Dec 2026, Figma 23j 8019:6 / 23k 8019:159): the client's page on a phone, and on a tablet
// (the same layout, fitted and centred). "One post at a time, sticky 'Post 1 of 4' bar, Approve pinned at the bottom.
// Tap opens a note sheet right there."
//   The post's title and line, platform chips with status dots, Feed / Profile / Opened, and the post as it shows on
//   that screen (the kit's screen without the phone around it). A tap drops a pin (a drag draws a box from tablet
//   width) and opens the note sheet (23k). At the bottom: "2 notes on Instagram" (the notes, in a sheet), "Approve
//   all 4", Approve Instagram, Ask for changes (a sheet asking what should change).
import { GridSwitch } from "../GridSwitch";
import { MessageSquare } from "lucide-react";
import { useState } from "react";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { FeedbackThread } from "../FeedbackThread";
import { BarePhone } from "../phone-context";
import { profileLine } from "../profile-rules";
import { previewViews, type PreviewView, viewLabel } from "../review-formats";
import { REVIEW_PLATFORM_NAME } from "../review-rules";
import { postTitle } from "../review-share";
import { type PageView } from "../views/profile-page";
import { postMeta } from "./page-rules";
import {
  ApproveAll,
  DecisionButtons,
  NoteBox,
  PostPhone,
  ProfileNoteHint,
  StatusPill,
} from "./parts";
import { PlatformTabs, ProfileItem } from "./PostStage";
import type { PublicPost } from "./public-api";
import type { PostReviewState } from "./use-post-review";

export function MobileReview({ s, post }: { s: PostReviewState; post: PublicPost }) {
  const profile = post.kind === "profile";
  const format = s.shown.formats[s.platform] ?? null;
  const views = previewViews(s.platform, format).map((v) => v.view);
  const [chosen, setChosen] = useState<PreviewView>("feed");
  const view = views.includes(chosen) ? chosen : views[0];
  const noteView = views.find((v) => v !== "profile");
  const [pageView, setPageView] = useState<PageView>("phone");
  const [sheet, setSheet] = useState<"notes" | "ask" | null>(null);
  const where = REVIEW_PLATFORM_NAME[s.platform];
  const several = post.platforms.length > 1 && !profile;
  const count = s.notes.filter((c) => !c.parent_id).length;

  return (
    <>
      <section aria-labelledby={`title-${post.id}`} className="flex flex-col gap-3 pb-60">
        <div>
          <h1 id={`title-${post.id}`} className="text-heading-md">
            {postTitle(post)}
          </h1>
          <p className="mt-1 text-small text-muted">
            {profile
              ? `${profileLine(s.platform)} · goes live when you approve`
              : postMeta(s.shown, s.platform, format, s.shown.media)}
          </p>
          <div className="mt-2">
            <StatusPill status={post.client_status} />
          </div>
        </div>
        {several && (
          <div data-tour="platforms">
            <PlatformTabs
              versions={post.versions}
              value={s.platform}
              onChange={s.pickPlatform}
              chips
            />
          </div>
        )}
        {profile ? (
          <>
            <SegmentedControl
              label="Page view"
              value={pageView}
              onChange={setPageView}
              fullWidth
              options={[
                { value: "phone", label: "Phone" },
                { value: "desktop", label: "Desktop" },
              ]}
            />
            <ProfileItem post={post} platform={s.platform} view={pageView} fitted={false} />
          </>
        ) : (
          <>
            {views.length > 1 && (
              <div data-tour="open">
                <SegmentedControl
                  label="View"
                  value={view}
                  onChange={(v) => {
                    s.cancelDraft();
                    setChosen(v);
                  }}
                  fullWidth
                  options={views.map((v) => ({ value: v, label: viewLabel(v, s.platform) }))}
                />
              </div>
            )}
            {view === "profile" && <GridSwitch />}
            {view === "profile" && noteView && s.shown.media.length > 0 && (
              <ProfileNoteHint
                target={viewLabel(noteView, s.platform)}
                onSwitch={() => {
                  s.cancelDraft();
                  setChosen(noteView);
                }}
              />
            )}
            <BarePhone.Provider value>
              <div data-tour="phone" className="mx-auto w-full max-w-105">
                <PostPhone s={s} view={view} drawable />
              </div>
            </BarePhone.Provider>
          </>
        )}
      </section>

      {/* Approve pinned at the bottom (23j). */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgb(0_0_0/0.06)]">
        <div className="mx-auto flex max-w-140 flex-col gap-2.5">
          {!profile && view !== "profile" && s.shown.media.length > 0 && (
            <p className="pointer-events-none absolute -top-12 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-tint-you px-3.5 py-2 text-small whitespace-nowrap text-ink shadow-md">
              <span
                aria-hidden="true"
                className="inline-flex size-4.5 items-center justify-center rounded-full bg-flash text-small leading-none font-semibold"
              >
                {s.nextNumber}
              </span>
              Tap a spot to leave a note
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setSheet("notes")}
              className="-my-2 inline-flex min-h-11 items-center gap-2 text-small text-muted-strong"
            >
              <MessageSquare size={16} aria-hidden="true" />
              {count} {count === 1 ? "note" : "notes"}
              {several ? ` on ${where}` : ""}
            </button>
            <ApproveAll s={s} post={post} short={`Approve all ${post.versions.length}`} />
          </div>
          <DecisionButtons s={s} post={post} onAsk={() => setSheet("ask")} stacked />
        </div>
      </div>

      {/* 23k: a tap on the post opens the note right there. */}
      <NoteSheet s={s} where={where} />

      <ResponsiveDialog
        open={sheet === "notes"}
        onClose={() => setSheet(null)}
        title={several ? `Notes · ${where}` : "Notes on this post"}
        cancelLabel="Close"
      >
        <div className="max-h-[50dvh] overflow-y-auto">
          {s.notes.length || s.earlier.length ? (
            <FeedbackThread
              comments={s.notes}
              earlier={s.earlier}
              pins={s.numbers}
              active={s.active}
              many={s.many}
              own={s.own}
              onPick={(c) => {
                s.setSlide(c.slide);
                s.setActive(c.id);
                setSheet(null);
              }}
            />
          ) : (
            <p className="text-small text-muted">
              No notes yet. Tap a spot on the post to leave one.
            </p>
          )}
        </div>
        <NoteBox s={s} asking={false} onAsked={() => undefined} page="phone" />
      </ResponsiveDialog>

      <ResponsiveDialog
        open={sheet === "ask"}
        onClose={() => setSheet(null)}
        title="Ask for changes"
        cancelLabel={null}
      >
        <NoteBox s={s} asking onAsked={() => setSheet(null)} page="phone" />
      </ResponsiveDialog>
    </>
  );
}

/** 23k "3 Note on Instagram · slide 1": the note for the pin or box just placed. */
function NoteSheet({ s, where }: { s: PostReviewState; where: string }) {
  const [text, setText] = useState("");
  const note = text.trim();
  const draft = s.draft;
  const add = async () => {
    if (!note || !draft) return;
    if (await s.send(note, { spot: draft })) setText("");
  };
  const place = draft ? (s.many ? ` · ${s.pdf ? "page" : "slide"} ${draft.slide + 1}` : "") : "";
  return (
    <ResponsiveDialog
      open={!!draft}
      onClose={s.cancelDraft}
      title={`Note ${s.nextNumber} on ${where}${place}`}
      primary={{ label: "Add note", onClick: () => void add(), disabled: !note || s.busy }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label htmlFor="sheet-note" className="sr-only">
          Your note
        </label>
        <textarea
          id="sheet-note"
          autoFocus
          rows={3}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          placeholder="What should change here?"
          className="w-full resize-none rounded-control border border-line bg-surface px-3.5 py-3 text-body outline-none placeholder:text-muted focus:border-ink"
        />
      </form>
    </ResponsiveDialog>
  );
}
