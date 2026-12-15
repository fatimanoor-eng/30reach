// The right card of 22d: platform tabs (only the ticked platforms, with their logos), the View toggle, the phone,
// and the checks under it. Updates as the person types, reorders or uploads.
// Round 2 (11 Dec): the toggle follows the format (Feed / Profile grid / Opened; Feed / Full screen for a Story or
// Reel) and checks for the format on the tab.
// Round B1 (14 Dec, 24c): the tab is the version being edited (the same as the Versions list), with the client's
// status as a dot; each tab shows that version's own media and caption. "Edit for this platform" moved to the
// version's panel.
// Round D (15 Dec 2026): the phone kits; a Profile view on every platform. The team's pins and boxes are on the phone
// (the view on screen is saved with the note), and the new note's box opens under it. Drawing needs the saved media:
// until changes are saved the phone says so instead.
import { GridSwitch } from "./GridSwitch";
import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { VersionStatus } from "../../../supabase/functions/_shared/review-versions";
import { SegmentedControl } from "../../components/SegmentedControl";
import type { PreviewMedia } from "./identity";
import { type MediaPin, PinLayerContext, type PinLayerValue } from "./pin-layer";
import { type PinSpot, sameMedia } from "./pin-rules";
import { PLATFORM_LOGO } from "./PlatformChips";
import { PlatformView } from "./PlatformViews";
import {
  captionFor,
  type Captions,
  type Formats,
  type LinkCard,
  type OwnMedia,
  pickView,
  type Poll,
  type PreviewView,
  previewViews,
  type ReviewCheck,
  reviewChecks,
  viewLabel,
} from "./review-formats";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";
import { VERSION_STATUS_DOT, VERSION_STATUS_LABEL } from "./version-rules";
import type { PreviewThreadPart } from "./views/types";

/** The team's notes on the saved post, for the phone (Round D). */
export type PreviewNotes = {
  /** The platform the notes are on, and its saved media (drawing needs the preview to show these). */
  platform: ReviewPlatform | null;
  media: PreviewMedia[];
  pins: MediaPin[];
  active: string | null;
  onPin: (id: string) => void;
  slide: number;
  onSlide: (slide: number) => void;
  draft: PinSpot | null;
  onPlace: (spot: PinSpot & { view: PreviewView }) => void;
  /** The new note's box (shown under the phone while a pin or box is placed). */
  composer: ReactNode;
};

