// Slice 17c: client settings, archive / restore, permanent delete, manual Add client.
// Writes go straight to the tables (RLS: team full access on clients / client_platforms / client-logos);
// only the permanent delete needs an Edge Function (storage files + the row, `delete-client`).
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useAuth } from "../../lib/auth/auth-context";
import {
  type ContentRule,
  fitWordmark,
  initialsFor,
  manualPlatformRows,
  slugify,
  uniqueSlug,
  WORDMARK_BYTES,
} from "../../lib/client-rules";
import type { Platform } from "../../lib/platforms";
import type { ClientSummary } from "../../lib/client-path";
import { callFunction } from "../../lib/pulls/api";
import { isSiteTaken } from "../../lib/site-match";
import { supabase } from "../../lib/supabase";
import { compressImage, imageExtension } from "../ideas/compress-image";

export type ClientDetails = {
  id: string;
  slug: string;
  name: string;
  short_name: string | null;
  aliases: string[];
  website: string | null;
  description: string | null;
  /** Round D: shown on Review's profile previews, cut per platform (≤ 150). */
  bio: string | null;
  industry: string | null;
  audience: string | null;
  country: string;
  language: string;
  initials: string | null;
  brand_color: string | null;
  logo_path: string | null;
  /** Round E: the wide logo on the client's review page (null: square logo + name). */
  wordmark_path: string | null;
  regulated: string[];
  audience_is_kids: boolean;
  health_months: boolean;
  content_rules: ContentRule[];
  is_demo: boolean;
  archived_at: string | null;
  archived_by: string | null;
};

export type ClientPlatformRow = {
  platform: string;
  state: "on" | "off";
  source: "website" | "team";
  account_url: string | null;
  account_handle: string | null;
};

const DETAILS =
  "id, slug, name, short_name, aliases, website, description, bio, industry, audience, country, language, initials, brand_color, logo_path, wordmark_path, regulated, audience_is_kids, health_months, content_rules, is_demo, archived_at, archived_by";

export const detailsKey = (id: string | undefined) => ["client-details", id] as const;
export const platformRowsKey = (id: string | undefined) => ["client_platform_rows", id] as const;

/** Everything Client settings shows (16 / M19). */
export function useClientDetails(clientId: string | undefined) {
  return useQuery({
    queryKey: detailsKey(clientId),
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select(DETAILS)
        .eq("id", clientId!)
        .single();
      if (error) throw error;
      const d = data as ClientDetails;
      return { ...d, content_rules: Array.isArray(d.content_rules) ? d.content_rules : [] };
    },
  });
}

export function usePlatformRows(clientId: string | undefined) {
  return useQuery({
    queryKey: platformRowsKey(clientId),
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_platforms")
        .select("platform, state, source, account_url, account_handle")
        .eq("client_id", clientId!);
      if (error) throw error;
      return (data ?? []) as ClientPlatformRow[];
    },
  });
}

/** Everything that shows a client: the switcher, the URL client, settings, tracked platforms. */
export function invalidateClient(queryClient: QueryClient, clientId?: string) {
  void queryClient.invalidateQueries({ queryKey: ["clients"] });
  void queryClient.invalidateQueries({ queryKey: ["client"] });
  if (clientId) {
    void queryClient.invalidateQueries({ queryKey: detailsKey(clientId) });
    void queryClient.invalidateQueries({ queryKey: platformRowsKey(clientId) });
    void queryClient.invalidateQueries({ queryKey: ["client_platforms", clientId] });
  }
}

/**
 * After a restore: mark the client active in the cache at once, before its refetch lands. Otherwise the
 * shell opens it from a cached "archived" copy and sends you straight back out (UI fixes, 25 Nov).
 */
