// Design with Blip (2 Dec 2026): chats and messages (studio_chats / studio_messages, read by the team, written
// by design-chat), sending a turn, and "Scenes today N left" (usage_events, kind scene, since 00:00 UTC).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callFunction } from "../../lib/pulls/api";
import { supabase } from "../../lib/supabase";
import { type ChatMessage, type ChatRow, scenesLeft } from "./blip-logic";
import type { AssetRef, VisualSpec } from "./visual-spec";

export const chatsKey = (clientId: string | undefined) => ["studio_chats", clientId] as const;
export const messagesKey = (chatId: string | undefined) => ["studio_messages", chatId] as const;
export const scenesKey = ["scenes_today"] as const;

const CHAT_COLUMNS = "id, client_id, title, platform, size, visual_id, created_at, updated_at";
// Every column ("*"): works before and after the inspiration column arrives (migration 20261216).
const MESSAGE_COLUMNS = "*";

/** This client's chats, newest first ("Recent" on 19m). */
export function useChats(clientId: string | undefined, limit = 5) {
  return useQuery({
    queryKey: [...chatsKey(clientId), limit],
    enabled: !!clientId,
    queryFn: async (): Promise<ChatRow[]> => {
      const { data, error } = await supabase
        .from("studio_chats")
        .select(CHAT_COLUMNS)
        .eq("client_id", clientId!)
        .order("updated_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as ChatRow[];
    },
  });
}

export function useChat(chatId: string | undefined) {
  return useQuery({
    queryKey: ["studio_chat", chatId],
    enabled: !!chatId,
    queryFn: async (): Promise<ChatRow | null> => {
      const { data, error } = await supabase
        .from("studio_chats")
        .select(CHAT_COLUMNS)
        .eq("id", chatId!)
        .maybeSingle();
      if (error) throw error;
      return (data as ChatRow | null) ?? null;
    },
  });
}

export function useMessages(chatId: string | undefined) {
  return useQuery({
    queryKey: messagesKey(chatId),
    enabled: !!chatId,
    queryFn: async (): Promise<ChatMessage[]> => {
      const { data, error } = await supabase
        .from("studio_messages")
        .select(MESSAGE_COLUMNS)
        .eq("chat_id", chatId!)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as ChatMessage[];
    },
  });
}

/** Today's scenes left (UTC day), from our own usage log. */
export function useScenesLeft() {
  return useQuery({
    queryKey: scenesKey,
    staleTime: 60_000,
    queryFn: async (): Promise<number> => {
      const now = new Date();
      const start = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      ).toISOString();
      const { data, error } = await supabase
        .from("usage_events")
        .select("units")
        .eq("kind", "scene")
        .gte("created_at", start);
      // Before the migration (no units column) or a failed read: the full allowance.
      if (error) return scenesLeft(0);
      return scenesLeft((data ?? []).reduce((n, r) => n + (Number(r.units) || 0), 0));
    },
  });
}

export class TurnError extends Error {
  constructor(
    readonly code: string,
    readonly retryAfter?: number,
  ) {
    super(code);
    this.name = "TurnError";
  }
}

export type TurnInput = {
  clientId: string;
  chatId?: string | null;
  message: string;
  size: string;
  platform: string;
  photo?: AssetRef | null;
  cardId?: string | null;
  open?: { visualId: string; spec: VisualSpec } | null;
  /** Live test: an inspiration image (JPEG data URL, ≤ 768 px). */
  inspiration?: string | null;
};
export type TurnResult = {
  chatId: string;
  user: ChatMessage;
  blip: ChatMessage;
  scenesLeft: number;
};

/** One turn: design-chat answers; the chat's messages and the scenes count update in place. */
export function useSendTurn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: TurnInput): Promise<TurnResult> => {
      const res = await callFunction<TurnResult>("design-chat", {
        clientId: input.clientId,
        message: input.message,
        size: input.size,
        platform: input.platform,
        ...(input.chatId ? { chatId: input.chatId } : {}),
        ...(input.photo ? { photo: input.photo } : {}),
        ...(input.cardId ? { cardId: input.cardId } : {}),
        ...(input.open ? { open: input.open } : {}),
        ...(input.inspiration ? { inspiration: input.inspiration } : {}),
      });
      if (!res.ok)
        throw new TurnError(
          String(res.data?.error ?? (res.status === 0 ? "network" : "failed")),
          Number(res.data?.retryAfter) || undefined,
        );
      return res.data;
    },
    onSuccess: (r, input) => {
      queryClient.setQueryData<ChatMessage[]>(messagesKey(r.chatId), (old) => [
        ...(old ?? []).filter((m) => m.id !== r.user.id && m.id !== r.blip.id),
        r.user,
        r.blip,
      ]);
      queryClient.setQueryData(scenesKey, r.scenesLeft);
      void queryClient.invalidateQueries({ queryKey: chatsKey(input.clientId) });
    },
  });
}

/** The post open in a chat's canvas (kept so the chat reopens on it). */
export async function setChatVisual(chatId: string, visualId: string | null) {
  await supabase.from("studio_chats").update({ visual_id: visualId }).eq("id", chatId);
}

/** Plain words for a turn that didn't work. */
export function turnErrorText(e: unknown): string {
  const code = e instanceof TurnError ? e.code : "";
  if (code === "rate_limited") return "Blip needs a moment (Groq’s per-minute limit).";
  if (code === "network") return "Couldn’t reach Blip. Check your connection.";
  return "Blip couldn’t do that just now. Try again.";
}
