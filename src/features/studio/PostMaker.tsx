import { format } from "date-fns";
import { ChevronLeft, Download, Plus } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useId, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { LoadError } from "../../components/LoadError";
import { ModalPresence } from "../../components/ModalPresence";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { formatCompact } from "../../lib/format";
import { useClient, useClientPath } from "../../lib/useClient";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { useAssetUrls, useBrandAssets, type BrandAsset } from "../brand/brand-api";
import { type CalendarCard } from "../calendar/calendar-ui";
import { useCalendarCard } from "../calendar/cards-api";
import { CardComments } from "../comments/CardComments";
import { AttachDialog } from "./AttachDialog";
import { canvasChecks } from "./blip-logic";
import { layoutVisual } from "./render/layout";
import {
  ApproveButton,
  ChecksList,
  MarkPostedButton,
  ReviewNote,
  SendForReviewButton,
  StatusPill,
} from "./StudioReview";
import { useChecksRows, useReview } from "./use-review";
import { DownloadDialog } from "./DownloadDialog";
import { FeedPreview } from "./FeedPreview";
import { MakeVersionsLink, VersionOfLine, VersionsCard } from "./PostVersions";
import { useVersionFamily } from "./versions-api";
import { ReviewScreen } from "./ReviewScreen";
import { BackLink } from "../../components/BackLink";
import type { Back } from "../../lib/back-nav";
import {
  addSlide,
  applyOption,
  isPicked,
  MAX_SLIDES,
  moveSlide,
  postKind,
  removeSlide,
  setPhoto,
  setStyle,
  slidesLabel,
  updateSlide,
} from "./maker-logic";
import { canvasMeasure } from "./render/measure";
import { type SizeId, type StyleId } from "./render/spec";
import { VisualSvg } from "./render/VisualSvg";
import { useAttachVisual, useSpecUrls, useVisual, type VisualRow } from "./studio-api";
import { type SaveState, useAutoSave } from "./useAutoSave";
import { VersionsDrawer } from "./VersionsDrawer";
import { VisualThumb } from "./VisualThumb";
import { altText, buildOptions, hasSlides, toVisual, type VisualSpec } from "./visual-spec";

const M = canvasMeasure;
const day = (iso: string) => new Date(`${iso}T12:00:00`);
const STYLE_OPTIONS: { value: StyleId; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "brand", label: "Brand" },
];

/** /studio/:visualId: the post maker (19b; M28a–c on phones). */
export function PostMaker() {
  const { visualId } = useParams();
  const visual = useVisual(visualId);
  const navigate = useNavigate();
  const path = useClientPath();

  if (visual.isError)
    return (
      <>
        <PageHeader title="Studio" crumbs={["Studio"]} />
        <LoadError title="Couldn’t load the post" onRetry={() => void visual.refetch()} />
      </>
    );
  if (visual.isPending)
    return (
      <>
        <PageHeader title="Studio" crumbs={["Studio"]} />
        <div aria-busy="true" aria-label="Loading the post" className="grid gap-4 xl:grid-cols-3">
          <SkeletonCard className="h-72" />
          <SkeletonCard className="h-96" />
          <SkeletonCard className="h-72" />
        </div>
      </>
    );
  if (!visual.data)
    return (
      <>
        <PageHeader title="Studio" crumbs={["Studio"]} />
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-card border border-line bg-surface px-6 py-12 text-center"
        >
          <p className="text-body">This post was deleted, or the link is wrong.</p>
          <Button variant="secondary" onClick={() => navigate(path("/studio"))}>
            Back to Studio
          </Button>
        </div>
      </>
    );
  return <Maker key={visual.data.id} row={visual.data} />;
}