export function markRestored(queryClient: QueryClient, client: Pick<ClientSummary, "id" | "slug">) {
  const active = <T extends Pick<ClientSummary, "id">>(c: T): T =>
    c.id === client.id ? { ...c, archived_at: null, archived_by: null } : c;
  queryClient.setQueryData<ClientSummary | null>(["client", client.slug], (c) =>
    c ? active(c) : c,
  );
  queryClient.setQueryData<ClientSummary[]>(["clients"], (list) => list?.map(active));
}

export type ClientPatch = Partial<
  Pick<
    ClientDetails,
    | "name"
    | "short_name"
    | "aliases"
    | "website"
    | "description"
    | "bio"
    | "industry"
    | "country"
    | "language"
    | "initials"
    | "brand_color"
    | "logo_path"
    | "wordmark_path"
    | "regulated"
    | "audience_is_kids"
    | "health_months"
    | "content_rules"
  >
>;

/** Save fields on the client (the slug never changes, so links keep working after a rename). */
export function useUpdateClient(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: ClientPatch) => {
      const { error } = await supabase.from("clients").update(patch).eq("id", clientId!);
      if (error) throw error;
    },
    onSuccess: () => invalidateClient(queryClient, clientId),
  });
}

/**
 * Switch a team platform on / off (website-linked ones are always on: a check in the database refuses
 * turning them off). A supported platform without a row gets a team row.
 */
export function useSetPlatform(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ platform, on }: { platform: string; on: boolean }) => {
      const { error } = await supabase
        .from("client_platforms")
        .upsert(
          { client_id: clientId!, platform, state: on ? "on" : "off", source: "team" },
          { onConflict: "client_id,platform", ignoreDuplicates: false },
        );
      if (error) throw error;
    },
    onSuccess: () => invalidateClient(queryClient, clientId),
  });
}

/** Archive (16b) or restore (16c). Archived clients keep all their data. */
/**
 * Duplicate clients (4 Dec 2026): the client that uses this website right now, from the database (not the
 * list this browser loaded a while ago). Archived ones count, the Demo client doesn't. `exceptId`: the
 * client being edited. Null when it's free, or when the check itself failed (the database's unique rule
 * still refuses a duplicate at Create / Save).
 */
export async function clientForSite(
  website: string,
  exceptId?: string,
): Promise<Pick<ClientSummary, "id" | "slug" | "name" | "archived_at"> | null> {
  const { data, error } = await supabase.rpc("client_for_site", {
    p_url: website,
    p_except: exceptId ?? null,
  });
  if (error) return null;
  return ((data ?? []) as Pick<ClientSummary, "id" | "slug" | "name" | "archived_at">[])[0] ?? null;
}

export async function setArchived(clientId: string, archived: boolean, userId: string | null) {
  const { error } = await supabase
    .from("clients")
    .update(
      archived
        ? { archived_at: new Date().toISOString(), archived_by: userId }
        : { archived_at: null, archived_by: null },
    )
    .eq("id", clientId);
  if (error) throw error;
}

export class DeleteClientError extends Error {
  constructor(public code: "running" | "not_archived" | "failed") {
    super(code);
  }
}

/** Permanent delete (16d): `delete-client` removes the files, then the row (everything cascades). */
export async function deleteClient(clientId: string, confirmName: string) {
  const res = await callFunction<{ deleted: boolean; name: string }>("delete-client", {
    clientId,
    confirmName,
  });
  if (res.ok) return res.data;
  const code = res.data?.error;
  if (code === "pull_running") throw new DeleteClientError("running");
  if (code === "not_archived") throw new DeleteClientError("not_archived");
  throw new DeleteClientError("failed");
}

export type ClientCounts = {
  competitors: number;
  pulls: number;
  posts: number;
  ideas: number;
  cards: number;
};

