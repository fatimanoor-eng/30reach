// Review, Part 1 (10 Dec; formats, captions, polls, threads and links 11 Dec, 20261227140000_review_formats.sql):
// review links and posts (team only, RLS: is_team()) and their files in the private
// "review-media" bucket at {client_id}/{post_id}/{n}.{ext}. SQL: supabase/migrations/20261227130000_review_posts.sql.
// A post's id is made here, so files can be uploaded before its first save; the first save inserts, later saves
// update (the columns the team may write are granted one by one, so no upsert).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import type { Captions, Formats, LinkCard, Poll, ThreadPart } from "./review-formats";
import type { ReviewMedia, ReviewPlatform } from "./review-rules";

export const REVIEW_BUCKET = "review-media";

export type ReviewLink = { id: string; client_id: string; name: string; created_at: string };
export type ReviewStatus = "draft" | "in_review";
export type ReviewPost = {
  id: string;
  client_id: string;
  review_link_id: string | null;
  caption: string;
  platforms: ReviewPlatform[];
  media: ReviewMedia[];
  goes_live_at: string | null;
  status: ReviewStatus;
  formats: Formats;
  captions: Captions;
  poll: Poll | null;
  thread: ThreadPart<ReviewMedia>[];
  link: LinkCard | null;
  created_at: string;
  updated_at: string;
};

const POST_COLUMNS =
  "id, client_id, review_link_id, caption, platforms, media, goes_live_at, status, formats, captions, poll, thread, link, created_at, updated_at";

/** Rows saved before round 2 have no formats etc.: fill them in. */
const withDefaults = (row: Partial<ReviewPost>): ReviewPost =>
  ({
    ...row,
    formats: row.formats ?? {},
    captions: row.captions ?? {},
    poll: row.poll ?? null,
    thread: row.thread ?? [],
    link: row.link ?? null,
  }) as ReviewPost;

export const reviewLinksKey = (clientId: string | undefined) => ["review_links", clientId] as const;
export const reviewPostsKey = (clientId: string | undefined) => ["review_posts", clientId] as const;

export function useReviewLinks(clientId: string | undefined) {
  return useQuery({
    queryKey: reviewLinksKey(clientId),
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("review_links")
        .select("id, client_id, name, created_at")
        .eq("client_id", clientId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ReviewLink[];
    },
  });
}

export function useReviewPosts(clientId: string | undefined) {
  return useQuery({
    queryKey: reviewPostsKey(clientId),
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("review_posts")
        .select(POST_COLUMNS)
        .eq("client_id", clientId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return ((data ?? []) as Partial<ReviewPost>[]).map(withDefaults);
    },
  });
}

/** "New link…": a name such as "OBU · Week 3"; names are unique per client (case ignored). */
export function useCreateLink(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string): Promise<ReviewLink> => {
      const { data, error } = await supabase
        .from("review_links")
        .insert({ id: crypto.randomUUID(), client_id: clientId, name: name.trim() })
        .select("id, client_id, name, created_at")
        .single();
      if (error)
        throw new Error(
          error.code === "23505"
            ? "There’s already a link with that name."
            : "Couldn’t make the link. Try again.",
        );
      return data as ReviewLink;
    },
    onSuccess: (link) =>
      queryClient.setQueryData<ReviewLink[]>(reviewLinksKey(clientId), (old) => [
        link,
        ...(old ?? []),
      ]),
  });
}

export type PostDraft = Pick<
  ReviewPost,
  | "id"
  | "review_link_id"
  | "caption"
  | "platforms"
  | "media"
  | "goes_live_at"
  | "status"
  | "formats"
  | "captions"
  | "poll"
  | "thread"
  | "link"
>;

