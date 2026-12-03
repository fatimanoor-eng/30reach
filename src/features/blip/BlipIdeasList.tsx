import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "../../components/toast-context";
import type { SourcePost } from "../../lib/ai/ai-api";
import { addAiIdeaOnce } from "../ideas/ideas-api";

type Saved = { id: string } | "saving" | "error";

/**
 * Several ideas from Blip (3 Dec): each with its own "Add to board", plus "Add all (N)" with a short
 * confirmation of how many were added. Never a duplicate: an idea added already (here, or the same words
 * on the board from before) is reused, so pressing twice or Add all after one does nothing extra.
 */
export function BlipIdeasList({
  ideas,
  clientId,
  sources,
  onOpenIdea,
}: {
  ideas: string[];
  clientId: string | null;
  sources: SourcePost[];
  onOpenIdea: (ideaId: string) => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [saved, setSaved] = useState<Record<string, Saved>>({});
  const [busyAll, setBusyAll] = useState(false);
  const first = sources[0];

  async function add(idea: string): Promise<{ added: boolean } | null> {
    const now = saved[idea];
    if (!clientId || now === "saving") return null;
    if (now && typeof now === "object") return { added: false };
    setSaved((s) => ({ ...s, [idea]: "saving" }));
    try {
      const r = await addAiIdeaOnce(clientId, {
        kind: "ai",
        note: idea,
        tags: [],
        platform: first?.platform ?? null,
        source_post_id: first?.id ?? null,
        source_snapshot: {
          saved_from: "ask-blip",
          ...(first && {
            brand: first.brand,
            date: first.postedAt ?? undefined,
            url: first.url,
            format: first.format,
            likes: first.likes,
          }),
        },
      });
      setSaved((s) => ({ ...s, [idea]: { id: r.id } }));
      return { added: !r.existed };
    } catch {
      setSaved((s) => ({ ...s, [idea]: "error" }));
      return null;
    }
  }

  const waiting = ideas.filter((i) => typeof saved[i] !== "object");

  async function addAll() {
    setBusyAll(true);
    let added = 0;
    let there = 0;
    let failed = 0;
    for (const idea of waiting) {
      const r = await add(idea);
      if (!r) failed++;
      else if (r.added) added++;
      else there++;
    }
    setBusyAll(false);
    void queryClient.invalidateQueries({ queryKey: ["ideas"] });
    toast.show(
      failed
        ? {
            title: `Added ${added} of ${waiting.length}. Try again for the rest.`,
            pose: "error",
          }
        : {
            title: `Added ${added} ${added === 1 ? "idea" : "ideas"} to the board`,
            ...(there ? { detail: `${there} ${there === 1 ? "was" : "were"} there already.` } : {}),
            pose: "success",
          },
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <ul
        aria-label="Ideas"
        className="flex flex-col divide-y divide-line rounded-control border border-line"
      >
        {ideas.map((idea) => {
          const s = saved[idea];
          return (
            <li key={idea} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className="min-w-0 flex-1 text-body-sm">{idea}</span>
              {s && typeof s === "object" ? (
                <span className="inline-flex min-h-11 items-center gap-1.5 text-small font-medium text-fresh md:min-h-0">
                  Added ·
                  <button
                    type="button"
                    onClick={() => onOpenIdea(s.id)}
                    className="text-blue hover:underline"
                  >
                    Open
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    await add(idea);
                    void queryClient.invalidateQueries({ queryKey: ["ideas"] });
                  }}
                  disabled={s === "saving" || busyAll || !clientId}
                  aria-label={`Add to board: ${idea}`}
                  className="min-h-11 text-small font-medium text-blue hover:underline disabled:opacity-60 md:min-h-0"
                >
                  {s === "saving" ? "Adding…" : s === "error" ? "Try again" : "Add to board"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {waiting.length > 0 && (
        <button
          type="button"
          onClick={() => void addAll()}
          disabled={busyAll || !clientId}
          className="min-h-11 self-start text-small font-medium text-blue hover:underline disabled:opacity-60 md:min-h-0"
        >
          {busyAll
            ? "Adding…"
            : waiting.length === ideas.length
              ? `Add all ${ideas.length} to board`
              : `Add the other ${waiting.length}`}
        </button>
      )}
    </div>
  );
}