/** What a permanent delete removes (16d reads them out). Counted when the dialog opens. */
export function useClientCounts(clientId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["client-counts", clientId],
    enabled: enabled && !!clientId,
    staleTime: 0,
    queryFn: async (): Promise<ClientCounts> => {
      const count = async (table: string, saved = false) => {
        let q = supabase
          .from(table)
          .select("id", { count: "exact", head: true })
          .eq("client_id", clientId!);
        if (saved) q = q.eq("is_test", false).in("status", ["done", "partial"]);
        // Self-audit (2 Dec): the client's own row isn't one of "its competitors".
        if (table === "competitors") q = q.eq("is_self", false);
        const { count: n, error } = await q;
        if (error) throw error;
        return n ?? 0;
      };
      const [competitors, pulls, posts, ideas, cards] = await Promise.all([
        count("competitors"),
        count("pulls", true),
        count("posts"),
        count("ideas"),
        count("calendar_cards"),
      ]);
      return { competitors, pulls, posts, ideas, cards };
    },
  });
}

/** Archived clients' "· Fatima" (16c): names of whoever archived them, by profile id. */
export function useProfileNames(ids: string[]) {
  const { status } = useAuth();
  const unique = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["profile-names", ...unique],
    enabled: status === "team" && unique.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, email")
        .in("id", unique);
      if (error) throw error;
      return new Map(
        ((data ?? []) as { id: string; full_name: string | null; email: string | null }[]).map(
          (p) => [p.id, p],
        ),
      );
    },
  });
}

/** Logo: compressed (rasters → WebP ≤ 200 KB, CLAUDE.md rule 8; SVG kept as is, ≤ 200 KB). */
export async function uploadLogo(clientId: string, file: File): Promise<string> {
  let blob: Blob = file;
  let ext = "svg";
  if (file.type === "image/svg+xml") {
    if (file.size > 200 * 1024) throw new Error("too_big");
  } else {
    const compressed = await compressImage(file);
    blob = compressed.blob;
    ext = imageExtension(compressed.blob.type);
  }
  const path = `${clientId}/logo-${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from("client-logos")
    .upload(path, blob, { contentType: blob.type || file.type, upsert: false });
  if (error) throw error;
  return path;
}

/**
 * Round E: the client's wide logo. An SVG (≤ 200 KB) is kept as it is; anything else is drawn at most 640 × 96 px
 * and saved as a PNG (see-through stays see-through). Over 200 KB either way: "too_big".
 */
export async function uploadWordmark(clientId: string, file: File): Promise<string> {
  let blob: Blob = file;
  let ext = "svg";
  if (file.type !== "image/svg+xml") {
    const bitmap = await createImageBitmap(file);
    const size = fitWordmark(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("unreadable");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("unreadable");
    blob = png;
    ext = "png";
  }
  if (blob.size > WORDMARK_BYTES) throw new Error("too_big");
  const path = `${clientId}/wordmark-${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from("client-logos")
    .upload(path, blob, { contentType: blob.type || file.type, upsert: false });
  if (error) throw error;
  return path;
}

/** Signed URL for a logo in the private client-logos bucket (an hour; cached). */
export function useLogoUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ["client-logo", path],
    enabled: !!path,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from("client-logos")
        .createSignedUrl(path!, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

export type NewClient = {
  name: string;
  website: string;
  country: string;
  industry: string | null;
  accounts: Partial<Record<Platform, string | null>>;
};

/**
 * Manual Add client (15f): the client row (slug from the name, "-2" if taken; renaming later keeps it)
 * and its platforms. A clash with a slug someone just took is retried once.
 */
export async function createClient(input: NewClient, userId: string | null) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data: taken, error: slugError } = await supabase.from("clients").select("slug");
    if (slugError) throw slugError;
    const slug = uniqueSlug(
      slugify(input.name),
      ((taken ?? []) as { slug: string }[]).map((c) => c.slug),
    );
    const { data, error } = await supabase
      .from("clients")
      .insert({
        name: input.name,
        initials: initialsFor(input.name),
        slug,
        website: input.website,
        country: input.country,
        language: "en",
        industry: input.industry,
        created_by: userId,
      })
      .select("id, slug, name")
      .single();
    // A slug someone just took: try the next one. The website rule (one client per site) isn't retried.
    if (error?.code === "23505" && !isSiteTaken(error)) continue;
    if (error || !data) throw error ?? new Error("insert_failed");
    const client = data as { id: string; slug: string; name: string };
    const { error: platformsError } = await supabase
      .from("client_platforms")
      .insert(manualPlatformRows(input.accounts).map((r) => ({ ...r, client_id: client.id })));
    if (platformsError) {
      await supabase.from("clients").delete().eq("id", client.id); // nothing half-made
      throw platformsError;
    }
    return client;
  }
  throw new Error("slug_taken");
}

