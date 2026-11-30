import { useMemo } from "react";
import { useAuth } from "../../lib/auth/auth-context";
import { useTeam } from "../settings/settings-api";
import { mentionables } from "./mentions";

export const COMMENT_MAX = 1000;

/** The team you can @mention or send a card to (active people other than you). */
export function useMentionables() {
  const team = useTeam();
  const { user } = useAuth();
  return useMemo(() => mentionables(team.data ?? [], user?.id), [team.data, user?.id]);
}
