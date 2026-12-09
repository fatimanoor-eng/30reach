import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { useToast } from "../../components/toast-context";
import { supabase } from "../../lib/supabase";
import { CREDITS_QUERY_KEY } from "../../lib/useCredits";
import { communityKey } from "./community-api";
import {
  findFinish,
  FindInterrupted,
  type FindProgress,
  findResultToast,
  findTask,
  type FindTaskInfo,
  interruptedText,
  runFind,
} from "./community-find";
import { type CommunityPlatform, type TermKind, termLabel } from "./community-rules";

/** The searches of a run that's already going (another tab, or a reload): Find posts carries it on. */
async function runTasks(runId: string): Promise<FindTaskInfo[]> {
  const { data, error } = await supabase
    .from("community_tasks")
    .select("id, platform, terms")
    .eq("run_id", runId)
    .order("id");
  if (error) throw error;
  return (data ?? []).map((t) => ({
    id: t.id as number,
    platform: t.platform as CommunityPlatform,
    terms: ((t.terms ?? []) as { kind: TermKind; term: string }[]).map(termLabel),
  }));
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
  const [tasks, setTasks] = useState<FindTaskInfo[]>([]);
  const driving = useRef(false);

  const drive = useCallback(
    async (runId: string, started?: FindTaskInfo[]) => {
      if (driving.current) return;
      driving.current = true;
      setDialogOpen(false);
      // The checklist shows at once; a resumed run reads its searches first.
      setProgress({ done: 0, total: started?.length ?? 0, newPosts: 0, credits: 0, tasks: {} });
      try {
        const list = started?.length ? started : await runTasks(runId);
        setTasks(list);
        let shown = 0;
        const result = await runFind(
          runId,
          list.map((t) => t.id),
          { task: findTask, finish: findFinish },
          (p) => {
            setProgress(p);
            // New posts fill in while it runs (9 Dec): refetch the feed when a search brought some.
            if (p.newPosts > shown) {
              shown = p.newPosts;
              void queryClient.invalidateQueries({
                queryKey: [...communityKey(clientId), "posts"],
              });
            }
          },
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
    /** The run's searches, in order (the checklist's rows). */
    tasks,
    drive,
  };
}
