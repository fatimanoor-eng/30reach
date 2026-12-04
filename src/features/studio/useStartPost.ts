// Studio S2: making a new post (19d "Make options", 09 "Make a visual", 19a "Make it"). One Groq call for the
// words; the 4 options, alt text and "Why this post" are made in code; the post is saved as a draft.
import { useLocation, useNavigate } from "react-router";
import { useState } from "react";
import { supabase } from "../../lib/supabase";
import { useClient, useClientPath } from "../../lib/useClient";
import { useCompetitors } from "../../lib/useCompetitors";
import { useLogoUrl } from "../clients/clients-api";
import { useBrand, useBrandAssets } from "../brand/brand-api";
import { usePullPosts, useSavedPulls } from "../overview/useOverviewData";
import { canvasMeasure } from "./render/measure";
import { brandSnapshot, createVisual, makeOptions, OptionsError } from "./studio-api";
import { altText, buildOptions, formatFor, whyThisPost } from "./visual-spec";

export type PostSource = {
  title: string;
  hook?: string | null;
  caption?: string | null;
  platform: string | null;
  /** The card's / idea's format ("carousel", "reel"…). */
  format: string | null;
  originCardId?: string | null;
  ideaId?: string | null;
};

export function useStartPost() {
  const client = useClient();
  const clientId = client.data?.id;
  const brand = useBrand(clientId);
  const assets = useBrandAssets(clientId);
  const competitors = useCompetitors();
  const pulls = useSavedPulls();
  const posts = usePullPosts(pulls.data?.latest?.id);
  const clientLogo = useLogoUrl(client.data?.logo_path);
  const navigate = useNavigate();
  // The page it was started from (a calendar card…) stays the back link's target on the post (4 Dec).
  const location = useLocation();
  const path = useClientPath();
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({
    busy: false,
    error: null,
  });
  const name = client.data?.short_name?.trim() || client.data?.name || "";
  const ready = !!clientId && brand.isFetched && assets.isFetched && !clientLogo.isLoading;

  async function start(src: PostSource): Promise<void> {
    const b = brand.data;
    if (!clientId || !b) return;
    setState({ busy: true, error: null });
    try {
      // A draft made from this card earlier (not attached yet): carry on with it, no second Groq call.
      if (src.originCardId) {
        const { data } = await supabase
          .from("visuals")
          .select("id")
          .eq("origin_card_id", src.originCardId)
          .order("created_at", { ascending: false })
          .limit(1);
        if (data?.[0]) {
          navigate(path(`/studio/${data[0].id}`), { replace: true, state: location.state });
          return;
        }
      }
      const { format, size } = formatFor(src.platform, src.format);
      const text = await makeOptions({
        clientId,
        title: src.title,
        hook: src.hook,
        caption: src.caption,
        platform: src.platform,
        format,
      });
      const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
      const photo = (assets.data ?? []).find((a) => a.kind === "photo");
      const snap = brandSnapshot(b, name, logos, client.data?.logo_path ?? null);
      const [first] = buildOptions(text, {
        size,
        format,
        brand: snap,
        photo: photo ? { bucket: photo.bucket, path: photo.path } : null,
      });
      const spec = {
        ...first,
        slides: first.slides.map((s, i) => ({ ...s, alt: altText(first, i, canvasMeasure) })),
      };
      const names = new Map(
        (competitors.data ?? []).map((c) => [c.id, c.short_name?.trim() || c.name]),
      );
      const why = whyThisPost(
        posts.data ?? [],
        names,
        { platform: src.platform, format: src.format },
        name,
        text.pillar || null,
      );
      const row = await createVisual({
        client_id: clientId,
        origin_card_id: src.originCardId ?? null,
        idea_id: src.ideaId ?? null,
        title: src.title.slice(0, 120),
        platform: src.platform,
        format,
        spec,
        why,
      });
      navigate(path(`/studio/${row.id}`), { replace: true, state: location.state });
    } catch (e) {
      setState({
        busy: false,
        error:
          e instanceof OptionsError && e.code === "rate_limited"
            ? "Groq asked Blip to slow down. Try again in a minute."
            : "Blip couldn’t make the options just now. Try again.",
      });
      return;
    }
    setState({ busy: false, error: null });
  }

  return { start, ready, ...state };
}
