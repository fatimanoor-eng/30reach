// Round 2 (11 Dec): what some formats need besides the caption, shown in the composer only when a ticked
// platform uses that format.
//   Poll    (X, LinkedIn) the question is the caption; 2–4 options (X 25 characters, LinkedIn 30); how long it
//           runs (X 1–7 days, LinkedIn 1 day / 3 days / 1 week / 2 weeks).
//   Thread  (X) part 1 is the caption with the post's media; then parts with their own text (280) and media
//           (up to 4 images or one video).
//   Link    (Facebook, X, LinkedIn) the address; its card (og:title / og:image) comes from link-preview.
import { FileText, Loader2, Plus, Trash2, X } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../components/Button";
import {
  charCount,
  CAPTION_LIMIT,
  REVIEW_PLATFORM_NAME,
  type ReviewPlatform,
} from "./review-rules";
import {
  domainOf,
  LINKEDIN_POLL,
  LINKEDIN_POLL_LABEL,
  type LinkedInPollLength,
  normalizeUrl,
  POLL_MAX,
  POLL_MIN,
  POLL_OPTION_MAX,
  X_POLL_DAYS,
  X_THREAD_MAX_PARTS,
} from "./review-formats";
import type { Composer, ComposerItem } from "./use-composer";
import { NativeSelect } from "../../components/NativeSelect";

const ACCEPT_PART = "image/png,image/jpeg,image/webp,video/mp4,video/quicktime,.mov";

const fieldClass =
  "block min-h-11 w-full rounded-control border border-line bg-surface px-3 text-body-sm outline-none placeholder:text-muted focus:border-ink";

export function FormatFields({
  composer,
  platform,
  urls,
  onError,
}: {
  composer: Composer;
  /** Round B1: only the fields this version's format needs (the poll and link are shared by the versions using them). */
  platform: ReviewPlatform;
  urls: Map<string, string> | undefined;
  onError: (messages: string[]) => void;
}) {
  const { formats } = composer;
  const format = formats[platform];
  const polls =
    format === "poll" ? (["x", "linkedin"] as const).filter((p) => formats[p] === "poll") : [];
  const thread = platform === "x" && format === "thread";
  const link =
    format === "link"
      ? (["facebook", "x", "linkedin"] as const).filter((p) => formats[p] === "link")
      : [];
  if (!polls.length && !thread && !link.length) return null;
  return (
    <div className="flex flex-col gap-6">
      {polls.length > 0 && <PollEditor composer={composer} platforms={polls} />}
      {thread && <ThreadEditor composer={composer} urls={urls} onError={onError} />}
      {link.length > 0 && <LinkField composer={composer} platforms={link} />}
    </div>
  );
}

const names = (ps: readonly string[]) =>
  ps.map((p) => REVIEW_PLATFORM_NAME[p as keyof typeof REVIEW_PLATFORM_NAME]).join(" and ");

// ───────────────────────────────────────────── poll

