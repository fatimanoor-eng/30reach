// Review v2, Round B1 (14 Dec 2026, Figma 24c): the panel under the Versions list for the version being edited.
// "Instagram uses: Main media / Its own media" with the media (the main media is shared by every version that uses
// it; its own starts as a copy), then its format, its own caption ("Edit for this platform"), the poll / thread / link
// fields its format needs, and "Turn off Instagram".
// Polish round (16 Dec 2026): "Its own media" starts empty, with "Copy main media"; TikTok has an optional Sound line.
import { Copy, PenLine } from "lucide-react";
import { Button } from "../../components/Button";
import { SegmentedControl } from "../../components/SegmentedControl";
import { FormatFields } from "./FormatFields";
import { MediaPicker } from "./MediaPicker";
import { FormatSelect } from "./PlatformChips";
import { hasCaption, platformBlocked } from "./review-formats";
import {
  CAPTION_LIMIT,
  charCount,
  REVIEW_PLATFORM_NAME,
  type ReviewPlatform,
} from "./review-rules";
import type { Composer } from "./use-composer";

type Source = "main" | "own";

export function VersionPanel({
  composer,
  platform,
  urls,
  onError,
}: {
  composer: Composer;
  platform: ReviewPlatform;
  urls: Map<string, string> | undefined;
  onError: (messages: string[]) => void;
}) {
  const { state } = composer;
  const name = REVIEW_PLATFORM_NAME[platform];
  const own = state.own[platform];
  const items = composer.itemsFor(platform);
  const format = composer.formats[platform] ?? null;
  const blocked = platformBlocked(platform, items);
  // "Copy main media": while its own media doesn't have every main file yet.
  const canCopy = !!own && state.items.some((i) => !i.error && !own.some((m) => m.path === i.path));
  return (
    <section
      aria-label={`${name} version`}
      className="flex flex-col gap-5 rounded-card bg-soft p-3 md:p-4"
    >
      <div>
        <p id="version-source" className="mb-2 text-body-sm font-medium">
          {name} uses
        </p>
        <SegmentedControl<Source>
          label={`${name} uses`}
          value={own ? "own" : "main"}
          onChange={(v) => composer.setOwnMedia(platform, v === "own")}
          fullWidth
          options={[
            { value: "main", label: "Main media" },
            { value: "own", label: "Its own media" },
          ]}
        />
      </div>

      <MediaPicker
        composer={composer}
        items={own ?? state.items}
        target={own ? { own: platform } : "main"}
        label={own ? `${name}’s own media` : "Main media"}
        urls={urls}
        onError={onError}
      />
      {own && (
        <div className="-mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          {own.length === 0 && (
            <p className="text-small text-muted">
              Empty: add {name}’s own photos or video, or copy the main media to start from.
            </p>
          )}
          {canCopy && (
            <Button
              variant="text"
              icon={<Copy size={14} aria-hidden="true" />}
              onClick={() => composer.copyMainMedia(platform)}
            >
              Copy main media
            </Button>
          )}
        </div>
      )}
      {!own && state.platforms.filter((p) => !state.own[p]).length > 1 && (
        <p className="-mt-3 text-small text-muted">
          Shared with{" "}
          {state.platforms
            .filter((p) => p !== platform && !state.own[p])
            .map((p) => REVIEW_PLATFORM_NAME[p])
            .join(", ")}
          .
        </p>
      )}

      {blocked ? (
        <p className="text-small text-spark-text">{blocked}</p>
      ) : (
        <div>
          <p id={`format-label-${platform}`} className="mb-2 text-body-sm font-medium">
            Format
          </p>
          <ul aria-labelledby={`format-label-${platform}`} className="flex flex-wrap gap-2">
            <FormatSelect
              platform={platform}
              value={format}
              media={items}
              onChange={(f) => composer.setFormat(platform, f)}
            />
          </ul>
        </div>
      )}

      {hasCaption(format) && (
        <PlatformCaption
          key={platform}
          platform={platform}
          main={state.caption}
          own={state.captions[platform]}
          onChange={(c) => composer.setPlatformCaption(platform, c)}
        />
      )}

      <FormatFields composer={composer} platform={platform} urls={urls} onError={onError} />

      {platform === "tiktok" && <SoundField value={state.sound} onChange={composer.setSound} />}

      <Button
        variant="text"
        className="self-start"
        onClick={() => composer.setPlatform(platform, false)}
      >
        Turn off {name}
      </Button>
    </section>
  );
}

/** "Edit for this platform": the platform's own caption, with "Edited" and "Use main caption". */
function PlatformCaption({
  platform,
  main,
  own,
  onChange,
}: {
  platform: ReviewPlatform;
  main: string;
  own: string | undefined;
  onChange: (caption: string | undefined) => void;
}) {
  const name = REVIEW_PLATFORM_NAME[platform];
  if (own === undefined)
    return (
      <button
        type="button"
        onClick={() => onChange(main)}
        className="inline-flex min-h-11 items-center gap-1.5 self-start text-small font-medium text-muted-strong hover:text-ink md:min-h-8"
      >
        <PenLine size={14} aria-hidden="true" />
        Edit for this platform
      </button>
    );
  const count = charCount(own);
  const limit = CAPTION_LIMIT[platform];
  const id = `caption-${platform}`;
  return (
    <div className="rounded-control border border-line bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <label htmlFor={id} className="text-small font-medium">
            {name} caption
          </label>
          <span className="rounded-full bg-flash px-2 text-small text-ink">Edited</span>
        </span>
        <span className="flex items-center gap-3">
          <span
            className={`font-mono text-small ${count > limit ? "text-spark-text" : "text-muted"}`}
          >
            {count.toLocaleString("en-US")} / {limit.toLocaleString("en-US")}
          </span>
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="inline-flex min-h-11 items-center text-small font-medium text-muted-strong underline underline-offset-2 hover:text-ink md:min-h-8"
          >
            Use main caption
          </button>
        </span>
      </div>
      <textarea
        id={id}
        rows={3}
        value={own}
        onChange={(e) => onChange(e.target.value)}
        className={`block w-full resize-y rounded-control border bg-surface px-3 py-2.5 text-body-sm outline-none focus:border-ink ${count > limit ? "border-spark" : "border-line"}`}
      />
    </div>
  );
}

/** Polish round: TikTok's sound line ("original sound", a song's name). Empty: "original sound · {name}". */
const SOUND_MAX = 150;
function SoundField({ value, onChange }: { value: string; onChange: (sound: string) => void }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <label htmlFor="tiktok-sound" className="text-body-sm font-medium">
          Sound <span className="font-normal text-muted">(optional)</span>
        </label>
        <span className="font-mono text-small text-muted">
          {Array.from(value).length} / {SOUND_MAX}
        </span>
      </div>
      <input
        id="tiktok-sound"
        value={value}
        maxLength={SOUND_MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder="original sound"
        aria-describedby="tiktok-sound-note"
        className="block min-h-11 w-full rounded-control border border-line bg-surface px-3 text-body-sm outline-none placeholder:text-muted focus:border-ink"
      />
      <p id="tiktok-sound-note" className="mt-2 text-small text-muted">
        Shown on the TikTok preview’s sound line, e.g. “original sound” or a song’s name.
      </p>
    </div>
  );
}