/** Save a post: insert the first time, update after. Files no longer in it are removed afterwards. */
export function useSavePost(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      draft,
      isNew,
      removed,
    }: {
      draft: PostDraft;
      isNew: boolean;
      removed: string[];
    }): Promise<ReviewPost> => {
      const columns = POST_COLUMNS;
      const { id, ...fields } = draft;
      const { data, error } = isNew
        ? await supabase
            .from("review_posts")
            .insert({ id, client_id: clientId, ...fields })
            .select(columns)
            .single()
        : await supabase.from("review_posts").update(fields).eq("id", id).select(columns).single();
      if (error) throw new Error("Couldn’t save the post. Try again.");
      // The post is saved; a file left over here only costs storage, so a failure isn't shown.
      if (removed.length) await removeFiles(removed);
      return withDefaults(data as Partial<ReviewPost>);
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: reviewPostsKey(clientId) }),
  });
}

/** Delete a post and every file under its folder (files first: a row without files would show broken). */
export function useDeletePost(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (post: Pick<ReviewPost, "id">) => {
      await removeFolder(clientId!, post.id);
      const { error } = await supabase.from("review_posts").delete().eq("id", post.id);
      if (error) throw new Error("Couldn’t delete the post. Try again.");
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: reviewPostsKey(clientId) }),
  });
}

/** Remove files; a failure isn't shown (a leftover file only costs storage). */
export async function removeFiles(paths: string[]) {
  if (paths.length) await supabase.storage.from(REVIEW_BUCKET).remove(paths);
}

/** Every file of a post (also ones uploaded but never saved). */
export async function removeFolder(clientId: string, postId: string) {
  const folder = `${clientId}/${postId}`;
  const { data, error } = await supabase.storage.from(REVIEW_BUCKET).list(folder, { limit: 100 });
  if (error) throw new Error("Couldn’t remove the post’s files. Try again.");
  const paths = (data ?? []).map((f) => `${folder}/${f.name}`);
  if (paths.length) {
    const { error: removeError } = await supabase.storage.from(REVIEW_BUCKET).remove(paths);
    if (removeError) throw new Error("Couldn’t remove the post’s files. Try again.");
  }
}

/** Signed URLs (an hour) for files in review-media; path → URL. */
export function useMediaUrls(paths: readonly string[]) {
  const sorted = [...new Set(paths)].sort();
  return useQuery({
    queryKey: ["review_media_urls", sorted],
    enabled: sorted.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from(REVIEW_BUCKET)
        .createSignedUrls(sorted, 3600);
      if (error) throw error;
      const out = new Map<string, string>();
      for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
      return out;
    },
  });
}

/**
 * Upload one file with progress (0–1). supabase-js has no progress, so: a signed upload URL, then a PUT
 * through XMLHttpRequest, the same request storage-js makes. Only the publishable key goes with it.
 */
export async function uploadWithProgress(
  path: string,
  blob: Blob,
  contentType: string,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const { data, error } = await supabase.storage.from(REVIEW_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error("Couldn’t start the upload. Try again.");
  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", new File([blob], path.split("/").pop()!, { type: contentType }));
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", data.signedUrl);
    xhr.setRequestHeader("apikey", import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(
            new Error(
              xhr.status === 413
                ? "That file is bigger than the upload limit."
                : "The upload didn’t finish. Try again.",
            ),
          );
    xhr.onerror = () => reject(new Error("The upload didn’t finish. Check the connection."));
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(body);
  });
  onProgress(1);
}

/**
 * A link's card (title and image from its og: tags), through the link-preview Edge Function (team only, 5 s).
 * Never throws: when the page can't be read, the card shows only the domain.
 */
export async function fetchLinkCard(url: string): Promise<LinkCard> {
  const domain = new URL(url).hostname.replace(/^www\./, "");
  try {
    const { data, error } = await supabase.functions.invoke("link-preview", { body: { url } });
    if (error || !data || typeof data !== "object")
      return { url, domain, title: null, image: null };
    const d = data as { title?: unknown; image?: unknown };
    return {
      url,
      domain,
      title: typeof d.title === "string" && d.title ? d.title : null,
      image: typeof d.image === "string" && d.image ? d.image : null,
    };
  } catch {
    return { url, domain, title: null, image: null };
  }
}
