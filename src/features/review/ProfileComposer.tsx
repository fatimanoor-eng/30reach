// Round B2 (14 Dec 2026): the left card for a profile setup item (decision 6; the client side is Figma 23e). The
// same fields and buttons as the post editor (22d), cut to what a profile item has: a title, one platform, its parts
// and the review link. No "Goes live": it goes live when the client approves.
// Overnight 1.1 (15 Dec 2026): every part of the platform's profile on one form (banner / cover photo / header where
// the platform has one, profile picture, bio). Each is optional; at least one is needed. An empty part stays as it is.
import { Check, Link2, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../components/Button";
import { Tooltip } from "../../components/Tooltip";
import { Field, NEW_LINK, ReasonList, SaveReason, StatusPill } from "./Composer";
import { MediaPicker } from "./MediaPicker";
import { type SaveBlockers, useReportBlockers } from "./save-blockers";
import { NewLinkDialog } from "./NewLinkDialog";
import {
  BANNER_RATIO,
  BIO_LIMIT,
  hasBanner,
  partLabel,
  profileChecks,
  profileTitle,
} from "./profile-rules";
import type { ReviewLink } from "./review-api";
import { REVIEW_PLATFORM_NAME, REVIEW_PLATFORMS, type ReviewPlatform } from "./review-rules";
import { TITLE_MAX } from "./review-share";
import type { Composer as ComposerApi } from "./use-composer";
import { NativeSelect } from "../../components/NativeSelect";

export function ProfileComposer({
  composer,
  clientId,
  links,
  urls,
  onSave,
  onError,
  onBlockers,
}: {
  composer: ComposerApi;
  clientId: string;
  links: ReviewLink[];
  urls: Map<string, string> | undefined;
  onSave: (status: "draft" | "in_review") => void;
  onError: (messages: string[]) => void;
  /** Overnight 1.2: why it can't be saved (the leave dialog's Save uses them). */
  onBlockers?: (blockers: SaveBlockers) => void;
}) {
  const { state, update } = composer;
  const platform: ReviewPlatform = state.platforms[0] ?? "linkedin";
  const withBanner = hasBanner(platform);
  const bannerItems = state.items.filter((i) => i.part === "banner");
  const avatarItems = state.items.filter((i) => i.part === "avatar");
  const okImage = (items: typeof state.items) => {
    const i = items.find((x) => !x.error);
    return i ? { type: i.type, width: i.width, height: i.height } : null;
  };
  const bioLength = Array.from(state.caption.trim()).length;
  const limit = BIO_LIMIT[platform];
  const [newLinkOpen, setNewLinkOpen] = useState(false);
  const reasonId = useId();

  const { blockers, checks } = profileChecks({
    platform,
    bio: state.caption,
    banner: okImage(bannerItems),
    avatar: okImage(avatarItems),
  });
  const empty = blockers.some((b) => b.startsWith("Add at least one part"));
  const draft: string[] = [];
  if (composer.uploading) draft.push("Wait for uploads to finish");
  if (composer.failed) draft.push("Remove the files that didn’t upload");
  if (empty) draft.push("Add at least one part");
  const add = [...draft];
  for (const b of blockers)
    if (!b.startsWith("Add at least one part")) add.push(b.replace(/\.$/, ""));
  if (!state.linkId) add.push("Pick a review link");
  useReportBlockers({ add, draft }, onBlockers);

  return (
    <section
      aria-labelledby="composer-title"
      className="@container flex flex-col gap-6 rounded-card border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="composer-title" className="text-card">
          {state.isNew ? "New profile setup" : "Edit profile setup"}
        </h2>
        <StatusPill status={state.status} savedAt={state.savedAt} dirty={composer.dirty} />
      </div>

      <div>
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <label htmlFor="review-title" className="text-body-sm font-medium">
            Title <span className="font-normal text-muted">(optional)</span>
          </label>
          <span className="font-mono text-small text-muted">
            {Array.from(state.title).length} / {TITLE_MAX}
          </span>
        </div>
        <input
          id="review-title"
          value={state.title}
          onChange={(e) => update((s) => ({ ...s, title: e.target.value }))}
          maxLength={TITLE_MAX}
          aria-describedby="title-note"
          placeholder={profileTitle(platform)}
          className="block min-h-11 w-full rounded-control border border-line bg-surface px-3.5 text-body outline-none placeholder:text-muted focus:border-ink"
        />
        <p id="title-note" className="mt-2.5 text-small text-muted">
          The client sees it in the list. Empty: “{profileTitle(platform)}”.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <Field label="Platform" icon={null}>
          {(id) => (
            <NativeSelect
              id={id}
              value={platform}
              onChange={(e) => composer.setProfilePlatform(e.target.value as ReviewPlatform)}
              wrapClassName="-mr-3 flex-1"
              className="min-h-11 bg-transparent py-2.5 text-body outline-none"
            >
              {REVIEW_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {REVIEW_PLATFORM_NAME[p]}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <p className="text-small text-muted">
          The client sees every part together on the page and approves the profile as a whole. A
          part left empty stays as it is.
        </p>
      </div>

      {withBanner && (
        <div className="flex flex-col gap-2.5">
          <MediaPicker
            composer={composer}
            items={bannerItems}
            target={{ profile: "banner" }}
            single
            label={partLabel(platform, "banner")}
            urls={urls}
            onError={onError}
            inputTestId="profile-file-banner"
          />
          <p className="text-small text-muted">
            {REVIEW_PLATFORM_NAME[platform]} shows it at {BANNER_RATIO[platform]!.label}.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        <MediaPicker
          composer={composer}
          items={avatarItems}
          target={{ profile: "avatar" }}
          single
          label="Profile picture"
          urls={urls}
          onError={onError}
          inputTestId="profile-file-avatar"
        />
        <p className="text-small text-muted">Square works best: it’s shown in a circle.</p>
      </div>

      <div>
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <label htmlFor="review-caption" className="text-body-sm font-medium">
            Bio
          </label>
          <span
            className={`font-mono text-small ${bioLength > limit ? "text-spark-text" : "text-muted"}`}
            aria-label={`${bioLength} of ${limit} characters`}
          >
            {bioLength} / {limit}
          </span>
        </div>
        <textarea
          id="review-caption"
          value={state.caption}
          onChange={(e) => update((s) => ({ ...s, caption: e.target.value }))}
          rows={3}
          maxLength={1000}
          aria-describedby="bio-note"
          placeholder="Write the bio as it will appear. Empty: the bio stays as it is."
          className={`block w-full resize-y rounded-control border bg-surface px-3.5 py-3 text-body outline-none placeholder:text-muted focus:border-ink ${bioLength > limit ? "border-spark" : "border-line"}`}
        />
        <p
          id="bio-note"
          className={`mt-2.5 text-small ${bioLength > limit ? "text-spark-text" : "text-muted"}`}
        >
          {REVIEW_PLATFORM_NAME[platform]} allows {limit} characters.
        </p>
      </div>

      {checks.length > 0 && (
        <ul className="flex flex-col gap-1.5" data-testid="profile-checks">
          {checks.map((c) => (
            <li
              key={c.text}
              className={`flex items-center gap-2 text-small ${c.ok ? "text-muted-strong" : "text-spark-text"}`}
            >
              {c.ok ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <TriangleAlert size={14} aria-hidden="true" />
              )}
              {c.text}
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 @lg:grid-cols-2">
        <div>
          <span className="mb-2.5 block text-body-sm font-medium">Goes live</span>
          <p className="flex min-h-11 items-center text-body-sm text-muted">
            When the client approves
          </p>
        </div>
        <Field label="Review link" icon={<Link2 size={16} />}>
          {(id) => (
            <NativeSelect
              id={id}
              value={state.linkId ?? ""}
              onChange={(e) => {
                if (e.target.value === NEW_LINK) setNewLinkOpen(true);
                else update((s) => ({ ...s, linkId: e.target.value || null }));
              }}
              wrapClassName="-mr-3 flex-1"
              className="min-h-11 bg-transparent py-2.5 text-body outline-none"
            >
              <option value="">No link yet</option>
              {links.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
              <option value={NEW_LINK}>New link…</option>
            </NativeSelect>
          )}
        </Field>
      </div>

      <div className="mt-auto flex flex-col gap-2.5 pt-2">
        <Tooltip content={<ReasonList reasons={add} />} enabled={add.length > 0} className="w-full">
          {() => (
            <div className="flex w-full gap-3">
              <Button
                fullWidth
                disabled={add.length > 0 || composer.saving}
                aria-describedby={add.length ? reasonId : undefined}
                onClick={() => onSave("in_review")}
              >
                Add to review link
              </Button>
              <Button
                variant="secondary"
                disabled={draft.length > 0 || composer.saving}
                aria-describedby={draft.length ? reasonId : undefined}
                onClick={() => onSave("draft")}
              >
                Save draft
              </Button>
            </div>
          )}
        </Tooltip>
        {add.length > 0 && <SaveReason id={reasonId} reasons={add} />}
      </div>

      <NewLinkDialog
        open={newLinkOpen}
        clientId={clientId}
        onClose={() => setNewLinkOpen(false)}
        onCreated={(link) => {
          setNewLinkOpen(false);
          update((s) => ({ ...s, linkId: link.id }));
        }}
      />
    </section>
  );
}