export function ReviewPreview({
  platforms,
  platform: wanted,
  onPlatform,
  statuses = {},
  formats,
  caption,
  captions,
  media,
  own = {},
  goesLiveAt,
  poll,
  thread,
  link,
  sound = null,
  notes,
}: {
  platforms: ReviewPlatform[];
  /** The version on the tab (the one being edited). */
  platform: ReviewPlatform | null;
  onPlatform: (platform: ReviewPlatform) => void;
  /** The client's decision on each saved version (the dot on its tab). */
  statuses?: Partial<Record<ReviewPlatform, VersionStatus>>;
  formats: Formats;
  caption: string;
  captions: Captions;
  /** The main media; a version in `own` shows its own. */
  media: PreviewMedia[];
  own?: OwnMedia<PreviewMedia>;
  goesLiveAt: string | null;
  poll: Poll | null;
  thread: PreviewThreadPart[];
  link: LinkCard | null;
  /** Polish round: TikTok's sound line. */
  sound?: string | null;
  /** A saved post's notes: pins on the phone, and a click or drag leaves one. */
  notes?: PreviewNotes;
}) {
  const [chosenView, setView] = useState<PreviewView>("feed");
  const platform = wanted && platforms.includes(wanted) ? wanted : (platforms[0] ?? null);
  const shown: PreviewMedia[] = platform ? [...(own[platform] ?? media)] : media;
  const format = platform ? (formats[platform] ?? null) : null;
  const view = pickView(chosenView, platform, format);
  const views = previewViews(platform, format);
  // Notes sit on the saved media of their platform: drawn only when the phone shows exactly that.
  const onSaved =
    !!notes && !!platform && notes.platform === platform && sameMedia(shown, notes.media);
  const canDraw = onSaved && view !== "profile";
  const layer: PinLayerValue | null =
    notes && onSaved
      ? {
          pins: notes.pins,
          draft: notes.draft,
          active: notes.active,
          onPin: notes.onPin,
          onPlace: canDraw ? (spot) => notes.onPlace({ ...spot, view }) : undefined,
          boxes: true,
          slide: notes.slide,
          onSlide: notes.onSlide,
        }
      : null;
  const checks = reviewChecks({
    platform,
    platforms,
    caption,
    captions,
    formats,
    media,
    own,
    poll,
    thread,
    link,
  });

  return (
    <section
      aria-label="Preview"
      className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {platforms.length > 0 && platform ? (
          <SegmentedControl
            label="Platform"
            value={platform}
            onChange={onPlatform}
            className="max-w-full overflow-x-auto"
            options={platforms.map((p) => {
              const Logo = PLATFORM_LOGO[p];
              const status = statuses[p];
              return {
                value: p,
                // 23d: the status is in the tab's name, not only its dot ("Facebook, approved").
                ariaLabel: status
                  ? `${REVIEW_PLATFORM_NAME[p]}, ${VERSION_STATUS_LABEL[status].toLowerCase()}`
                  : undefined,
                label: (
                  <span className="flex items-center gap-1.5">
                    <Logo size={14} />
                    {REVIEW_PLATFORM_NAME[p]}
                    {status && (
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full ${VERSION_STATUS_DOT[status]}`}
                      />
                    )}
                  </span>
                ),
              };
            })}
          />
        ) : (
          <span />
        )}
        <SegmentedControl
          label="View"
          value={view}
          onChange={setView}
          options={views.map(({ view: v, enabled }) => ({
            value: v,
            label: viewLabel(v, platform),
            disabled: !enabled,
          }))}
        />
      </div>

      {/* Polish round: a bigger phone (up to 360 px), fitted to the window's height where it stays in view. */}
      <div className="flex flex-col gap-3 rounded-card bg-soft px-4 py-6 md:px-8 md:py-8 xl:py-4 md:[&_figure]:max-w-90 xl:[&_figure]:max-w-[min(22.5rem,calc((100dvh-13.75rem)*30/65))]">
        {platform && view === "profile" && <GridSwitch />}
        {platform ? (
          <PinLayerContext.Provider value={layer}>
            <PlatformView
              platform={platform}
              view={view}
              format={format}
              caption={captionFor(platform, caption, captions)}
              media={shown}
              goesLiveAt={goesLiveAt}
              poll={poll}
              thread={thread}
              link={link}
              sound={sound}
            />
          </PinLayerContext.Provider>
        ) : (
          <p className="mx-auto max-w-60 py-24 text-center text-body-sm text-muted">
            {shown.length
              ? "Pick where it’s posted to see it on the phone."
              : "Add a photo or video, or pick Facebook, X or LinkedIn for a text post."}
          </p>
        )}
        {notes && platform && shown.length > 0 && <NotesHint drawing={canDraw} saved={onSaved} />}
        {notes?.draft && canDraw && <div className="mx-auto w-full max-w-75">{notes.composer}</div>}
      </div>

      <ul aria-label="Checks" className="flex flex-wrap justify-center gap-x-5 gap-y-2">
        {checks.map((c) => (
          <CheckItem key={c.id} check={c} />
        ))}
      </ul>
    </section>
  );
}

/** What a click on the phone does, or why it does nothing here. */
function NotesHint({ drawing, saved }: { drawing: boolean; saved: boolean }) {
  return (
    <p data-testid="notes-hint" className="text-center text-small text-muted">
      {drawing ? (
        <>
          <span className="pointer-coarse:max-md:hidden">
            Click a spot, or drag a box, to leave a note
          </span>
          <span className="hidden pointer-coarse:max-md:inline">Tap a spot to leave a note</span>
        </>
      ) : saved ? (
        "Notes go on the other views."
      ) : (
        "Save the changes to leave notes on them."
      )}
    </p>
  );
}

function CheckItem({ check }: { check: ReviewCheck }) {
  const Icon = check.ok === true ? CircleCheck : check.ok === false ? CircleAlert : CircleDashed;
  return (
    <li
      data-ok={String(check.ok)}
      className={`flex items-center gap-1.5 text-small ${check.ok === false ? "text-spark-text" : "text-muted"}`}
    >
      <Icon size={16} aria-hidden="true" className={check.ok === true ? "text-fresh" : undefined} />
      {check.label}
    </li>
  );
}