function Maker({ row }: { row: VisualRow }) {
  const client = useClient();
  const clientId = client.data?.id;
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const navigate = useNavigate();
  const path = useClientPath();
  const toast = useToast();
  const draft = useAutoSave(row);
  // Live test (2 Dec): opened with "Edit by hand" from a Blip chat → "Back to chat" (Blip then carries on
  // from the hand-edited version: the chat reloads the post).
  const [params] = useSearchParams();
  const fromChat = params.get("chat");
  // A comment notification (?comment=): the comment is marked; on phones it opens on the Check step.
  const highlight = params.get("comment");
  const chatPath =
    fromChat && /^[0-9a-f-]{36}$/i.test(fromChat) ? path(`/studio/chat/${fromChat}`) : null;
  // Where the back link goes without a page to return to (a link from outside, a reload): the chat it was
  // edited from (?chat=), else Studio.
  const backFallback: Back = chatPath
    ? { label: "Chat", to: chatPath }
    : { label: "Studio", to: path("/studio") };

  // S4: a posted post is locked (the record of what went out): nothing changes; Make a copy to edit.
  const review = useReview(row);
  const locked = review.locked;
  const edit: typeof draft.edit = (next) => {
    if (!locked) draft.edit(next);
  };
  const commit: typeof draft.commit = (...args) => {
    if (!locked) draft.commit(...args);
  };
  const spec = draft.spec;
  const [slide, setSlide] = useState(0);
  const at = Math.min(slide, spec.slides.length - 1);
  const [shuffle, setShuffle] = useState<{ turn: number; avoid?: VisualSpec["shown"] }>({
    turn: 0,
  });
  const [versionsOpen, setVersionsOpen] = useState(false);
  // 19c: "Post | In the feed" above the canvas (the author sees what reviewers see).
  const [view, setView] = useState<"post" | "feed">("post");
  // S6: versions for other platforms (an original lists them; a version links to its original).
  const family = useVersionFamily(row, spec);
  const [pickCard, setPickCard] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  // Phones: an approved or posted post (or a comment link) opens on the Check step, where its actions are.
  const [pickedStep, setStep] = useState<1 | 2 | 3 | null>(null);
  const step: 1 | 2 | 3 =
    pickedStep ?? (highlight || row.status === "approved" || row.status === "posted" ? 3 : 1);

  const assets = useBrandAssets(clientId);
  const photos = (assets.data ?? []).filter((a) => a.kind === "photo").slice(0, 8);
  const photoUrls = useAssetUrls(photos);
  const urls = useSpecUrls([spec]);
  const card = useCalendarCard(row.card_id ?? row.origin_card_id);
  const attach = useAttachVisual(row.id);
  // S3 checks (19b): the code checks on the words as they are now; the AI checks on the saved post.
  const code = useMemo(
    () =>
      canvasChecks(
        spec,
        spec.slides.map((_, i) => layoutVisual(toVisual(spec, i), canvasMeasure)),
      ),
    [spec],
  );
  const checks = useChecksRows(row, {
    brand: client.data?.short_name?.trim() || client.data?.name || "the brand",
    caption: card.data?.caption,
    captionReady: !(row.card_id ?? row.origin_card_id) || !card.isPending,
    code,
    spec,
  });
  const checksBlock = (
    <div className="flex flex-col gap-3">
      <h2 className="ui-label text-muted">Checks</h2>
      <ChecksList rows={checks.rows} onRetry={checks.retry} />
    </div>
  );

  const firstPhoto = photos[0] ? { bucket: photos[0].bucket, path: photos[0].path } : null;
  const options = spec.text
    ? buildOptions(
        spec.text,
        { size: spec.size, format: row.format, brand: spec.brand, photo: firstPhoto },
        shuffle,
      )
    : [];

  const meta = [
    postKind(row.platform, row.format),
    card.data ? format(day(card.data.date), "EEE d MMM") : null,
    row.origin_card_id ? "from the calendar" : row.idea_id ? "from an idea" : "blank",
  ]
    .filter(Boolean)
    .join(" · ");

  function pick(option: VisualSpec, i: number) {
    commit(
      { ...applyOption(spec, option, M), shown: option.shown },
      "option",
      `picked option ${i + 1}`,
    );
    setSlide(0);
  }

  function attached(c: Pick<CalendarCard, "id" | "date">) {
    toast.show({
      title: `Visual attached to ${format(day(c.date), "EEE d MMM")}`,
      pose: "success",
      action: {
        label: "Open card",
        onClick: () => navigate(path(`/calendar?date=${c.date}&card=${c.id}`)),
      },
    });
  }

  async function attachTo(c: Pick<CalendarCard, "id" | "date">) {
    try {
      await attach.mutateAsync(c.id);
      setPickCard(false);
      attached(c);
    } catch (e) {
      if (e instanceof Error && e.message === "card_taken") setPickCard(true);
      toast.show({
        title:
          e instanceof Error && e.message === "card_taken"
            ? "That card already has a visual. Pick another card."
            : "Couldn’t attach the visual. Try again.",
        pose: "error",
      });
    }
  }

  function onAttach() {
    // Made from a card that's still free: attach straight to it; otherwise pick a card.
    if (row.origin_card_id && card.data && !row.card_id) void attachTo(card.data);
    else setPickCard(true);
  }

  const attachButton =
    row.card_id && card.data ? (
      <Link
        to={path(`/calendar?date=${card.data.date}&card=${card.data.id}`)}
        className="inline-flex min-h-11 items-center justify-center rounded-control border border-line bg-surface px-4 text-body-sm font-medium hover:bg-soft md:min-h-10"
      >
        Open card
      </Link>
    ) : (
      <Button onClick={onAttach} disabled={attach.isPending} fullWidth={!tabletUp}>
        {attach.isPending ? "Attaching…" : "Attach to card"}
      </Button>
    );

  // 19g: next to Attach to card (the latest edits, not the last saved version).
  const downloadButton = (
    <Button
      variant={review.approved || locked ? "primary" : "secondary"}
      onClick={() => setDownloadOpen(true)}
      fullWidth={!tabletUp}
      icon={tabletUp ? undefined : <Download size={16} aria-hidden="true" />}
    >
      Download
    </Button>
  );

  // 19k: approved → Mark as posted + Download; posted → Download (Make a copy is on the note). Before that:
  // Send for review + Attach to card, and Approve for the person asked.
  const reviewActions =
    review.approved || locked ? (
      <>
        {review.approved && <MarkPostedButton row={row} fullWidth={!tabletUp} />}
        {downloadButton}
      </>
    ) : (
      <>
        {review.askedMe && <ApproveButton row={row} fullWidth={!tabletUp} />}
        {/* 19j: Download · Send for review · Attach to card; M28c: Attach, Send for review, Download.
            Review flow: whoever asked for changes never sends it back (canSend). */}
        {tabletUp ? (
          <>
            {downloadButton}
            {review.canSend && <SendForReviewButton row={row} placement="below" />}
            {attachButton}
          </>
        ) : (
          <>
            {attachButton}
            {review.canSend && <SendForReviewButton row={row} fullWidth />}
            {downloadButton}
          </>
        )}
      </>
    );

  const modals = (
    <>
      <ModalPresence open={downloadOpen}>
        <DownloadDialog
          open={downloadOpen}
          onClose={() => setDownloadOpen(false)}
          row={{ ...row, spec }}
        />
      </ModalPresence>
      <ModalPresence open={versionsOpen}>
        <VersionsDrawer
          open={versionsOpen}
          onClose={() => setVersionsOpen(false)}
          visualId={row.id}
          onRestore={(old, when) => {
            commit(old, "restore", `restored ${format(when, "HH:mm")}`);
            setVersionsOpen(false);
            setSlide(0);
          }}
        />
      </ModalPresence>
      <ModalPresence open={pickCard}>
        <AttachDialog
          open={pickCard}
          onClose={() => setPickCard(false)}
          busy={attach.isPending}
          onPick={(c) => void attachTo(c)}
        />
      </ModalPresence>
    </>
  );

  // Review flow (3 Dec): the person asked gets the review screen instead of the editor.
  if (review.reviewer)
    return (
      <ReviewScreen
        row={row}
        spec={spec}
        meta={meta}
        caption={card.data?.caption}
        checks={checksBlock}
        highlight={highlight}
        onDownload={() => setDownloadOpen(true)}
        modals={modals}
      />
    );

  // Comments on the post (review flow): the same thread the reviewer sees.
  const commentsCard = (
    <section
      aria-labelledby="maker-comments"
      className="rounded-card border border-line bg-surface p-5"
    >
      <h2 id="maker-comments" className="mb-4 ui-label">
        Comments
      </h2>
      <CardComments
        visualId={row.id}
        highlight={highlight}
        variant={tabletUp ? "panel" : "sheet"}
      />
    </section>
  );

  const why = <WhyCard why={row.why} />;
  const optionsCard = options.length > 0 && (
    <section
      aria-labelledby="maker-options"
      className="rounded-card border border-line bg-surface p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="maker-options" className="ui-label">
          {options.length} options
        </h2>
        <Button
          variant="text"
          className="px-2 text-ink"
          onClick={() => setShuffle((s) => ({ turn: s.turn + 1, avoid: options[0]?.shown }))}
        >
          Shuffle
        </Button>
      </div>
      <ul className="grid grid-cols-2 gap-3">
        {options.map((o, i) => {
          const on = isPicked(spec, o);
          return (
            <li key={`${o.slides[0].layout}-${o.style}-${i}`}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={`Option ${i + 1}: ${o.slides[0].headline}`}
                onClick={() => pick(o, i)}
                className={`block w-full rounded-tile p-1 ${on ? "ring-2 ring-ink" : "ring-1 ring-line hover:ring-ink/40"}`}
              >
                <VisualThumb spec={o} className="rounded-md" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );

  const preview = (
    <VisualSvg
      visual={toVisual(spec, at, urls.data)}
      className="mx-auto w-full max-w-100 rounded-tile shadow-sm"
    />
  );

  // 19c: the post in its platform's feed, with the card's caption (what reviewers see).
  const feed = (
    <FeedPreview
      spec={spec}
      caption={card.data?.caption}
      platform={row.platform ?? card.data?.platform}
      format={row.format}
    />
  );
  const viewToggle = (
    <SegmentedControl<"post" | "feed">
      label="Show"
      value={view}
      onChange={setView}
      options={[
        { value: "post", label: "Post" },
        { value: "feed", label: "In the feed" },
      ]}
    />
  );
  // S6: an original lists its versions; a version links to its original. Not while it's locked (posted).
  const versionsCard = family.original && !family.isVersion && (
    <VersionsCard original={family.original} versions={family.versions} />
  );
  const makeVersions = !locked && (
    <MakeVersionsLink original={family.original} versions={family.versions} />
  );

  // ─────────────────────────────── phones: 3 steps (M28a–c)
  if (!tabletUp)
    return (
      <>
        <div className="mb-3 flex items-center justify-between">
          {step > 1 ? (
            // Phones (M28): Back steps back through the maker's steps first.
            <button
              type="button"
              onClick={() => setStep((step - 1) as 1 | 2)}
              className="-ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-body-sm text-muted"
            >
              <ChevronLeft size={16} aria-hidden="true" />
              Back
            </button>
          ) : (
            <BackLink fallback={backFallback} />
          )}
          <button
            type="button"
            onClick={() => setVersionsOpen(true)}
            className="min-h-11 text-body-sm text-muted"
          >
            History
          </button>
        </div>
        <h1 className="text-title">{row.title}</h1>
        {family.isVersion && <VersionOfLine original={family.original} />}
        <p className="mt-1 ui-label text-muted">
          {meta} ·{" "}
          <SaveText
            state={draft.state}
            savedAt={draft.savedAt}
            fresh={draft.fresh}
            onRetry={draft.retry}
          />
        </p>
        <div className="mt-4 mb-4 flex items-center gap-2">
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              aria-hidden="true"
              className={`h-1 w-8 rounded-full ${n <= step ? "bg-ink" : "bg-line"}`}
            />
          ))}
          <span className="ml-auto mono-label">Step {step} of 3</span>
        </div>
        {/* Review flow: what the reviewer said stays in view while the author edits. */}
        {row.status === "changes_requested" && <ReviewNote row={row} className="mb-4" />}

        {step === 1 && (
          <div className="flex flex-col gap-4">
            {why}
            {optionsCard}
            <Button fullWidth onClick={() => setStep(2)}>
              Use this one
            </Button>
          </div>
        )}
        {step === 2 && (
          <div className="flex flex-col gap-4">
            <div className="flex justify-center">{viewToggle}</div>
            {view === "feed" ? feed : <div className="mx-auto w-full max-w-65">{preview}</div>}
            {view === "post" && spec.slides.length > 1 && (
              <div className="flex justify-center gap-1" role="group" aria-label="Slides">
                {spec.slides.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-label={`Slide ${i + 1}`}
                    aria-current={i === at || undefined}
                    onClick={() => setSlide(i)}
                    className="inline-flex size-11 items-center justify-center"
                  >
                    <span className={`size-2 rounded-full ${i === at ? "bg-ink" : "bg-line"}`} />
                  </button>
                ))}
              </div>
            )}
            <SlideFields
              spec={spec}
              at={at}
              onChange={edit}
              short
              more={
                <MoreOptions
                  spec={spec}
                  at={at}
                  photos={photos}
                  urls={photoUrls.data}
                  onChange={edit}
                />
              }
            />
            <Button fullWidth onClick={() => setStep(3)}>
              Next: check
            </Button>
          </div>
        )}
        {step === 3 && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-4 rounded-card border border-line bg-surface p-3">
              <VisualThumb spec={spec} className="w-20 shrink-0 rounded-md" />
              <span className="min-w-0">
                <span className="block ui-label">
                  {slidesLabel(row.format, spec.slides.length)}
                </span>
                <span className="block text-body">{row.title}</span>
                <span className="mt-1 block">
                  <StatusPill row={row} />
                </span>
              </span>
            </div>
            {row.status !== "changes_requested" && <ReviewNote row={row} />}
            <div className="rounded-card border border-line bg-surface p-4">{checksBlock}</div>
            {reviewActions}
            {versionsCard}
            {makeVersions && <div className="flex justify-center">{makeVersions}</div>}
            {commentsCard}
          </div>
        )}
        {modals}
      </>
    );

  // ─────────────────────────────── tablet and desktop (19b)
  return (
    <>
      {/* 4 Dec: "‹ Posts", "‹ Chat", "‹ Calendar"…: where it was opened from (same filter and scroll). */}
      <BackLink fallback={backFallback} className="mb-2" />
      <PageHeader
        title={row.title}
        crumbs={["Studio"]}
        subline={
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-muted">
            {family.isVersion && (
              <>
                <VersionOfLine original={family.original} />
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{meta}</span>
            <StatusPill
              row={row}
              extra={
                review.approved || locked ? null : (
                  <>
                    {" · "}
                    <SaveText
                      state={draft.state}
                      savedAt={draft.savedAt}
                      fresh={draft.fresh}
                      onRetry={draft.retry}
                    />
                  </>
                )
              }
            />
          </p>
        }
        actions={
          <div className="flex items-center gap-2">
            <Button variant="text" onClick={() => setVersionsOpen(true)}>
              History
            </Button>
            {reviewActions}
          </div>
        }
      />
      <ReviewNote row={row} className="mb-4" />
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-[280px_minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-4 md:order-2 xl:order-1">
          {why}
          {optionsCard}
          {versionsCard}
        </div>

        <section
          aria-label="Preview"
          className="rounded-card bg-soft p-4 md:order-1 md:col-span-2 md:p-6 xl:order-2 xl:col-span-1"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {viewToggle}
            <SegmentedControl<SizeId>
              label="Size"
              value={spec.size}
              onChange={(size) => edit({ ...spec, size })}
              options={[
                { value: "4:5", label: "4:5" },
                { value: "1:1", label: "1:1" },
                { value: "9:16", label: "9:16" },
                // S6: the wide size, for X.
                ...(row.platform === "x" || spec.size === "16:9"
                  ? [{ value: "16:9" as const, label: "16:9" }]
                  : []),
                ...(row.format === "document" ? [{ value: "doc" as const, label: "Doc" }] : []),
              ]}
            />
          </div>
          {view === "feed" ? feed : preview}
          {view === "post" && hasSlides(row.format) && (
            <SlideStrip
              spec={spec}
              at={at}
              onSelect={setSlide}
              onMove={(i, dir) => {
                edit(moveSlide(spec, i, dir, M));
                setSlide(i + dir);
              }}
              onAdd={() => {
                edit(addSlide(spec, M));
                setSlide(spec.slides.length);
              }}
            />
          )}
          {/* 19l: under the canvas. */}
          {makeVersions && <div className="mt-4 flex justify-center">{makeVersions}</div>}
        </section>

        <section
          aria-label={`Slide ${at + 1} of ${spec.slides.length}`}
          className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 md:order-3 xl:sticky xl:top-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="mono-label">
              Slide {at + 1} of {spec.slides.length}
            </h2>
            {spec.slides.length > 1 && (
              <Button
                variant="text"
                className="px-2"
                onClick={() => {
                  edit(removeSlide(spec, at, M));
                  setSlide(Math.max(0, at - 1));
                }}
              >
                Remove slide
              </Button>
            )}
          </div>
          <fieldset disabled={locked} className="flex flex-col gap-5 disabled:opacity-60">
            <SlideFields spec={spec} at={at} onChange={edit} />
            <StyleField spec={spec} onChange={edit} />
            <PhotoField spec={spec} at={at} photos={photos} urls={photoUrls.data} onChange={edit} />
            <AltField spec={spec} at={at} onChange={edit} />
          </fieldset>
          <div className="border-t border-line pt-5">{checksBlock}</div>
        </section>
      </div>
      <div className="mt-4">{commentsCard}</div>
      {modals}
    </>
  );
}

function SaveText({
  state,
  savedAt,
  fresh,
  onRetry,
}: {
  state: SaveState;
  savedAt: Date;
  fresh: boolean;
  onRetry: () => void;
}) {
  if (state === "saving") return <span aria-live="polite">saving…</span>;
  if (state === "error")
    return (
      <span role="alert">
        couldn’t save ·{" "}
        <button type="button" onClick={onRetry} className="underline">
          Try again
        </button>
      </span>
    );
  return <span aria-live="polite">saved {fresh ? "just now" : format(savedAt, "HH:mm")}</span>;
}

function WhyCard({ why }: { why: VisualRow["why"] }) {
  if (!why) return null;
  const s = why.source;
  return (
    <section aria-labelledby="maker-why" className="rounded-card border border-line bg-surface p-5">
      <h2 id="maker-why" className="mb-3 flex items-center gap-2 ui-label">
        <BlipIdle still className="h-auto w-6" /> Why this post
      </h2>
      <p className="text-body">{why.text}</p>
      {s && (
        <div className="mt-3 flex items-center gap-3 rounded-tile bg-soft/60 p-2.5">
          <span aria-hidden="true" className="size-7 shrink-0 rounded-md bg-ink/80" />
          <span className="min-w-0">
            <span className="block text-body-sm">
              {s.brand}
              {s.date ? ` · ${format(new Date(s.date), "d MMM")}` : ""}
            </span>
            <span className="block ui-label text-muted">
              {[s.format, s.likes != null ? `${formatCompact(s.likes)} likes` : null]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        </div>
      )}
      {why.pillar && (
        <p className="mt-3 ui-label text-muted">
          Pillar <span className="text-ink">{why.pillar}</span>
        </p>
      )}
    </section>
  );
}

/**
 * The carousel's slides. Arrow keys move between slides; Alt + ← / → moves the slide itself (19b: "drag or
 * keyboard to reorder"; drag comes later).
 */
function SlideStrip({
  spec,
  at,
  onSelect,
  onMove,
  onAdd,
}: {
  spec: VisualSpec;
  at: number;
  onSelect: (i: number) => void;
  onMove: (i: number, dir: -1 | 1) => void;
  onAdd: () => void;
}) {
  const hint = useId();
  function onKey(e: KeyboardEvent, i: number) {
    const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    const j = i + dir;
    if (j < 0 || j >= spec.slides.length) return;
    if (e.altKey) onMove(i, dir);
    else onSelect(j);
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(`[data-slide="${j}"]`)?.focus(),
    );
  }
  return (
    <div className="mt-5">
      <ol className="flex gap-3 overflow-x-auto pb-2" aria-describedby={hint}>
        {spec.slides.map((_, i) => (
          <li key={i} className="flex w-16 shrink-0 flex-col items-center gap-1">
            <button
              type="button"
              data-slide={i}
              aria-label={`Slide ${i + 1}`}
              aria-current={i === at || undefined}
              onClick={() => onSelect(i)}
              onKeyDown={(e) => onKey(e, i)}
              className={`block w-full rounded-md p-0.5 ${i === at ? "ring-2 ring-ink" : "ring-1 ring-line"}`}
            >
              <VisualThumb spec={spec} slide={i} className="rounded-sm" />
            </button>
            <span className="mono-label text-muted">{i + 1}</span>
          </li>
        ))}
        {spec.slides.length < MAX_SLIDES && (
          <li className="w-16 shrink-0">
            <button
              type="button"
              aria-label="Add a slide"
              onClick={onAdd}
              className="flex aspect-[4/5] w-full items-center justify-center rounded-md border border-dashed border-line-dash text-muted hover:bg-surface"
            >
              <Plus size={16} aria-hidden="true" />
            </button>
          </li>
        )}
      </ol>
      <p id={hint} className="text-small text-muted">
        Alt + ← / → moves the selected slide.
      </p>
    </div>
  );
}

function Labelled({
  label,
  action,
  children,
}: {
  label: string;
  action?: ReactNode;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <label htmlFor={id} className="block ui-label text-muted">
          {label}
        </label>
        {action}
      </div>
      {children(id)}
    </div>
  );
}

const fieldClass =
  "w-full rounded-control border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-ink";

function SlideFields({
  spec,
  at,
  onChange,
  short = false,
  more,
}: {
  spec: VisualSpec;
  at: number;
  onChange: (s: VisualSpec) => void;
  /** Phones (M28b): headline and alt text; the rest behind "More options". */
  short?: boolean;
  more?: ReactNode;
}) {
  const s = spec.slides[at];
  return (
    <>
      <Labelled label={short ? `Headline · slide ${at + 1}` : "Headline"}>
        {(id) => (
          <textarea
            id={id}
            rows={1}
            maxLength={140}
            value={s.headline}
            onChange={(e) => onChange(updateSlide(spec, at, { headline: e.target.value }, M))}
            className={`[field-sizing:content] min-h-11 resize-none ${fieldClass}`}
          />
        )}
      </Labelled>
      {!short && (
        <Labelled label="Small text">
          {(id) => (
            <input
              id={id}
              maxLength={80}
              value={s.small ?? ""}
              onChange={(e) => onChange(updateSlide(spec, at, { small: e.target.value }, M))}
              className={`min-h-11 ${fieldClass}`}
            />
          )}
        </Labelled>
      )}
      {s.layout === "quote" && (
        // Myth / fact (2 Dec): the answer under the myth; empty = a plain quote.
        <Labelled label="Fact (optional)">
          {(id) => (
            <textarea
              id={id}
              rows={2}
              maxLength={160}
              value={s.fact ?? ""}
              onChange={(e) =>
                onChange(updateSlide(spec, at, { fact: e.target.value || undefined }, M))
              }
              className={`[field-sizing:content] min-h-11 resize-none ${fieldClass}`}
            />
          )}
        </Labelled>
      )}
      {short && <AltField spec={spec} at={at} onChange={onChange} />}
      {more}
    </>
  );
}

function StyleField({ spec, onChange }: { spec: VisualSpec; onChange: (s: VisualSpec) => void }) {
  return (
    <div>
      <span className="mb-2 block ui-label text-muted">Style</span>
      <SegmentedControl<StyleId>
        label="Style"
        value={spec.style}
        onChange={(style) => onChange(setStyle(spec, style, M))}
        options={STYLE_OPTIONS}
      />
    </div>
  );
}

function PhotoField({
  spec,
  at,
  photos,
  urls,
  onChange,
}: {
  spec: VisualSpec;
  at: number;
  photos: BrandAsset[];
  urls?: Map<string, string>;
  onChange: (s: VisualSpec) => void;
}) {
  const current = spec.slides[at]?.photo?.path ?? null;
  return (
    <div role="radiogroup" aria-label="Photo">
      <span className="mb-2 block ui-label text-muted">Photo</span>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          role="radio"
          aria-checked={!current}
          onClick={() => onChange(setPhoto(spec, at, null, M))}
          className={`size-12 rounded-md text-small ${!current ? "border-2 border-ink" : "border border-line"}`}
        >
          None
        </button>
        {photos.map((p, i) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={current === p.path}
            aria-label={p.alt || `Brand photo ${i + 1}`}
            onClick={() => onChange(setPhoto(spec, at, { bucket: p.bucket, path: p.path }, M))}
            className={`size-12 overflow-hidden rounded-md bg-soft ${current === p.path ? "ring-2 ring-ink ring-offset-2" : ""}`}
          >
            {urls?.get(p.path) && (
              <img src={urls.get(p.path)} alt="" className="size-full object-cover" />
            )}
          </button>
        ))}
      </div>
      {!photos.length && (
        <p className="mt-2 text-small text-muted">Add photos on the Brand page to use them here.</p>
      )}
    </div>
  );
}

function AltField({
  spec,
  at,
  onChange,
}: {
  spec: VisualSpec;
  at: number;
  onChange: (s: VisualSpec) => void;
}) {
  const s = spec.slides[at];
  return (
    <Labelled
      label="Alt text · for screen readers"
      action={
        <Button
          variant="text"
          className="min-h-8 px-1 md:min-h-8"
          onClick={() => onChange(updateSlide(spec, at, { alt: altText(spec, at, M) }, M))}
        >
          Rewrite
        </Button>
      }
    >
      {(id) => (
        <textarea
          id={id}
          rows={3}
          maxLength={250}
          value={s.alt}
          onChange={(e) => onChange(updateSlide(spec, at, { alt: e.target.value }, M))}
          className={`[field-sizing:content] min-h-20 resize-none ${fieldClass}`}
        />
      )}
    </Labelled>
  );
}

/** Phones (M28b): style, photo and small text in a bottom sheet behind "More options". */
function MoreOptions({
  spec,
  at,
  photos,
  urls,
  onChange,
}: {
  spec: VisualSpec;
  at: number;
  photos: BrandAsset[];
  urls?: Map<string, string>;
  onChange: (s: VisualSpec) => void;
}) {
  const [open, setOpen] = useState(false);
  const s = spec.slides[at];
  return (
    <>
      <Button variant="secondary" fullWidth onClick={() => setOpen(true)}>
        More options
      </Button>
      <ModalPresence open={open}>
        <BottomSheet
          open={open}
          onClose={() => setOpen(false)}
          title={`Slide ${at + 1}`}
          cancelLabel="Done"
        >
          <div className="flex flex-col gap-5">
            <Labelled label="Small text">
              {(id) => (
                <input
                  id={id}
                  maxLength={80}
                  value={s.small ?? ""}
                  onChange={(e) => onChange(updateSlide(spec, at, { small: e.target.value }, M))}
                  className={`min-h-11 ${fieldClass}`}
                />
              )}
            </Labelled>
            <StyleField spec={spec} onChange={onChange} />
            <PhotoField spec={spec} at={at} photos={photos} urls={urls} onChange={onChange} />
          </div>
        </BottomSheet>
      </ModalPresence>
    </>
  );
}
