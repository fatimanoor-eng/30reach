import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { PageHeader } from "../../app/PageHeader";
import { BlipScanning } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { LoadError } from "../../components/LoadError";
import { supabase } from "../../lib/supabase";
import { useClientPath } from "../../lib/useClient";
import { useCalendarCard } from "../calendar/cards-api";
import { ideaCardTitle } from "../ideas/idea-rules";
import { useQuery } from "@tanstack/react-query";
import { type PostSource, useStartPost } from "./useStartPost";

/**
 * /studio/new?card= | ?idea= | ?platform=&format= (from 19d, 09 "Make a visual", 19a "Make it"): Blip writes
 * the words for 4 options (one Groq call), then the post maker opens. A card that already has a draft opens it.
 */
export function StudioNewPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const path = useClientPath();
  const cardId = params.get("card");
  const ideaId = params.get("idea");
  const card = useCalendarCard(cardId);
  const idea = useQuery({
    queryKey: ["idea", ideaId],
    enabled: !!ideaId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ideas")
        .select("id, note, platform, format, source_snapshot")
        .eq("id", ideaId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const post = useStartPost();
  const started = useRef(false);

  const source: PostSource | null = cardId
    ? card.data
      ? {
          title: card.data.title || "Untitled",
          hook: card.data.hook,
          caption: card.data.caption,
          platform: card.data.platform,
          format: card.data.format,
          originCardId: card.data.id,
        }
      : null
    : ideaId
      ? idea.data
        ? {
            title: ideaCardTitle(idea.data as Parameters<typeof ideaCardTitle>[0]),
            caption: (idea.data.note as string | null) ?? "",
            platform: (idea.data.platform as string | null) ?? null,
            format: (idea.data.format as string | null) ?? null,
            ideaId: idea.data.id as string,
          }
        : null
      : {
          title: "New post",
          platform: params.get("platform"),
          format: params.get("format"),
        };

  // Start once, as soon as the card / idea and the brand have loaded.
  const latest = useRef({ source, start: post.start });
  useEffect(() => {
    latest.current = { source, start: post.start };
  });
  const canStart = !!source && post.ready;
  useEffect(() => {
    if (started.current || !canStart || !latest.current.source) return;
    started.current = true;
    void latest.current.start(latest.current.source);
  }, [canStart]);

  const missing =
    (cardId && card.isFetched && !card.data) || (ideaId && idea.isFetched && !idea.data);
  return (
    <>
      <PageHeader title="Studio" crumbs={["Studio", "New post"]} />
      {missing ? (
        <LoadError title="That card or idea is gone" onRetry={() => navigate(path("/studio"))} />
      ) : post.error ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-card border border-line bg-surface px-6 py-12 text-center"
        >
          <p className="text-body">{post.error}</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => navigate(path("/studio"))}>
              Back to Studio
            </Button>
            <Button onClick={() => source && void post.start(source)}>Try again</Button>
          </div>
        </div>
      ) : (
        <div
          aria-busy="true"
          aria-live="polite"
          className="flex flex-col items-center gap-4 rounded-card border border-line bg-surface px-6 py-16 text-center"
        >
          <BlipScanning className="h-auto w-24" />
          <p className="text-heading">Blip’s making 4 options…</p>
          <p className="text-body-sm text-muted">In the brand’s colours, fonts and voice.</p>
        </div>
      )}
    </>
  );
}
