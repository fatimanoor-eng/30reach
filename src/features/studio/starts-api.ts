// Smart starts (3 Dec 2026): which cards, ideas and dated moments already have a post. Only the columns needed
// (not the designs); before the private-chats migration there's no moment_key, so it asks again without it.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import { type Taken, takenBy, type TakenRow } from "./starts-logic";

export function useTakenStarts(clientId: string | undefined) {
  return useQuery({
    queryKey: ["visuals", "starts", clientId],
    enabled: !!clientId,
    queryFn: async (): Promise<Taken> => {
      const read = (cols: string) =>
        supabase.from("visuals").select(cols).eq("client_id", clientId!).limit(1000);
      let res = await read("card_id, origin_card_id, idea_id, moment_key");
      if (res.error) res = await read("card_id, origin_card_id, idea_id");
      if (res.error) throw res.error;
      return takenBy((res.data ?? []) as unknown as TakenRow[]);
    },
  });
}