function PollEditor({
  composer,
  platforms,
}: {
  composer: Composer;
  platforms: readonly ("x" | "linkedin")[];
}) {
  const poll = composer.state.poll ?? { options: ["", ""], x_days: 1, linkedin: "1w" as const };
  const max = Math.min(...platforms.map((p) => POLL_OPTION_MAX[p]));
  const set = composer.setPoll;
  return (
    <fieldset>
      <legend className="mb-1 text-body-sm font-medium">Poll on {names(platforms)}</legend>
      <p className="mb-2.5 text-small text-muted">
        The caption is the question. {POLL_MIN}–{POLL_MAX} options, up to {max} characters each.
      </p>
      <ol className="flex flex-col gap-2">
        {poll.options.map((option, i) => {
          const n = charCount(option);
          return (
            <li key={i} className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <input
                  aria-label={`Option ${i + 1}`}
                  value={option}
                  placeholder={`Option ${i + 1}${i >= POLL_MIN ? " (optional)" : ""}`}
                  onChange={(e) =>
                    set((p) => ({
                      ...p,
                      options: p.options.map((o, j) => (j === i ? e.target.value : o)),
                    }))
                  }
                  className={`${fieldClass} pr-14 ${n > max ? "border-spark" : ""}`}
                />
                <span
                  className={`absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small ${n > max ? "text-spark-text" : "text-muted"}`}
                >
                  {n}/{max}
                </span>
              </div>
              {poll.options.length > POLL_MIN && (
                <button
                  type="button"
                  aria-label={`Remove option ${i + 1}`}
                  onClick={() =>
                    set((p) => ({ ...p, options: p.options.filter((_, j) => j !== i) }))
                  }
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {poll.options.length < POLL_MAX && (
        <Button
          variant="text"
          className="mt-2"
          onClick={() => set((p) => ({ ...p, options: [...p.options, ""] }))}
        >
          <Plus size={16} aria-hidden="true" /> Add option
        </Button>
      )}
      <div className="mt-3 flex flex-wrap gap-4">
        {platforms.includes("x") && (
          <label className="flex flex-col gap-1.5 text-small text-muted-strong">
            Length on X
            <NativeSelect
              value={poll.x_days}
              onChange={(e) => set((p) => ({ ...p, x_days: Number(e.target.value) }))}
              wrapClassName="w-36"
              className={fieldClass}
            >
              {X_POLL_DAYS.map((d) => (
                <option key={d} value={d}>
                  {d} {d === 1 ? "day" : "days"}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
        {platforms.includes("linkedin") && (
          <label className="flex flex-col gap-1.5 text-small text-muted-strong">
            Length on LinkedIn
            <NativeSelect
              value={poll.linkedin}
              onChange={(e) =>
                set((p) => ({ ...p, linkedin: e.target.value as LinkedInPollLength }))
              }
              wrapClassName="w-36"
              className={fieldClass}
            >
              {LINKEDIN_POLL.map((d) => (
                <option key={d} value={d}>
                  {LINKEDIN_POLL_LABEL[d]}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
      </div>
    </fieldset>
  );
}

// ───────────────────────────────────────────── thread

function ThreadEditor({
  composer,
  urls,
  onError,
}: {
  composer: Composer;
  urls: Map<string, string> | undefined;
  onError: (messages: string[]) => void;
}) {
  const parts = composer.state.thread;
  return (
    <fieldset>
      <legend className="mb-1 text-body-sm font-medium">Thread on X</legend>
      <p className="mb-2.5 text-small text-muted">
        Part 1 is the caption with the media above. Each part takes 280 characters and up to 4
        images or one video.
      </p>
      <ol className="flex flex-col gap-3">
        {parts.map((part, i) => (
          <ThreadPartField
            key={part.key}
            n={i + 2}
            part={part}
            urls={urls}
            onText={(t) => composer.setPartText(part.key, t)}
            onRemove={() => composer.removePart(part.key)}
            onFiles={(files) => {
              const errors = composer.addFiles(files, { part: part.key });
              if (errors.length) onError(errors);
            }}
            onRemoveItem={(path) => composer.removeItem(path, { part: part.key })}
          />
        ))}
      </ol>
      {parts.length + 1 < X_THREAD_MAX_PARTS && (
        <Button variant="text" className="mt-2" onClick={composer.addPart}>
          <Plus size={16} aria-hidden="true" /> Add part
        </Button>
      )}
    </fieldset>
  );
}

function ThreadPartField({
  n,
  part,
  urls,
  onText,
  onRemove,
  onFiles,
  onRemoveItem,
}: {
  n: number;
  part: { text: string; items: ComposerItem[] };
  urls: Map<string, string> | undefined;
  onText: (t: string) => void;
  onRemove: () => void;
  onFiles: (files: File[]) => void;
  onRemoveItem: (path: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const count = charCount(part.text);
  const over = count > CAPTION_LIMIT.x;
  const full = part.items.length >= 4 || part.items[0]?.type === "video";
  return (
    <li className="rounded-control border border-line p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <label htmlFor={`part-${n}`} className="text-small font-medium">
          Part {n}
        </label>
        <span className="flex items-center gap-1">
          <span className={`font-mono text-small ${over ? "text-spark-text" : "text-muted"}`}>
            {count}/280
          </span>
          <button
            type="button"
            aria-label={`Remove part ${n}`}
            onClick={onRemove}
            className="inline-flex size-11 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink md:size-8"
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </span>
      </div>
      <textarea
        id={`part-${n}`}
        rows={3}
        value={part.text}
        onChange={(e) => onText(e.target.value)}
        placeholder="What comes next?"
        className={`block w-full resize-y rounded-control border bg-surface px-3 py-2.5 text-body-sm outline-none placeholder:text-muted focus:border-ink ${over ? "border-spark" : "border-line"}`}
      />
      <input
        ref={input}
        type="file"
        accept={ACCEPT_PART}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid={`part-${n}-file-input`}
        onChange={(e) => {
          if (e.target.files?.length) onFiles([...e.target.files]);
          e.target.value = "";
        }}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {part.items.map((item, i) => {
          const url = item.localUrl ?? urls?.get(item.path) ?? null;
          const name = item.type === "video" ? `Part ${n} video` : `Part ${n} image ${i + 1}`;
          return (
            <span
              key={item.key}
              className="relative size-14 overflow-hidden rounded-control bg-soft"
              data-testid="part-thumb"
            >
              {url &&
                (item.type === "video" ? (
                  <video
                    src={`${url}#t=0.1`}
                    muted
                    playsInline
                    className="size-full object-cover"
                  />
                ) : (
                  <img src={url} alt="" className="size-full object-cover" />
                ))}
              {item.progress !== undefined && (
                <span
                  role="progressbar"
                  aria-label={`Uploading ${name}`}
                  aria-valuenow={Math.round(item.progress * 100)}
                  className="absolute inset-0 flex items-center justify-center bg-surface/70"
                >
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                </span>
              )}
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => onRemoveItem(item.path)}
                className="absolute top-0 right-0 inline-flex size-6 items-center justify-center rounded-bl-control bg-surface/90 text-ink"
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          );
        })}
        {!full && (
          <Button variant="text" onClick={() => input.current?.click()}>
            <Plus size={16} aria-hidden="true" /> Media
          </Button>
        )}
      </div>
    </li>
  );
}

// ───────────────────────────────────────────── link

function LinkField({ composer, platforms }: { composer: Composer; platforms: readonly string[] }) {
  const { link } = composer.state;
  const url = normalizeUrl(link.input);
  const invalid = !!link.input.trim() && !url;
  return (
    <div>
      <label htmlFor="review-link-url" className="mb-1 block text-body-sm font-medium">
        Link for {names(platforms)}
      </label>
      <p className="mb-2.5 text-small text-muted">
        The preview shows the page’s card (its title and picture).
      </p>
      <input
        id="review-link-url"
        type="url"
        inputMode="url"
        value={link.input}
        placeholder="https://"
        onChange={(e) => composer.setLinkInput(e.target.value)}
        onBlur={() => void composer.fetchCard()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void composer.fetchCard();
          }
        }}
        aria-invalid={invalid || undefined}
        aria-describedby="review-link-note"
        className={`${fieldClass} ${invalid ? "border-spark" : ""}`}
      />
      <p
        id="review-link-note"
        role="status"
        className={`mt-2 flex items-center gap-1.5 text-small ${invalid ? "text-spark-text" : "text-muted"}`}
      >
        {invalid ? (
          "That isn’t a web address."
        ) : link.loading ? (
          <>
            <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Reading the page…
          </>
        ) : link.card ? (
          link.card.title ? (
            <>
              <FileText size={14} aria-hidden="true" /> {link.card.title}
            </>
          ) : (
            `Couldn’t read the page, so the card shows ${domainOf(link.card.url)}.`
          )
        ) : url ? (
          "Press Enter or leave the field to read the page."
        ) : null}
      </p>
    </div>
  );
}
