import { addDays, format, formatDistanceToNowStrict } from "date-fns";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { BlipIdle } from "../../components/blip/BlipPoses";
import { useClient, useClientPath } from "../../lib/useClient";
import { useCalendarCards } from "../calendar/cards-api";
import { eventsInRange } from "../calendar/events";
import { useEventRules } from "../calendar/useEventRules";
import { useIdeas } from "../ideas/ideas-api";
import { BlipComposer } from "./BlipComposer";
import { type ComposerSettings, DEFAULT_SETTINGS } from "./composer-settings";
import { type TurnInput, useChats, useScenesLeft } from "./chat-api";
import { ChatMenu } from "./ChatMenu";
import { useTakenStarts } from "./starts-api";
import { momentKey, nextIdea, nextMoment } from "./starts-logic";
import { useCardVisuals } from "./studio-api";
import { formatFor } from "./visual-spec";
import type { Platform } from "../../lib/platforms";

const day = (iso: string) => new Date(`${iso}T12:00:00`);

/**
 * 19m Studio · Blip, start (2 Dec 2026). Studio opens as a conversation: a big greeting, one composer and
 * three smart starts (calendar cards without visuals, a dated moment, an idea), then the client's recent
 * chats. Sending opens the conversation (19n) once Blip has answered.
 */
export function BlipStart() {
  const client = useClient();
  const clientId = client.data?.id;
  const short = client.data?.short_name?.trim() || client.data?.name || "";
  const navigate = useNavigate();
  const path = useClientPath();
  const [settings, setSettings] = useState<ComposerSettings>(DEFAULT_SETTINGS);
  const scenes = useScenesLeft();
  const chats = useChats(clientId, 5);

  // Smart starts.
  const today = format(new Date(), "yyyy-MM-dd");
  const soon = format(addDays(new Date(), 14), "yyyy-MM-dd");
  const cards = useCalendarCards(today, soon);
  const live = (cards.data ?? []).filter((c) => c.status !== "idea");
  const visuals = useCardVisuals(
    clientId,
    live.map((c) => c.id),
  );
  // 3 Dec: a card, idea or dated moment that already has a post isn't offered again.
  const taken = useTakenStarts(clientId);
  const t = taken.data;
  const needVisuals =
    (visuals.isFetched || !live.length) && t
      ? live.filter((c) => !visuals.data?.has(c.id) && !t.cards.has(c.id))
      : [];
  const rules = useEventRules();
  const moment = t
    ? nextMoment(
        eventsInRange(today, format(addDays(new Date(), 30), "yyyy-MM-dd"), new Map(), rules),
        today,
        t,
      )
    : undefined;
  const ideas = useIdeas();
  const idea = t ? nextIdea(ideas.data ?? [], t) : undefined;

  /** Live test (2 Dec): straight into the conversation; it shows the message and Blip thinking at once. */
  function send(
    message: string,
    extra: Partial<ComposerSettings> = {},
    link: { ideaId?: string; momentKey?: string } = {},
  ) {
    if (!clientId) return;
    const s = { ...settings, ...extra };
    const turn: TurnInput = {
      clientId,
      message,
      size: s.size,
      platform: s.platform,
      photo: s.photo,
      cardId: s.card?.id ?? null,
      inspiration: s.inspiration,
      ideaId: link.ideaId ?? null,
      momentKey: link.momentKey ?? null,
    };
    navigate(path("/studio/chat/new"), { state: { turn } });
  }

  const starts: { title: string; detail: string; go: () => void }[] = [];
  if (needVisuals.length) {
    const first = needVisuals[0];
    const more = needVisuals.length - 1;
    starts.push({
      title: `${needVisuals.length} card${needVisuals.length === 1 ? "" : "s"} need${needVisuals.length === 1 ? "s" : ""} visuals`,
      detail: `${format(day(first.date), "EEE d MMM")} · ${first.title}${more ? `, and ${more} more` : ""}`,
      go: () => {
        const { size } = formatFor(first.platform, first.format);
        const card = { id: first.id, date: first.date, title: first.title };
        const platform = (first.platform as Platform | null) ?? settings.platform;
        setSettings({ ...settings, card, size, platform });
        send(`A post for “${first.title}”`, { card, size, platform });
      },
    });
  }
  if (moment)
    starts.push({
      title: `${moment.name} post`,
      detail: `Coming up ${format(day(moment.start), "EEE d MMM")}`,
      go: () => send(`A ${moment.name} post`, {}, { momentKey: momentKey(moment) }),
    });
  if (idea?.note)
    starts.push({
      title: "A carousel from an idea",
      detail: `“${idea.note.trim().slice(0, 60)}”`,
      go: () => {
        setSettings({ ...settings, size: "4:5" });
        send(
          `A carousel from this idea: “${idea.note!.trim().slice(0, 200)}”`,
          {},
          { ideaId: idea.id },
        );
      },
    });

  return (
    <div
      data-blip-chat
      className="mx-auto flex w-full max-w-190 flex-col items-center gap-6 pt-6 pb-10 md:pt-20"
    >
      <BlipIdle className="h-auto w-12 md:w-14" />
      <h1 className="text-center text-title md:text-display">
        What are we making for {short} today?
      </h1>
      <div className="w-full">
        <BlipComposer
          placeholder="Describe a post, or pick a card from the calendar…"
          settings={settings}
          onSettings={setSettings}
          onSend={(m) => send(m)}
          busy={false}
          wait={null}
          onCancelWait={() => undefined}
          autoFocus
          large
        />
      </div>

      {starts.length > 0 && (
        <ul aria-label="Smart starts" className="grid w-full gap-3 md:grid-cols-3">
          {starts.map((s) => (
            <li key={s.title}>
              <button
                type="button"
                onClick={s.go}
                className="flex h-full min-h-18 w-full flex-col gap-1 rounded-card border border-line bg-surface px-4 py-3 text-left hover:border-ink/30 disabled:opacity-50"
              >
                <span className="text-body-sm font-medium">{s.title}</span>
                <span className="line-clamp-2 text-small text-muted">{s.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="text-center mono-label text-muted">
        On brand: {short}’s colours, fonts, voice and rules
        {scenes.data !== undefined ? ` · Scenes today ${scenes.data} left` : ""}
      </p>

      {(chats.data?.length ?? 0) > 0 && (
        <section aria-labelledby="recent-chats" className="w-full">
          <h2 id="recent-chats" className="mb-2 mono-label text-muted">
            Recent
          </h2>
          <ul className="flex flex-col">
            {chats.data!.map((c) => (
              <li
                key={c.id}
                className="flex items-center gap-1 border-t border-line first:border-t-0"
              >
                <Link
                  to={path(`/studio/chat/${c.id}`)}
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 hover:bg-soft"
                >
                  <span className="min-w-0 flex-1 truncate text-body-sm">
                    {c.title || "Untitled chat"}
                  </span>
                  <span className="shrink-0 mono-label text-muted">
                    {formatDistanceToNowStrict(new Date(c.updated_at), { addSuffix: true })}
                  </span>
                </Link>
                <ChatMenu chat={c} clientId={clientId} />
              </li>
            ))}
          </ul>
          <Link
            to={path("/studio/chats")}
            className="mt-2 inline-flex min-h-11 items-center text-body-sm font-medium underline md:min-h-8"
          >
            See all
          </Link>
        </section>
      )}
    </div>
  );
}
