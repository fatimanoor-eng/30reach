import { WaitCountdown } from "../../components/WaitCountdown";
import { addDays, format } from "date-fns";
import { ArrowUp, CalendarDays, Image as ImageIcon, Sparkles, Upload, X } from "lucide-react";
import {
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { ModalPresence } from "../../components/ModalPresence";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { PLATFORM_ICON, PLATFORM_NAME, type Platform } from "../../lib/platforms";
import { useClient } from "../../lib/useClient";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import {
  type BrandAsset,
  BrandError,
  useAddAsset,
  useAssetUrls,
  useBrandAssets,
} from "../brand/brand-api";
import type { CalendarCard } from "../calendar/calendar-ui";
import { useCalendarCards } from "../calendar/cards-api";
import { type ComposerSettings, inspirationFrom } from "./composer-settings";
import type { SizeId } from "./render/spec";
import { useCardVisuals } from "./studio-api";
import { type AssetRef, formatFor } from "./visual-spec";

const PLATFORMS: Platform[] = ["instagram", "tiktok", "linkedin", "facebook", "x"];
const SIZES: { id: SizeId; label: string }[] = [
  { id: "4:5", label: "4:5" },
  { id: "1:1", label: "1:1" },
  { id: "9:16", label: "9:16" },
  { id: "doc", label: "Document" },
];

const day = (iso: string) => new Date(`${iso}T12:00:00`);

/**
 * Design with Blip composer (19m / 19n / M28d): one box, three tools (Photo, Platform · size, From a card)
 * and send. Enter sends, Shift+Enter is a new line. While Blip is busy the box stays editable but can't
 * send; after Groq's per-minute limit it counts down and sends by itself (onRetry), or Cancel.
 */
export function BlipComposer({
  placeholder,
  settings,
  onSettings,
  onSend,
  busy,
  wait,
  waitTotal,
  onCancelWait,
  autoFocus = false,
  large = false,
}: {
  placeholder: string;
  settings: ComposerSettings;
  onSettings: (s: ComposerSettings) => void;
  onSend: (message: string) => void;
  busy: boolean;
  /** Seconds left before a rate-limited message is sent again; null when not waiting. */
  wait: number | null;
  /** The whole wait, for the countdown ring (3 Dec). */
  waitTotal?: number;
  onCancelWait: () => void;
  autoFocus?: boolean;
  large?: boolean;
}) {
  const [text, setText] = useState("");
  const [tool, setTool] = useState<"photo" | "size" | "card" | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const PlatformIcon = PLATFORM_ICON[settings.platform];
  // Phones (M28d): send sits beside the text, so the three tools fit on one row.
  const tabletUp = useMediaQuery(MQ_TABLET_UP);

  useEffect(() => {
    if (autoFocus) box.current?.focus();
  }, [autoFocus]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const message = text.trim();
    if (!message || busy || wait !== null) return;
    onSend(message);
    setText("");
  }
  /** Live test: paste an image (from Pinterest, a screenshot…) to use it as inspiration. */
  async function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const item = [...e.clipboardData.items].find((i) => i.type.startsWith("image/"));
    const file = item?.getAsFile();
    if (!file) return;
    e.preventDefault();
    const inspiration = await inspirationFrom(file);
    if (inspiration) {
      onSettings({ ...settings, inspiration });
      if (!text.trim()) setText("Redesign this in our brand");
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  const chipBase =
    "inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-small font-medium whitespace-nowrap md:min-h-8 md:gap-1.5 md:px-3";
  const chip = `${chipBase} bg-soft text-ink hover:bg-line/60`;
  // Selected (Platform · size): the app's selected style, ink with white words (AA).
  const choice = (on: boolean) =>
    on
      ? `${chipBase} bg-ink text-white`
      : `${chipBase} border border-line bg-surface text-ink hover:bg-soft`;
  return (
    <form
      onSubmit={submit}
      aria-label="Message Blip"
      className="rounded-card border border-line bg-surface p-3 shadow-sm md:p-4"
    >
      <label htmlFor="blip-message" className="sr-only">
        Message Blip
      </label>
      <div className="flex items-start gap-2">
        <textarea
          id="blip-message"
          ref={box}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onPaste={(e) => void onPaste(e)}
          rows={large ? 2 : 1}
          maxLength={1200}
          placeholder={placeholder}
          className="block min-w-0 flex-1 resize-none bg-transparent px-1 text-body placeholder:text-muted focus:outline-none"
        />
        {!tabletUp && (
          <button
            type="submit"
            aria-label="Send"
            disabled={!text.trim() || busy || wait !== null}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-white disabled:opacity-30 md:size-9"
          >
            <ArrowUp size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {settings.inspiration && (
        <div className="mt-2 flex items-center gap-2 px-1">
          <img
            src={settings.inspiration}
            alt="Inspiration image"
            className="size-12 rounded-control object-cover ring-1 ring-line"
          />
          <span className="text-small text-muted">
            Inspiration: Blip takes the idea in the brand’s colours and fonts; its words and logos
            aren’t copied.
          </span>
          <button
            type="button"
            aria-label="Remove the inspiration image"
            onClick={() => onSettings({ ...settings, inspiration: null })}
            className="ml-auto inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink md:size-8"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {wait !== null && (
        <p role="status" className="mt-2 flex items-center gap-3 px-1 text-small text-muted">
          <span>
            Blip needs a moment (Groq’s per-minute limit). Sending again in{" "}
            <WaitCountdown seconds={wait} total={waitTotal ?? wait} className="align-middle" />
          </span>
          <button type="button" onClick={onCancelWait} className="font-medium text-ink underline">
            Cancel
          </button>
        </p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 md:gap-2">
          <button type="button" className={chip} onClick={() => setTool("photo")}>
            <ImageIcon size={14} aria-hidden="true" />
            {settings.photo
              ? "Photo added"
              : settings.inspiration
                ? "Photo · inspiration"
                : "Photo"}
          </button>
          {settings.photo && (
            <button
              type="button"
              aria-label="Remove the photo"
              className="-ml-1 inline-flex size-11 items-center justify-center rounded-full text-muted hover:text-ink md:size-8"
              onClick={() => onSettings({ ...settings, photo: null })}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
          <button type="button" className={chip} onClick={() => setTool("size")}>
            <PlatformIcon className="size-3.5" aria-hidden="true" />
            {PLATFORM_NAME[settings.platform]} ·{" "}
            {settings.size === "doc" ? "Document" : settings.size}
          </button>
          <button type="button" className={chip} onClick={() => setTool("card")}>
            <CalendarDays size={14} aria-hidden="true" />
            {settings.card
              ? `Card · ${format(day(settings.card.date), "EEE d MMM")}`
              : "From a card"}
          </button>
          {settings.card && (
            <button
              type="button"
              aria-label="Don’t use the card"
              className="-ml-1 inline-flex size-11 items-center justify-center rounded-full text-muted hover:text-ink md:size-8"
              onClick={() => onSettings({ ...settings, card: null })}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
        {tabletUp && (
          <button
            type="submit"
            aria-label="Send"
            disabled={!text.trim() || busy || wait !== null}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-white disabled:opacity-30 md:size-9"
          >
            <ArrowUp size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      <ModalPresence open={tool === "photo"}>
        <PhotoPicker
          open={tool === "photo"}
          onClose={() => setTool(null)}
          value={settings.photo}
          onPick={(photo) => {
            onSettings({ ...settings, photo });
            setTool(null);
          }}
          onInspiration={(inspiration) => {
            onSettings({ ...settings, inspiration });
            if (!text.trim()) setText("Redesign this in our brand");
            setTool(null);
          }}
        />
      </ModalPresence>
      <ModalPresence open={tool === "size"}>
        <ResponsiveDialog
          open={tool === "size"}
          onClose={() => setTool(null)}
          title="Platform and size"
          cancelLabel="Done"
        >
          <fieldset className="mb-4">
            <legend className="mb-2 mono-label text-muted">Platform</legend>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map((p) => {
                const Icon = PLATFORM_ICON[p];
                const on = settings.platform === p;
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onSettings({ ...settings, platform: p })}
                    className={choice(on)}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    {PLATFORM_NAME[p]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 mono-label text-muted">Size</legend>
            <div className="flex flex-wrap gap-2">
              {SIZES.map((s) => {
                const on = settings.size === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onSettings({ ...settings, size: s.id })}
                    className={choice(on)}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </ResponsiveDialog>
      </ModalPresence>
      <ModalPresence open={tool === "card"}>
        <CardPicker
          open={tool === "card"}
          onClose={() => setTool(null)}
          onPick={(card) => {
            const { size } = formatFor(card.platform, card.format);
            onSettings({
              ...settings,
              card: { id: card.id, date: card.date, title: card.title },
              platform: (card.platform as Platform | null) ?? settings.platform,
              size,
            });
            if (!text.trim()) setText(`A post for “${card.title}”`);
            setTool(null);
            box.current?.focus();
          }}
        />
      </ModalPresence>
    </form>
  );
}

function PhotoPicker({
  open,
  onClose,
  value,
  onPick,
  onInspiration,
}: {
  open: boolean;
  onClose: () => void;
  value: AssetRef | null;
  onPick: (photo: AssetRef) => void;
  onInspiration: (dataUrl: string) => void;
}) {
  const client = useClient();
  const assets = useBrandAssets(client.data?.id);
  const add = useAddAsset(client.data?.id);
  const file = useRef<HTMLInputElement>(null);
  const insp = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Every brand photo and every scene Blip made (newest scenes first).
  const photos = (assets.data ?? []).filter((a) => a.kind === "photo");
  const scenes = (assets.data ?? [])
    .filter((a) => a.kind === "scene")
    .sort((x, y) => y.created_at.localeCompare(x.created_at));
  const urls = useAssetUrls([...photos, ...scenes]);

  async function upload(f: File | undefined) {
    if (!f) return;
    setProblem(null);
    try {
      const ref = await add.mutateAsync({ kind: "photo", file: f });
      if (ref) onPick(ref);
    } catch (e) {
      setProblem(
        e instanceof BrandError && e.code === "too_many_photos"
          ? "The brand already has 24 photos. Remove one on the Brand page first."
          : "Couldn’t upload that picture. Try a JPEG or PNG.",
      );
    }
  }

  const grid = (list: BrandAsset[], label: string) => (
    <ul aria-label={label} className="grid grid-cols-3 gap-2 md:grid-cols-4">
      {list.map((p, i) => {
        const on = value?.path === p.path;
        return (
          <li key={p.id}>
            <button
              type="button"
              aria-pressed={on}
              aria-label={p.alt || `${label} ${i + 1}`}
              onClick={() => onPick({ bucket: p.bucket, path: p.path })}
              className={`block aspect-square w-full overflow-hidden rounded-control bg-soft ${on ? "ring-2 ring-ink" : "ring-1 ring-line"}`}
            >
              {urls.data?.get(p.path) && (
                <img src={urls.data.get(p.path)} alt="" className="h-full w-full object-cover" />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title="Add a photo"
      description="A brand photo, a scene Blip made, or one from your computer."
    >
      <div className="flex max-h-[55dvh] flex-col gap-4 overflow-y-auto pr-1">
        {assets.isPending ? (
          <p aria-busy="true" className="text-body-sm text-muted">
            Loading the photos…
          </p>
        ) : (
          <>
            <section aria-labelledby="pick-photos">
              <h3 id="pick-photos" className="mb-2 mono-label text-muted">
                Brand photos · {photos.length}
              </h3>
              {photos.length ? (
                grid(photos, "Brand photo")
              ) : (
                <p className="text-body-sm text-muted">No brand photos yet.</p>
              )}
            </section>
            {scenes.length > 0 && (
              <section aria-labelledby="pick-scenes">
                <h3 id="pick-scenes" className="mb-2 mono-label text-muted">
                  Scenes · {scenes.length}
                </h3>
                {grid(scenes, "Scene")}
              </section>
            )}
          </>
        )}
      </div>
      <div className="mt-4 flex flex-col items-start gap-2">
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => file.current?.click()}
          disabled={add.isPending}
          className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line bg-surface px-4 text-body-sm font-medium hover:bg-soft disabled:opacity-40 md:min-h-10"
        >
          <Upload size={16} aria-hidden="true" />
          {add.isPending ? "Uploading…" : "Upload from computer"}
        </button>
        {problem && (
          <p role="alert" className="text-small text-spark-text">
            {problem}
          </p>
        )}
      </div>
      <section aria-labelledby="pick-inspiration" className="mt-5 border-t border-line pt-4">
        <h3 id="pick-inspiration" className="mb-1 mono-label text-muted">
          Inspiration
        </h3>
        <p className="mb-2 text-small text-muted">
          A post you like (a screenshot, Pinterest…). Blip redesigns the idea in the brand; it isn’t
          saved, and its words and logos aren’t copied. You can also paste one into the message box.
        </p>
        <input
          ref={insp}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            const url = f ? await inspirationFrom(f) : null;
            if (url) onInspiration(url);
            else if (f) setProblem("Couldn’t read that image. Try a JPEG or PNG.");
          }}
        />
        <button
          type="button"
          onClick={() => insp.current?.click()}
          className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line bg-surface px-4 text-body-sm font-medium hover:bg-soft md:min-h-10"
        >
          <Sparkles size={16} aria-hidden="true" />
          Choose an inspiration image
        </button>
      </section>
    </ResponsiveDialog>
  );
}

function CardPicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (card: CalendarCard) => void;
}) {
  const client = useClient();
  const today = format(new Date(), "yyyy-MM-dd");
  const until = format(addDays(new Date(), 30), "yyyy-MM-dd");
  const cards = useCalendarCards(today, until);
  const list = (cards.data ?? []).filter((c) => c.status !== "idea");
  const visuals = useCardVisuals(
    client.data?.id,
    list.map((c) => c.id),
  );
  const free = list.filter((c) => !visuals.data?.has(c.id));
  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title="Start from a card"
      description="Calendar cards in the next 30 days without a visual."
    >
      {cards.isPending ? (
        <p aria-busy="true" className="text-body-sm text-muted">
          Loading the calendar…
        </p>
      ) : free.length ? (
        <ul className="flex flex-col">
          {free.slice(0, 20).map((c) => (
            <li key={c.id} className="border-t border-line first:border-t-0">
              <button
                type="button"
                onClick={() => onPick(c)}
                className="flex min-h-12 w-full items-center gap-3 py-2 text-left hover:bg-soft"
              >
                <span className="w-20 shrink-0 mono-label text-muted">
                  {format(day(c.date), "EEE d MMM")}
                </span>
                <span className="min-w-0 flex-1 truncate text-body-sm">{c.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-muted">Every card in the next 30 days has a visual.</p>
      )}
    </ResponsiveDialog>
  );
}