/** The Demo client (Slice 17f): create it, or replace its made-up data with fresh data dated from today. */
export function useResetDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await callFunction<{ slug: string; created: boolean }>("reset-demo", {});
      if (!res.ok) throw new Error("demo_failed");
      return res.data;
    },
    // Everything about the demo changed: clients, its pulls, posts, ideas, cards.
    onSuccess: () => void queryClient.invalidateQueries(),
  });
}

export type FetchLogoResult = {
  status: "ok" | "not_found";
  mark: boolean;
  /**
   * Where the mark came from: the website (a square icon ≥ 128 px), a Firecrawl read, the kept Instagram /
   * TikTok picture, or (4 Dec) their wordmark on a square in the brand's background colour.
   */
  from?: "site" | "firecrawl" | "instagram" | "tiktok" | "wordmark" | null;
  logos: number;
  full?: boolean;
  credits?: number;
  /** Nothing free worked: offer "Try with Firecrawl" (never run without a press). */
  canScrape?: boolean;
  scrapeCredits?: number;
};

/**
 * "Fetch logo again" (logo fix, 2 Dec; Brand page and Client settings): scan-site reads the homepage with a
 * plain fetch, then the profile picture the brand scan kept (both free), and updates the client's mark and
 * the brand's logos. No rescan. `{ firecrawl: true }` = the paid try (~1 credit) after a press.
 */
export function useFetchLogoAgain(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (opts?: { firecrawl?: boolean }): Promise<FetchLogoResult> => {
      const res = await callFunction<FetchLogoResult>("scan-site", {
        mode: "logo",
        clientId,
        ...(opts?.firecrawl ? { firecrawl: true } : {}),
      });
      if (!res.ok) throw new Error(String(res.data?.error ?? "failed"));
      return res.data;
    },
    onSuccess: () => {
      invalidateClient(queryClient, clientId);
      void queryClient.invalidateQueries({ queryKey: ["brand_assets", clientId] });
    },
  });
}

/** What the toast says after "Fetch logo again". */
export function fetchLogoMessage(r: FetchLogoResult): { title: string; detail?: string } {
  const added = r.logos === 1 ? "1 logo" : `${r.logos} logos`;
  const markLine =
    r.from === "instagram" || r.from === "tiktok"
      ? `Mark from their ${r.from === "instagram" ? "Instagram" : "TikTok"} picture`
      : r.from === "wordmark"
        ? "Mark: their wordmark on a square"
        : "Mark updated";
  const spent = r.credits ? ` · ${r.credits} credit${r.credits === 1 ? "" : "s"} used` : "";
  if (r.mark && r.logos)
    return { title: "Found their logo", detail: `${markLine} · ${added} added${spent}` };
  if (r.mark)
    return {
      title: "Found their logo",
      detail: `${markLine}${r.full ? " · the brand already has 3 logos" : ""}${spent}`,
    };
  if (r.logos) return { title: "Found their logo", detail: `${added} added${spent}` };
  if (r.canScrape)
    return {
      title: "Couldn’t find a logo for free",
      detail: `Firecrawl can try for ~${r.scrapeCredits ?? 1} credit, or upload one instead.`,
    };
  return {
    title: "Couldn’t find a logo on their website",
    detail: `Upload one instead.${spent}`,
  };
}
