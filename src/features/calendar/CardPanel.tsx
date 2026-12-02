import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "react-router";
import { cardToIdea } from "../ideas/ideas-api";
import { InspiredBy } from "../ideas/InspiredBy";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Drawer } from "../../components/Drawer";
import { useAuth } from "../../lib/auth/auth-context";
import { initialsFor } from "../../lib/auth/domain";
import { useProfile } from "../../lib/auth/useProfile";
import { useToast } from "../../components/toast-context";
import { PLATFORM_TINT, type CalendarCard, type CardPlatform } from "./calendar-ui";
import { dateRelation, pastAndNotPosted, whoLine } from "./card-time";
import { deleteCard, saveCard, type CardFields } from "./cards-api";
import { todayIso, type IsoDay } from "./events/dates";
import { shortDay } from "./format";
import {
  formatFor,
  formatOptions as optionsFor,
  useClientPlatformOptions,
} from "./platform-options";
import { DateChip, SelectChip } from "./SelectChip";
import { StatusPills } from "./StatusPills";
import { Tooltip } from "../../components/Tooltip";
import { AiError, checkClaims, suggestCaption, suggestHooks } from "../../lib/ai/ai-api";
import { checkKey, needsCheck, storedCheck } from "./card-check";
import {
  browserStore,
  clearDraft,
  readDraft,
  saveDraft,
  sweepDrafts,
  type CardDraft,
} from "./card-drafts";
import { HealthCheck, type HealthCheckState } from "./HealthCheck";
import { HookSuggestions, type HooksState } from "./HookSuggestions";
import { useClientPath } from "../../lib/useClient";
import { checkCopy } from "../../lib/client-rules";
import { useClientDetails } from "../clients/clients-api";
import { CardVisual } from "../studio/CardVisual";
import { ChevronDown, MessageSquare } from "lucide-react";
import { BottomSheet } from "../../components/BottomSheet";
import { SegmentedControl } from "../../components/SegmentedControl";
import { MQ_TABLET_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { CardComments } from "../comments/CardComments";
import { cardReviewsKey, useCardComments, useCardReviews } from "../comments/card-comments-api";
import { SendCard } from "../comments/SendCard";
import { timeLabel } from "../notifications/notify-format";

/**
 * 09 card detail (drawer from 768 px) / M08 (full-screen page with a back arrow and a sticky Save bar).
 * Card header (Figma annotation): a panel tinted by platform with three select chips (platform, format,
 * date), the title edited in place, a who/when line and the soft status pills. Then hook, caption,
 * visual idea. New post = the same panel, empty, with a date. No ✕ (as in Figma): Esc, the dimmed page,
 * or "‹ Calendar" on phones close it.
 * "Inspired by" links to the idea a card was planned from; "Move to idea board" (card_to_idea)
 * sends it back.
 * Slice 11: Save saves first, then (if the text changed since the last check) the drawer stays open
 * with "Checking for health claims…" and the advisory result; the button becomes "Done". A failed or
 * rate-limited check says "Couldn't check this time": the card is saved either way. "Suggest hooks"
 * offers three hooks from the title, caption, platform and what works for competitors.
 * Notifications N2 / N3 (Figma 20b / M25 / 20d): Details | Comments tabs from 768 px (a "Comments" row
 * opening the M25 sheet on phones), the reviewer in the header, "Send to someone" and, for the person
 * asked to approve, Approve. "Move to idea board" moved to the end of Details to make room.
 */
export function CardPanel({
  open,
  onClose,
  card,
  newDate,
  clientId,
  comment = null,
}: {
  open: boolean;
  onClose: () => void;
  /** null = New post */
  card: CalendarCard | null;
  newDate: IsoDay;
  clientId: string;
  /** A notification's ?comment=: open the comments there and mark that one. */
  comment?: string | null;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [fields, setFields] = useState<CardFields>(() => fieldsFrom(card, newDate));
  // The client's platforms, plus the card's own if the client stopped tracking it.
  const platformOptions = useClientPlatformOptions(card?.platform ?? null);
  // What's on the server (as opened, then as last saved). Anything else is an unsaved change,
  // including a picked hook or caption suggestion: closing then asks "Discard changes?".
  const [baseline, setBaseline] = useState(() => JSON.stringify(fieldsFrom(card, newDate)));
  const dirty = JSON.stringify(fields) !== baseline;
  const [discardOpen, setDiscardOpen] = useState(false);

  // ── local draft (card-drafts.ts): unsaved edits survive a reload or a closed tab
  const [store] = useState(browserStore);
  const draftId = card?.id ?? null;
  const [earlier, setEarlier] = useState<CardDraft | null>(() => {
    const now = Date.now();
    sweepDrafts(store, now);
    return card ? readDraft(store, card.id, fieldsFrom(card, newDate), card.updated_at, now) : null;
  });
  const [savedIdForDraft, setSavedIdForDraft] = useState<string | null>(draftId);
  useEffect(() => {
    if (dirty && savedIdForDraft) saveDraft(store, savedIdForDraft, fields, Date.now());
  }, [dirty, fields, savedIdForDraft, store]);

  // ── leaving with unsaved edits: our confirm, also for in-app navigation (Back, links)
  const leaving = useRef(false); // set right before the drawer closes itself (save, discard, delete…)
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !leaving.current &&
      dirtyRef.current &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
  const closeNow = () => {
    leaving.current = true;
    onClose();
  };
  // After the first save of a new card, later saves update that row (not insert another).
  const [savedId, setSavedId] = useState<string | null>(card?.id ?? null);
  const [justSaved, setJustSaved] = useState<string | null>(null); // fields key at the last save
  // The check result and the text it was for (shown only while the text still matches).
  const [check, setCheck] = useState<{ key: string; value: HealthCheckState } | null>(() => {
    const stored = storedCheck(card);
    return stored && card ? { key: checkKey(card), value: stored } : null;
  });
  const [hooks, setHooks] = useState<HooksState>({ state: "idle" });
  // Same states as hooks; `hooks` holds the 2 captions when ready.
  const [captions, setCaptions] = useState<HooksState>({ state: "idle" });
  const [titleError, setTitleError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formatRequest, setFormatRequest] = useState(0);
  const [moveOpen, setMoveOpen] = useState(false);
  const navigate = useNavigate();
  const path = useClientPath();
  // What the advisory check looks for, from the client (Slice 17e); null = nothing to check.
  const details = useClientDetails(clientId);
  const copy = details.data ? checkCopy(details.data) : null;
  // 09 "Move to idea board" (card_to_idea). Closes first so the toast and its Open are reachable.
  const move = useMutation({
    mutationFn: () => cardToIdea(card!.id),
    onSuccess: (ideaId) => {
      setMoveOpen(false);
      closeNow();
      void queryClient.invalidateQueries({ queryKey: ["calendar_cards"] });
      void queryClient.invalidateQueries({ queryKey: ["ideas"] });
      toast.show({
        title: "Moved to the idea board",
        pose: "success",
        action: { label: "Open", onClick: () => navigate(path(`/ideas?idea=${ideaId}`)) },
      });
    },
  });
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const titleErrorId = useId();
  const statusLabelId = useId();
  const { user } = useAuth();
  const profile = useProfile();
  // ── N2 / N3: comments, review requests
  const tabletUp = useMediaQuery(MQ_TABLET_UP);
  const [tab, setTab] = useState<"details" | "comments">(comment ? "comments" : "details");
  const [sheetOpen, setSheetOpen] = useState(!!comment);
  const [sendOpen, setSendOpen] = useState<null | string[]>(null);
  const [approving, setApproving] = useState(false);
  const comments = useCardComments(card?.id ?? null);
  const reviews = useCardReviews(card?.id ?? null);
  const commentCount = comments.data?.length ?? 0;
  const openReviews = reviews.data ?? [];
  const askedMeToApprove = openReviews.some(
    (r) => r.reviewer_id === user?.id && r.kind === "approve",
  );

  const set = <K extends keyof CardFields>(key: K, value: CardFields[K]) => {
    setFields((f) => ({ ...f, [key]: value }));
    setError(null);
    setEarlier(null); // editing afresh: the earlier draft is no longer offered
  };
  const setPlatform = (platform: CardPlatform | null) => {
    setEarlier(null);
    setFields((f) => ({
      ...f,
      platform,
      // keep the format only if the new platform has it
      format: formatFor(platform, f.format),
    }));
  };

  const save = async () => {
    const title = fields.title.trim();
    if (!title) {
      setTitleError(true);
      return;
    }
    setSaving(true);
    setError(null);
    const clean = (v: string | null) => (v?.trim() ? v.trim() : null);
    const cleaned: CardFields = {
      ...fields,
      title,
      hook: clean(fields.hook),
      caption: clean(fields.caption),
      visual_idea: clean(fields.visual_idea),
    };
    let id: string;
    try {
      id = (await saveCard(clientId, savedId, cleaned)).id;
    } catch {
      setError("Couldn’t save. Check your connection and try again.");
      setSaving(false);
      return;
    }
    setSavedId(id);
    setBaseline(JSON.stringify(fields));
    clearDraft(store, id);
    setSavedIdForDraft(id); // a new post's later edits are drafted under its new id
    await queryClient.invalidateQueries({ queryKey: ["calendar_cards"] });
    setSaving(false);
    const lastChecked =
      check && (check.value.state === "clear" || check.value.state === "flagged")
        ? check.key
        : null;
    // Nothing to check for this client (no regulated topics, no content rules, Slice 17e): just close.
    if (!copy || !needsCheck(cleaned, lastChecked)) {
      closeNow();
      return;
    }
    // Saved. Now the advisory check: the drawer stays open to show it ("Done" closes).
    setJustSaved(JSON.stringify(fields));
    void runCheck(id, cleaned);
  };

  async function runCheck(id: string, f: CardFields) {
    const key = checkKey(f);
    setCheck({ key, value: { state: "checking" } });
    try {
      const r = await checkClaims(id, {
        title: f.title,
        hook: f.hook,
        caption: f.caption,
        visualIdea: f.visual_idea,
      });
      setCheck({
        key,
        value: r.status === "clear" ? { state: "clear" } : { state: "flagged", issues: r.issues },
      });
      void queryClient.invalidateQueries({ queryKey: ["calendar_cards"] });
    } catch (err) {
      const rateLimited = err instanceof AiError && err.kind === "rate_limited";
      setCheck({
        key,
        value: { state: "failed", rateLimited, ...(rateLimited && { message: err.message }) },
      });
    }
  }

  async function loadHooks() {
    setHooks({ state: "loading" });
    try {
      const r = await suggestHooks(clientId, {
        title: fields.title.trim(),
        caption: fields.caption?.trim() || null,
        platform: fields.platform,
        format: fields.format,
      });
      setHooks({ state: "ready", hooks: r.hooks });
    } catch (err) {
      setHooks({
        state: "failed",
        rateLimited: err instanceof AiError && err.kind === "rate_limited",
        ...(err instanceof AiError && err.kind === "rate_limited" && { message: err.message }),
      });
    }
  }

  async function loadCaptions() {
    setCaptions({ state: "loading" });
    try {
      const r = await suggestCaption(clientId, {
        title: fields.title.trim(),
        hook: fields.hook?.trim() || null,
        platform: fields.platform,
        format: fields.format,
      });
      setCaptions({ state: "ready", hooks: r.captions });
    } catch (err) {
      setCaptions({
        state: "failed",
        rateLimited: err instanceof AiError && err.kind === "rate_limited",
        ...(err instanceof AiError && err.kind === "rate_limited" && { message: err.message }),
      });
    }
  }

  const done = justSaved !== null && justSaved === JSON.stringify(fields);
  /** Esc, the backdrop, ‹ Calendar: unsaved edits are never dropped silently. */
  const requestClose = () => {
    if (saving) return;
    if (dirty) setDiscardOpen(true);
    else closeNow();
  };
  const shownCheck = check && check.key === checkKey(fields) ? check.value : null;
  const canSuggest = !!(fields.title.trim() || fields.caption?.trim());
  // YouTube (18): the hook is the video's title and the caption its description.
  const yt = fields.platform === "youtube";
  const canSuggestCaption = !!(fields.title.trim() || fields.hook?.trim());

  /** 20b Approve (the person asked to approve): the card becomes Approved, which closes its requests. */
  const approve = async () => {
    if (!card || approving) return;
    setApproving(true);
    setError(null);
    try {
      const next = { ...fields, status: "approved" as const };
      await saveCard(clientId, card.id, next);
      setFields(next);
      setBaseline(JSON.stringify(next));
      void queryClient.invalidateQueries({ queryKey: ["calendar_cards"] });
      void queryClient.invalidateQueries({ queryKey: cardReviewsKey(card.id) });
      toast.show({ title: `Approved “${card.title}”`, pose: "success" });
    } catch {
      setError("Couldn’t approve it. Check your connection and try again.");
    } finally {
      setApproving(false);
    }
  };

  const confirmDelete = async () => {
    if (!card) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCard(card.id);
    } catch {
      setDeleteError("Couldn’t delete it. Check your connection and try again.");
      setDeleting(false);
      return;
    }
    // Close first so `?card=` is gone before the list refetches (else the page would report the
    // card as missing and that toast would replace this one).
    setDeleting(false);
    setConfirmOpen(false);
    closeNow();
    toast.show({ title: `Deleted “${card.title}”`, pose: "success" });
    void queryClient.invalidateQueries({ queryKey: ["calendar_cards"] });
  };

  const formatOptions = optionsFor(fields.platform);
  // Who: "New card · {you}" while creating, "{creator} · edited … ago" once saved. When: the
  // date's relation sits next to the date chip, with an amber note for a past, unposted day.
  const who = card ? (card.creator?.full_name ?? null) : (profile.data?.full_name ?? null);
  const whoInitials = initialsFor(who, card ? "?" : (user?.email ?? "?"));
  const who_ = whoLine(who, card ? { updatedAt: card.updated_at } : null);
  const today = todayIso();
  const relation = dateRelation(fields.date, today);
  const isPast = pastAndNotPosted(fields.date, today, fields.status);

  const header = (
    <div
      className={`flex flex-col gap-3.5 rounded-panel px-4 py-4 md:px-5 md:py-[18px] ${PLATFORM_TINT[fields.platform ?? "none"]}`}
    >
      <div className="flex flex-col gap-1.5">
        {/* Platform, format and date: one line from 768 px (the drawer); they wrap only on
            phones. The date's relation goes beside them, or below when there's no room. */}
        <div className="flex flex-wrap items-center gap-x-2">
          <div className="flex flex-wrap items-center gap-x-2 md:flex-nowrap">
            <SelectChip
              label="Platform"
              placeholder="Platform"
              value={fields.platform}
              options={platformOptions}
              onChange={(p) => {
                setPlatform(p);
                // Next step: the format menu opens by itself when the format is still empty.
                if (!formatFor(p, fields.format)) setFormatRequest((n) => n + 1);
              }}
            />
            <SelectChip
              label="Format"
              placeholder="Format"
              value={fields.format}
              options={formatOptions}
              onChange={(v) => set("format", v)}
              disabled={!fields.platform}
              disabledReason="Choose a platform first"
              openRequest={formatRequest}
            />
            <DateChip
              value={fields.date}
              text={shortDay(fields.date)}
              onChange={(v) => set("date", v)}
            />
          </div>
          <span className="text-small whitespace-nowrap text-muted-strong">{relation}</span>
        </div>
        {isPast && (
          <p className="flex items-center gap-1.5 text-small text-amber-text">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-amber" />
            This date is in the past
          </p>
        )}
      </div>
      <div>
        <textarea
          // YouTube cards (18) have a "Title" field (the video's title), so this one is the post title there.
          aria-label={fields.platform === "youtube" ? "Post title" : "Title"}
          rows={1}
          value={fields.title}
          placeholder="Post title"
          data-autofocus={card ? undefined : true}
          aria-invalid={titleError || undefined}
          aria-describedby={titleError ? titleErrorId : undefined}
          onChange={(e) => {
            set("title", e.target.value.replace(/\n/g, " "));
            setTitleError(false);
          }}
          className="block [field-sizing:content] w-full resize-none bg-transparent text-heading outline-none placeholder:text-muted md:text-heading-md"
        />
        {titleError && (
          <p id={titleErrorId} className="mt-1 text-small text-spark">
            Add a title.
          </p>
        )}
      </div>
      <p className="flex items-center gap-2 text-small text-muted-strong">
        <Avatar initials={whoInitials} tone="user" />
        <span>{who_}</span>
      </p>
      <div className="flex flex-col gap-1 md:gap-2">
        <p id={statusLabelId} className="mono-label text-muted-strong">
          Status
        </p>
        <StatusPills
          value={fields.status}
          onChange={(v) => set("status", v)}
          labelledBy={statusLabelId}
        />
      </div>
      {card && openReviews.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="mono-label text-muted-strong">Reviewer</span>
            <button
              type="button"
              onClick={() => setSendOpen(openReviews.map((r) => r.reviewer_id))}
              aria-label={`Reviewer: ${openReviews.map((r) => personName(r.reviewer)).join(", ")}. Change`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line-strong bg-surface py-1 pr-2.5 pl-1 text-body-sm md:min-h-9"
            >
              <Avatar
                initials={initialsFor(
                  openReviews[0].reviewer?.full_name ?? null,
                  openReviews[0].reviewer?.email ?? "?",
                )}
                tone="user"
              />
              {personName(openReviews[0].reviewer)}
              {openReviews.length > 1 && (
                <span className="text-muted">+{openReviews.length - 1}</span>
              )}
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            <span className="text-small text-muted-strong">
              {openReviews[0].kind === "look" ? "to have a look · " : ""}asked{" "}
              {timeLabel(openReviews[0].requested_at).toLowerCase()}
              {/\d/.test(timeLabel(openReviews[0].requested_at)) ? " ago" : ""}
            </span>
          </div>
          {openReviews[0].note && (
            <p className="text-small text-muted-strong">
              “{openReviews[0].note}” · {personName(openReviews[0].requester)}
            </p>
          )}
        </div>
      )}
    </div>
  );

  const footer = (
    <div className="flex items-center gap-3">
      {card && (
        <button
          type="button"
          onClick={() => {
            setDeleteError(null);
            setConfirmOpen(true);
          }}
          className="min-h-11 text-body-sm font-medium text-spark hover:underline"
        >
          Delete<span className="hidden md:inline"> card</span>
        </button>
      )}
      {/* relative: the 20d popover opens above the buttons, right-aligned with the footer. */}
      <div className="relative flex flex-1 items-center justify-end gap-2">
        {card && (
          // 20d: the popover opens above the button (a bottom sheet on phones).
          <>
            <Button
              variant="secondary"
              data-send-trigger
              aria-expanded={!!sendOpen}
              onClick={() => setSendOpen((o) => (o ? null : []))}
            >
              <span className="md:hidden">Send</span>
              <span className="max-md:hidden">Send to someone</span>
            </Button>
            {sendOpen && (
              <SendCard
                open
                onClose={() => setSendOpen(null)}
                cardId={card.id}
                initial={sendOpen}
              />
            )}
          </>
        )}
        {askedMeToApprove && !dirty && !done && fields.status !== "approved" ? (
          <Button
            onClick={() => void approve()}
            disabled={approving}
            className="flex-1 md:flex-none"
          >
            {approving ? "Approving…" : "Approve"}
          </Button>
        ) : (
          /* Filled + a Flash dot while there are unsaved changes; quieter (outline) when there are none. */
          <Button
            variant={dirty || done || saving ? "primary" : "secondary"}
            onClick={() => (done ? closeNow() : void save())}
            disabled={saving}
            aria-label={dirty && !saving ? "Save (unsaved changes)" : undefined}
            data-dirty={dirty || undefined}
            className="flex-1 md:flex-none"
          >
            {dirty && !saving && (
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-flash" />
            )}
            {saving ? "Saving…" : done ? "Done" : "Save"}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <Drawer
        open={open}
        onClose={requestClose}
        title={card ? `Post card: ${card.title}` : "New post"}
        backLabel="Calendar"
        hideClose
        header={header}
        footer={footer}
      >
        {card && tabletUp && (
          <SegmentedControl
            label="Show"
            value={tab}
            onChange={setTab}
            className="mb-5"
            options={[
              { value: "details", label: "Details" },
              { value: "comments", label: commentCount ? `Comments ${commentCount}` : "Comments" },
            ]}
          />
        )}
        {card && tabletUp && tab === "comments" ? (
          <CardComments cardId={card.id} highlight={comment} />
        ) : (
          <div className="flex flex-col gap-5">
            {earlier && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-control bg-bg px-3.5 py-2 text-small md:py-2.5"
              >
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-flash" />
                  You have unsaved changes from earlier
                </span>
                <span className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setFields(earlier.fields);
                      setEarlier(null);
                    }}
                    className="min-h-11 font-medium text-blue hover:underline md:min-h-0"
                  >
                    Restore
                  </button>
                  <span aria-hidden="true" className="text-muted">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (draftId) clearDraft(store, draftId);
                      setEarlier(null);
                    }}
                    className="min-h-11 font-medium text-blue hover:underline md:min-h-0"
                  >
                    Discard
                  </button>
                </span>
              </div>
            )}
            {card && <CardVisual cardId={card.id} />}
            <Field
              label={yt ? "Title" : "Hook"}
              action={
                <Tooltip
                  content={
                    yt ? "Add a post title or description first" : "Add a title or caption first"
                  }
                  enabled={!canSuggest}
                >
                  {(tip) => (
                    <button
                      type="button"
                      aria-disabled={!canSuggest || hooks.state === "loading" || undefined}
                      aria-describedby={canSuggest ? undefined : tip["aria-describedby"]}
                      onClick={(e) =>
                        !canSuggest
                          ? tip.onToggle(e)
                          : hooks.state !== "loading" && void loadHooks()
                      }
                      className={`-my-3 min-h-11 text-small font-medium md:my-0 md:min-h-0 ${
                        canSuggest ? "text-blue hover:underline" : "cursor-not-allowed text-muted"
                      }`}
                    >
                      {yt ? "Suggest titles" : "Suggest hooks"}
                    </button>
                  )}
                </Tooltip>
              }
            >
              {(id) => (
                <>
                  <TextArea id={id} value={fields.hook} onChange={(v) => set("hook", v)} />
                  <HookSuggestions
                    noun={yt ? "title" : "hook"}
                    value={hooks}
                    onPick={(h) => {
                      set("hook", h);
                      setHooks({ state: "idle" });
                    }}
                    onRetry={() => void loadHooks()}
                    onHide={() => setHooks({ state: "idle" })}
                  />
                </>
              )}
            </Field>
            <Field
              label={yt ? "Description" : "Caption"}
              action={
                <Tooltip
                  content={
                    yt ? "Add a post title or video title first" : "Add a title or hook first"
                  }
                  enabled={!canSuggestCaption}
                >
                  {(tip) => (
                    <button
                      type="button"
                      aria-disabled={
                        !canSuggestCaption || captions.state === "loading" || undefined
                      }
                      aria-describedby={canSuggestCaption ? undefined : tip["aria-describedby"]}
                      onClick={(e) =>
                        !canSuggestCaption
                          ? tip.onToggle(e)
                          : captions.state !== "loading" && void loadCaptions()
                      }
                      className={`-my-3 min-h-11 text-small font-medium md:my-0 md:min-h-0 ${
                        canSuggestCaption
                          ? "text-blue hover:underline"
                          : "cursor-not-allowed text-muted"
                      }`}
                    >
                      {yt ? "Suggest description" : "Suggest caption"}
                    </button>
                  )}
                </Tooltip>
              }
            >
              {(id) => (
                <>
                  <TextArea
                    id={id}
                    value={fields.caption}
                    onChange={(v) => set("caption", v)}
                    minRows
                  />
                  <HookSuggestions
                    noun={yt ? "description" : "caption"}
                    value={captions}
                    onPick={(c) => {
                      set("caption", c);
                      setCaptions({ state: "idle" });
                    }}
                    onRetry={() => void loadCaptions()}
                    onHide={() => setCaptions({ state: "idle" })}
                  />
                </>
              )}
            </Field>
            <Field label="Visual idea">
              {(id) => (
                <TextArea
                  id={id}
                  value={fields.visual_idea}
                  onChange={(v) => set("visual_idea", v)}
                />
              )}
            </Field>
            <InspiredBy ideaId={card?.idea_id ?? null} />
            {shownCheck && (
              <HealthCheck
                value={shownCheck}
                copy={copy}
                onRetry={() => {
                  if (!savedId) return;
                  const clean = (v: string | null) => (v?.trim() ? v.trim() : null);
                  void runCheck(savedId, {
                    ...fields,
                    title: fields.title.trim(),
                    hook: clean(fields.hook),
                    caption: clean(fields.caption),
                    visual_idea: clean(fields.visual_idea),
                  });
                }}
              />
            )}
            {error && (
              <p role="alert" className="text-small text-spark">
                {error}
              </p>
            )}
            {card && !tabletUp && (
              // M25: on phones the comments open in a sheet.
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="flex min-h-12 items-center gap-3 rounded-card border border-line bg-surface px-4 text-left text-body-sm"
              >
                <MessageSquare size={18} aria-hidden="true" />
                <span className="flex-1 font-medium">Comments</span>
                <span className="mono-label text-muted">{commentCount || "None yet"}</span>
              </button>
            )}
            {card && (
              // Was in the footer; Send to someone took its place (N3). Not on phones (as before, M08).
              <button
                type="button"
                onClick={() => {
                  move.reset();
                  setMoveOpen(true);
                }}
                className="self-start text-small font-medium text-blue hover:underline max-md:hidden"
              >
                Move to idea board
              </button>
            )}
          </div>
        )}
      </Drawer>
      {card && !tabletUp && (
        <BottomSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title={commentCount ? `Comments · ${commentCount}` : "Comments"}
          cancelLabel={null}
        >
          <CardComments cardId={card.id} highlight={comment} variant="sheet" />
        </BottomSheet>
      )}
      <ConfirmDialog
        open={discardOpen || blocker.state === "blocked"}
        onClose={() => {
          setDiscardOpen(false);
          if (blocker.state === "blocked") blocker.reset();
        }}
        title="Discard changes?"
        description="Your edits to this card haven’t been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setDiscardOpen(false);
          if (savedIdForDraft) clearDraft(store, savedIdForDraft);
          leaving.current = true;
          if (blocker.state === "blocked") blocker.proceed();
          else onClose();
        }}
      />
      {card && (
        <ConfirmDialog
          open={confirmOpen}
          onClose={() => !deleting && setConfirmOpen(false)}
          title={`Delete “${card.title}”?`}
          description="It comes off the calendar for the whole team. This can’t be undone."
          confirmLabel={deleting ? "Deleting…" : "Delete card"}
          onConfirm={() => void confirmDelete()}
          busy={deleting}
        >
          {deleteError && <p className="text-center text-small text-spark">{deleteError}</p>}
        </ConfirmDialog>
      )}
      {card && (
        <ConfirmDialog
          open={moveOpen}
          onClose={() => !move.isPending && setMoveOpen(false)}
          title="Move it to the idea board?"
          description={
            card.idea_id
              ? "It comes off the calendar and its idea goes back on the board, ready to plan again."
              : "It comes off the calendar and becomes a note on the idea board, with its title, hook, caption and visual idea as saved."
          }
          confirmLabel={move.isPending ? "Moving…" : "Move to idea board"}
          onConfirm={() => move.mutate()}
          busy={move.isPending}
        >
          {move.isError && (
            <p role="alert" className="text-center text-small text-spark">
              Couldn’t move it. Check your connection and try again.
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

function Field({
  label,
  action,
  children,
}: {
  label: string;
  /** right side of the label row ("Suggest hooks") */
  action?: ReactNode;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <label htmlFor={id} className="block mono-label text-muted">
          {label}
        </label>
        {action}
      </div>
      {children(id)}
    </div>
  );
}

function TextArea({
  id,
  value,
  onChange,
  minRows = false,
}: {
  id: string;
  value: string | null;
  onChange: (value: string) => void;
  /** taller to start with (caption) */
  minRows?: boolean;
}) {
  return (
    <textarea
      id={id}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      rows={minRows ? 3 : 1}
      className={`[field-sizing:content] w-full resize-none rounded-control border border-line bg-surface px-3.5 py-2.5 text-body outline-none focus:border-ink ${minRows ? "min-h-20" : "min-h-11"}`}
    />
  );
}

/** The form's fields for a card (or a new post on `newDate`). */
function fieldsFrom(card: CalendarCard | null, newDate: IsoDay): CardFields {
  return {
    date: card?.date ?? newDate,
    platform: card?.platform ?? null,
    format: card?.format ?? null,
    title: card?.title ?? "",
    hook: card?.hook ?? null,
    caption: card?.caption ?? null,
    visual_idea: card?.visual_idea ?? null,
    status: card?.status ?? "idea",
  };
}

/** "Ryan" from a profile (first name, else the email's start). */
function personName(p: { full_name: string | null; email: string } | null): string {
  return p?.full_name?.trim().split(/\s+/)[0] || p?.email.split("@")[0] || "Someone";
}
