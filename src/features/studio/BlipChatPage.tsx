import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { ChevronLeft, History, Image as ImageIcon, Plus, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { BlipIdle, BlipThinking } from "../../components/blip/BlipPoses";
import { LoadError } from "../../components/LoadError";
import { ModalPresence } from "../../components/ModalPresence";
import { SkeletonCard } from "../../components/Skeleton";
import { useToast } from "../../components/toast-context";
import { Drawer } from "../../components/Drawer";
import type { Platform } from "../../lib/platforms";
import { useClient, useClientPath } from "../../lib/useClient";
import { MQ_DESKTOP_UP, useMediaQuery } from "../../lib/useMediaQuery";
import { useBrand, useBrandAssets } from "../brand/brand-api";
import { BlipCanvas } from "./BlipCanvas";
import { BlipComposer } from "./BlipComposer";
import { ChatsDrawer } from "./ChatsDrawer";
import { type ComposerSettings, DEFAULT_SETTINGS } from "./composer-settings";
import {
  type ChatMessage,
  type ChatRow,
  draftToSpec,
  formatOf,
  slidesTag,
  wantsCarousel,
} from "./blip-logic";
import { setChatStart, setChatVisual, type TurnInput, useChat, useMessages } from "./chat-api";
import { canvasMeasure } from "./render/measure";
import type { SizeId } from "./render/spec";
import { brandSnapshot, createVisual, useSaveVisual, useVisual, visualKey } from "./studio-api";
import { useBlipSend } from "./useBlipSend";
import type { VisualSpec } from "./visual-spec";
import { VisualThumb } from "./VisualThumb";

/**
 * 19n Studio · Blip, conversation (2 Dec 2026). The conversation is the main area; the composer stays at the
 * bottom with a soft fade. Blip answers in words and posts: 4 options inline with chips, or a change to the
 * open post (with Undo). Clicking a post opens it in the canvas (right on desktop; a drawer on tablet; full
 * screen on phones, M28d). Every request makes a new version of the open post.
 */
export function BlipChatRoute() {
  const { chatId } = useParams();
  const handover = (useLocation().state as { handover?: boolean } | null)?.handover;
  // A fresh page per chat (opening another one from Chat history), but not when "new" gets its address.
  return <BlipChatPage key={handover ? "new" : chatId} />;
}

function BlipChatPage() {
  const { chatId: param } = useParams();
  // Live test (2 Dec): 19m hands its first message over at once (/studio/chat/new + the turn in the
  // route state); the chat's own address replaces "new" once Blip has answered. No grey flash.
  const isNew = param === "new";
  const chatId = isNew ? undefined : param;
  const location = useLocation();
  const startTurn = (location.state as { turn?: TurnInput } | null)?.turn;
  const client = useClient();
  const clientId = client.data?.id;
  const short = client.data?.short_name?.trim() || client.data?.name || "";
  const path = useClientPath();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const desktop = useMediaQuery(MQ_DESKTOP_UP);
  const chat = useChat(chatId);
  const messages = useMessages(chatId);
  const visual = useVisual(chat.data?.visual_id ?? undefined);
  const save = useSaveVisual(visual.data?.id);
  const brand = useBrand(clientId);
  const assets = useBrandAssets(clientId);
  const [settings, setSettings] = useState<ComposerSettings>(() =>
    startTurn
      ? {
          ...DEFAULT_SETTINGS,
          platform: startTurn.platform as Platform,
          size: startTurn.size as SizeId,
        }
      : DEFAULT_SETTINGS,
  );
  const [picked, setPicked] = useState<{ message: string; index: number } | null>(null);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  // The chat's platform and size, once.
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!chat.data || loadedFor.current === chat.data.id) return;
    loadedFor.current = chat.data.id;
    setSettings((s) => ({
      ...s,
      platform: (chat.data!.platform as Platform | null) ?? s.platform,
      size: chat.data!.size ?? s.size,
    }));
  }, [chat.data]);

  const snapshot = useMemo(() => {
    const b = brand.data;
    if (!b) return null;
    const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
    return brandSnapshot(b, short, logos, client.data?.logo_path ?? null);
  }, [brand.data, assets.data, short, client.data?.logo_path]);

  const optionSpec = (m: ChatMessage, i: number): VisualSpec | null =>
    m.options?.[i] && snapshot
      ? draftToSpec(
          m.options[i],
          { size: (chat.data?.size as SizeId) ?? settings.size, brand: snapshot },
          canvasMeasure,
        )
      : null;

  /** Open option i of a message in the canvas: a new post, or a new version of the one it opened before. */
  async function openOption(m: ChatMessage, i: number, show = true) {
    const spec = optionSpec(m, i);
    if (!spec || !chat.data || !clientId) return;
    setPicked({ message: m.id, index: i });
    // Phones and tablets: the canvas opens on a tap only (M28d), not when Blip's first options arrive.
    if (!desktop && show) setCanvasOpen(true);
    const open = visual.data;
    try {
      // A posted post is locked (S4): an option then starts a new post instead.
      if (open && open.status !== "posted" && new Date(open.created_at) >= new Date(m.created_at)) {
        // Already the open post: just show it (no new version).
        if (JSON.stringify(open.spec) === JSON.stringify(spec)) return;
        await save.mutateAsync({ spec, reason: "option", note: `picked option ${i + 1}` });
      } else {
        const row = await createVisual({
          client_id: clientId,
          title: chat.data.title.slice(0, 120) || "Post",
          platform: settings.platform,
          format: formatOf(spec),
          spec,
          why: null,
          origin_card_id: settings.card?.id ?? null,
          // Private chats (3 Dec): only you see it until it's attached to a card or sent for review.
          shared: false,
          idea_id: chat.data.idea_id ?? null,
          moment_key: chat.data.moment_key ?? null,
        });
        queryClient.setQueryData(visualKey(row.id), row);
        await setChatVisual(chat.data.id, row.id);
        await queryClient.invalidateQueries({ queryKey: ["studio_chat", chat.data.id] });
      }
    } catch {
      toast.show({ title: "Couldn’t open that post. Try again.", pose: "error" });
    }
  }

  const blip = useBlipSend((r, input) => {
    if (isNew) {
      const now = new Date().toISOString();
      const row: ChatRow = {
        id: r.chatId,
        client_id: input.clientId,
        title: input.message.slice(0, 60),
        platform: input.platform,
        size: input.size as SizeId,
        visual_id: null,
        idea_id: input.ideaId ?? null,
        moment_key: input.momentKey ?? null,
        created_at: now,
        updated_at: now,
      };
      queryClient.setQueryData(["studio_chat", r.chatId], row);
      // A smart start: the post made here is linked to its idea / moment (that start then hides).
      void setChatStart(r.chatId, { ideaId: input.ideaId, momentKey: input.momentKey });
      navigate(path(`/studio/chat/${r.chatId}`), { replace: true, state: { handover: true } });
      return;
    }
    const m = r.blip;
    const open = visual.data;
    if (m.change && open && m.visual_id === open.id && snapshot) {
      const spec = draftToSpec(
        m.change,
        { size: open.spec.size, brand: open.spec.brand },
        canvasMeasure,
      );
      save.mutate(
        { spec, reason: "blip", note: input.message.slice(0, 120) },
        {
          onError: (e) =>
            toast.show(
              e instanceof Error && e.message === "visual_posted"
                ? {
                    title: "This post is posted, so it’s locked.",
                    detail: "Make a copy to change it.",
                    pose: "error",
                  }
                : { title: "Couldn’t save Blip’s change. Try again.", pose: "error" },
            ),
        },
      );
    }
  });

  // A new chat: send 19m's message once (no message to send → back to Studio).
  const started = useRef(false);
  useEffect(() => {
    if (!isNew || started.current || !clientId) return;
    started.current = true;
    if (!startTurn) {
      navigate(path("/studio"), { replace: true });
      return;
    }
    blip.send(startTurn);
    // once, on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, clientId]);

  // No post open yet (a new chat, or its first options arrived from 19m): option 1 becomes the post.
  const autoOpened = useRef<string | null>(null);
  const latest = messages.data?.at(-1);
  useEffect(() => {
    if (!chat.data || chat.data.visual_id || !snapshot || !latest?.options?.length) return;
    if (autoOpened.current === latest.id) return;
    autoOpened.current = latest.id;
    void openOption(latest, 0, false);
    // openOption reads the latest state; this runs once per options message
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.data, snapshot, latest]);

  function send(message: string) {
    if (!clientId || !chatId) return;
    const open = visual.data;
    blip.send({
      clientId,
      chatId,
      message,
      size: settings.size,
      platform: settings.platform,
      photo: settings.photo,
      cardId: settings.card?.id ?? null,
      open: open ? { visualId: open.id, spec: open.spec } : null,
      inspiration: settings.inspiration,
    });
    setSettings((s) => ({ ...s, photo: null, inspiration: null }));
  }

  function undo(m: ChatMessage, asked: string) {
    if (!m.before || !visual.data || m.visual_id !== visual.data.id) return;
    save.mutate(
      { spec: m.before, reason: "restore", note: `undid “${asked.slice(0, 80)}”` },
      {
        onSuccess: () =>
          toast.show({ title: "Undone", detail: "The post is back as it was.", pose: "success" }),
        onError: () => toast.show({ title: "Couldn’t undo. Try again.", pose: "error" }),
      },
    );
  }

  const list = messages.data ?? [];
  const count = list.length + (blip.pending ? 1 : 0);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, blip.thinking]);

  if (!isNew && (chat.isError || messages.isError))
    return <LoadError title="Couldn’t load this chat" onRetry={() => void messages.refetch()} />;
  if (!isNew && (chat.isPending || messages.isPending))
    return (
      <div aria-busy="true" aria-label="Loading the chat" className="flex flex-col gap-4">
        <SkeletonCard className="h-16" />
        <SkeletonCard className="h-56" />
      </div>
    );
  if (!isNew && !chat.data)
    return (
      <LoadError
        title="This chat isn’t here any more"
        text="It may have been deleted. Start a new one in Studio."
        onRetry={() => navigate(path("/studio"))}
      />
    );

  const lastOptions = [...list].reverse().find((m) => m.options?.length);
  const carouselAsked = wantsCarousel(blip.pending?.message ?? "");
  const canvas =
    visual.data && snapshot ? (
      <BlipCanvas
        row={visual.data}
        option={picked && lastOptions?.id === picked.message ? picked.index + 1 : null}
        chatId={chatId}
      />
    ) : null;

  const thread = (
    <ol aria-label="Conversation" className="flex flex-col gap-6">
      {list.map((m, i) =>
        m.role === "user" ? (
          <UserBubble
            key={m.id}
            text={m.body}
            note={m.inspiration?.mood ? `Inspiration · ${m.inspiration.mood}` : null}
          />
        ) : (
          <li key={m.id} className="flex gap-3">
            <BlipAvatar />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <p className="text-body">{m.body}</p>
              {m.options && m.options.length > 0 && snapshot && (
                <ul
                  aria-label="Options"
                  className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-4 md:overflow-visible md:px-0"
                >
                  {m.options.map((_, k) => {
                    const spec = optionSpec(m, k)!;
                    const on = picked?.message === m.id && picked.index === k;
                    const tag = slidesTag(spec.slides.length);
                    return (
                      <li key={k} className="w-[62%] shrink-0 snap-start md:w-auto">
                        <button
                          type="button"
                          aria-pressed={on}
                          aria-label={`Option ${k + 1}: ${spec.slides[0].headline}${tag ? `, ${tag}` : ""}`}
                          onClick={() => void openOption(m, k)}
                          className={`relative block w-full rounded-tile p-1 ${on ? "ring-2 ring-ink" : "ring-1 ring-line hover:ring-ink/40"}`}
                        >
                          <VisualThumb spec={spec} className="overflow-hidden rounded-md" />
                          {/* Live test (3 Dec): a carousel's option shows its cover and how many slides. */}
                          {tag && (
                            <span
                              aria-hidden="true"
                              className="absolute top-3 right-3 rounded-sm bg-surface/90 px-1.5 py-0.5 mono-label text-ink"
                            >
                              {tag}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {m.change && m.visual_id && visual.data?.id === m.visual_id && m.before && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => undo(m, list[i - 1]?.body ?? "")}
                    disabled={save.isPending}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-small font-medium disabled:opacity-40 md:min-h-8"
                  >
                    <Undo2 size={14} aria-hidden="true" />
                    Undo
                  </button>
                  {!desktop && (
                    <button
                      type="button"
                      onClick={() => setCanvasOpen(true)}
                      className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-3 text-small font-medium md:min-h-8"
                    >
                      See the post
                    </button>
                  )}
                </div>
              )}
              {!!m.chips?.length && i === list.length - 1 && (
                <div className="flex flex-wrap gap-2">
                  {m.chips.map((c) => (
                    <button
                      key={c}
                      type="button"
                      disabled={blip.busy}
                      onClick={() =>
                        /^use this/i.test(c) && m.options?.length
                          ? void openOption(m, picked?.message === m.id ? picked.index : 0)
                          : send(c)
                      }
                      className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-4 text-body-sm font-medium hover:border-ink/30 disabled:opacity-40 md:min-h-9"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </li>
        ),
      )}
      {blip.pending && (
        <UserBubble text={blip.pending.message} image={blip.pending.inspiration ?? null} />
      )}
      {(blip.thinking || blip.wait !== null || blip.error) && (
        <li className="flex gap-3" role="status" aria-live="polite">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface">
            <BlipThinking className="h-auto w-5" still={!!blip.error} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <p className="text-body text-muted">
              {blip.error ? (
                <>
                  {blip.error}{" "}
                  <button
                    type="button"
                    className="font-medium text-ink underline"
                    onClick={blip.retry}
                  >
                    Try again
                  </button>
                </>
              ) : /scene|background|picture|photo of/i.test(blip.pending?.message ?? "") ? (
                `Making a scene in ${short}’s palette…`
              ) : visual.data ? (
                "Updating the post…"
              ) : carouselAsked ? (
                "Designing 2 carousels…"
              ) : (
                "Designing 4 options…"
              )}
            </p>
            {!blip.error && !visual.data && (
              // The 4 options' places while Blip designs them (the same grid as the options).
              <ul
                aria-hidden="true"
                className="-mx-4 flex gap-3 overflow-hidden px-4 md:mx-0 md:grid md:grid-cols-4 md:px-0"
              >
                {(carouselAsked ? [0, 1] : [0, 1, 2, 3]).map((k) => (
                  <li key={k} className="w-[62%] shrink-0 md:w-auto">
                    <div
                      className="w-full animate-pulse rounded-tile bg-soft motion-reduce:animate-none"
                      style={{ aspectRatio: ASPECT[settings.size] }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </li>
      )}
    </ol>
  );

  return (
    <div className="flex gap-8" data-blip-chat>
      {/* Live test (2 Dec): at least the screen's height (minus the shell's bars and padding), so the
          composer sits at the bottom even with one message; sticky when the chat is longer. */}
      <div className="flex min-h-[calc(100dvh-14rem)] min-w-0 flex-1 flex-col md:min-h-[calc(100dvh-4rem)] xl:min-h-[calc(100dvh-5rem)]">
        {/* Chat history (2 Dec): the history icon opens this client's chats at every size. */}
        <div className="mb-4 flex items-center justify-between gap-2 xl:mb-2 xl:justify-end">
          {!desktop && (
            <Link
              to={path("/studio")}
              className="-ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-body-sm text-muted hover:text-ink"
            >
              <ChevronLeft size={16} aria-hidden="true" />
              Studio
            </Link>
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Chat history"
              title="Chat history"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex size-11 items-center justify-center rounded-control text-muted hover:bg-soft hover:text-ink md:size-10"
            >
              <History size={18} aria-hidden="true" />
            </button>
            {!desktop && (
              <Link
                to={path("/studio")}
                className="inline-flex min-h-11 items-center gap-1 px-2 text-body-sm text-muted hover:text-ink"
              >
                <Plus size={16} aria-hidden="true" />
                New chat
              </Link>
            )}
          </div>
        </div>
        <div className="mx-auto w-full max-w-170 flex-1">
          <h1 className="sr-only">{chat.data?.title || "Chat with Blip"}</h1>
          {thread}
          <div ref={bottom} />
        </div>
        <div className="sticky bottom-[calc(--spacing(16)+env(safe-area-inset-bottom))] z-10 mx-auto mt-auto w-full max-w-170 bg-gradient-to-t from-bg from-70% to-transparent pt-6 pb-3 md:bottom-0 md:pb-6">
          <BlipComposer
            placeholder="Ask for a change: bigger, warmer, new words…"
            settings={settings}
            onSettings={setSettings}
            onSend={send}
            busy={blip.busy}
            wait={blip.wait}
            waitTotal={blip.waitTotal}
            onCancelWait={blip.cancel}
          />
        </div>
      </div>
      {desktop && canvas && (
        <aside aria-label="The post" className="sticky top-6 w-100 shrink-0 self-start">
          {canvas}
        </aside>
      )}
      {!desktop && (
        <ModalPresence open={canvasOpen && !!canvas}>
          <Drawer
            open={canvasOpen && !!canvas}
            onClose={() => setCanvasOpen(false)}
            title={
              visual.data ? `Post · ${format(new Date(visual.data.updated_at), "d MMM")}` : "Post"
            }
            backLabel="Chat"
          >
            {canvas}
          </Drawer>
        </ModalPresence>
      )}
      <ModalPresence open={historyOpen}>
        <ChatsDrawer
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          clientId={clientId}
          currentId={chatId}
        />
      </ModalPresence>
    </div>
  );
}

const ASPECT: Record<SizeId, string> = {
  "4:5": "4 / 5",
  "1:1": "1 / 1",
  "9:16": "9 / 16",
  "16:9": "16 / 9",
  doc: "4 / 5",
};

function UserBubble({
  text,
  note = null,
  image = null,
}: {
  text: string;
  /** "Inspiration · minimalist, stark" (the image itself isn't kept). */
  note?: string | null;
  /** While it's being sent: the inspiration image itself. */
  image?: string | null;
}) {
  return (
    <li className="flex flex-col items-end gap-1.5">
      {image && (
        <img
          src={image}
          alt="Inspiration image"
          className="w-28 rounded-control object-cover ring-1 ring-line"
        />
      )}
      <p className="max-w-[85%] rounded-card bg-soft px-4 py-2.5 text-body">{text}</p>
      {note && (
        <span className="inline-flex items-center gap-1 text-small text-muted">
          <ImageIcon size={12} aria-hidden="true" />
          {note}
        </span>
      )}
    </li>
  );
}

function BlipAvatar() {
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface"
    >
      <BlipIdle className="h-auto w-5" still />
    </span>
  );
}
