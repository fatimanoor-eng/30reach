import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { useToast } from "../../components/toast-context";
import { supabase } from "../../lib/supabase";
import { CREDITS_QUERY_KEY } from "../../lib/useCredits";
import {
  findFinish,
  FindInterrupted,
  type FindProgress,
  findResultToast,
  findTask,
  interruptedText,
  runFind,
} from "./community-find";

/** Task ids of a run that's already going (another tab, or a reload): Find posts carries it on. */
async function runTaskIds(runId: string): Promise<number[]> {
  const { data, error } = await supabase
    .from("community_tasks")
    .select("id")
    .eq("run_id", runId)
    .order("id");
  if (error) throw error;
  return (data ?? []).map((t) => t.id as number);
}

/**
 * Find posts for one client (Slice 19c): the cost dialog (like Refresh, 05), then community-start →
 * community-task × n → community-finish, then a toast. The loop keeps going if the person leaves the page
 * (the toast still shows); coming back while it runs, Find posts offers to carry it on.
 */
export function useFindPosts(clientId: string | null) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [progress, setProgress] = useState<FindProgress | null>(null);
  const driving = useRef(false);

  const drive = useCallback(
    async (runId: string, taskIds?: number[]) => {
      if (driving.current) return;
      driving.current = true;
      setDialogOpen(false);
      try {
        const ids = taskIds ?? (await runTaskIds(runId));
        const result = await runFind(
          runId,
          ids,
          { task: findTask, finish: findFinish },
          setProgress,
        );
        await Promise.all(
          [CREDITS_QUERY_KEY, ["watch-terms", clientId], ["community", clientId]].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.show(findResultToast(result));
      } catch (err) {
        toast.show({
          title: interruptedText(err instanceof FindInterrupted ? err.reason : "network"),
          pose: "error",
        });
      } finally {
        driving.current = false;
        setProgress(null);
      }
    },
    [clientId, queryClient, toast],
  );

  return {
    dialogOpen,
    open: () => setDialogOpen(true),
    close: () => setDialogOpen(false),
    running: progress !== null,
    progress,
    drive,
  };
}
