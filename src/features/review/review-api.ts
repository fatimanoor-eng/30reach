// Review, Part 1 (10 Dec; formats, captions, polls, threads and links 11 Dec, 20261227140000_review_formats.sql):
// review links and posts (team only, RLS: is_team()) and their files in the private
// "review-media" bucket at {client_id}/{post_id}/{n}.{ext}. SQL: supabase/migrations/20261227130000_review_posts.sql.
// A post's id is made here, so files can be uploaded before its first save; the first save inserts, later saves
// update (the columns the team may write are granted one by one, so no upsert).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import type { Captions, Formats, LinkCard, Poll, ThreadPart } from "./review-formats";
import type { ClientStatus } from "./review-share";
import type { ReviewMedia, ReviewPlatform } from "./review-rules";

export const REVIEW_BUCKET = "review-media";

export type ReviewLink = {
  id: string;
  client_id: string;
  name: string;
  created_at: string;
  /** Part 2: the client's link is /r/{share_token}; it works until expires_at, unless revoked. */
  share_token: string;
  expires_at: string;
  revoked_at: string | null;
  /** Round A (24a / 24b): who reviews for the client ("Doug"). */
  reviewer_name: string | null;
  /** When the client last opened the link (written by review-public, never by a team preview). */
  client_opened_at: string | null;
  client_opened_name: string | null;
};
export type ReviewStatus = "draft" | "in_review";
/** The client's answer on the review link (Part 2). */
export type { ClientStatus };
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
  /** Part 2: shown to the client in the list (empty = the caption's first line). */
  title: string | null;
  client_status: ClientStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  /** Edited after the client approved it (back to waiting). */
  changed_after_approval: boolean;
  created_at: string;
  updated_at: string;
};

const POST_COLUMNS =
  "id, client_id, review_link_id, caption, platforms, media, goes_live_at, status, formats, captions, poll, thread, link, title, client_status, decided_by_name, decided_at, changed_after_approval, created_at, updated_at";
const LINK_COLUMNS =
  "id, client_id, name, created_at, share_token, expires_at, revoked_at, reviewer_name, client_opened_at, client_opened_name";

/** A new link's reviewer: the name on this client's newest link that has one (Q1, 14 Dec). */
export function lastReviewerName(links: readonly ReviewLink[] | undefined): string | null {
  const named = (links ?? []).filter((l) => l.reviewer_name);
  named.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return named[0]?.reviewer_name ?? null;
}

/** Rows saved before round 2 have no formats etc.: fill them in. */
const withDefaults = (row: Partial<ReviewPost>): ReviewPost =>
  ({
    ...row,
    formats: row.formats ?? {},
    captions: row.captions ?? {},
    poll: row.poll ?? null,
    thread: row.thread ?? [],
    link: row.link ?? null,
    title: row.title ?? null,
    client_status: row.client_status ?? "waiting",
    decided_by_name: row.decided_by_name ?? null,
    decided_at: row.decided_at ?? null,
    changed_after_approval: row.changed_after_approval ?? false,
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
        .select(LINK_COLUMNS)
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
    // Part 2: the client approves and comments from their link; coming back to the tab shows it.
    refetchOnWindowFocus: true,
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

/** "New link…": a name such as "Week 1" or "December posts"; names are unique per client (case ignored). */
export function useCreateLink(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string): Promise<ReviewLink> => {
      const reviewer = lastReviewerName(
        queryClient.getQueryData<ReviewLink[]>(reviewLinksKey(clientId)),
      );
      const { data, error } = await supabase
        .from("review_links")
        .insert({
          id: crypto.randomUUID(),
          client_id: clientId,
          name: name.trim(),
          ...(reviewer ? { reviewer_name: reviewer } : {}),
        })
        .select(LINK_COLUMNS)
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
  | "title"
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

// ───────────────────────────────────────────── Part 2: the client's review link (11 Dec)

/** The address the client opens. */
export const reviewUrl = (token: string, origin = window.location.origin) => `${origin}/r/${token}`;

/** Change a link's name, reviewer, expiry, or revoke it (revoked_at = now). */
export function useUpdateLink(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...change
    }: {
      id: string;
      name?: string;
      reviewer_name?: string | null;
      expires_at?: string;
      revoked_at?: string | null;
    }): Promise<ReviewLink> => {
      const { data, error } = await supabase
        .from("review_links")
        .update(change)
        .eq("id", id)
        .select(LINK_COLUMNS)
        .single();
      if (error)
        throw new Error(
          error.code === "23505"
            ? "There’s already a link with that name."
            : "Couldn’t change the link. Try again.",
        );
      return data as ReviewLink;
    },
    onSuccess: (link) =>
      queryClient.setQueryData<ReviewLink[]>(reviewLinksKey(clientId), (old) =>
        (old ?? []).map((l) => (l.id === link.id ? link : l)),
      ),
  });
}

/** "New link": a new token and 30 more days; the old address stops working. */
export function useNewToken(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.rpc("new_review_token", { p_link: id });
      const row = (Array.isArray(data) ? data[0] : data) as
        Pick<ReviewLink, "share_token" | "expires_at" | "revoked_at"> | undefined;
      if (error || !row) throw new Error("Couldn’t make a new link. Try again.");
      return { id, ...row };
    },
    onSuccess: (row) =>
      queryClient.setQueryData<ReviewLink[]>(reviewLinksKey(clientId), (old) =>
        (old ?? []).map((l) => (l.id === row.id ? { ...l, ...row } : l)),
      ),
  });
}

export type ReviewComment = {
  id: string;
  post_id: string;
  author_name: string;
  author_kind: "team" | "client";
  body: string;
  slide: number;
  pin_x: number | null;
  pin_y: number | null;
  resolved_at: string | null;
  created_at: string;
};
const COMMENT_COLUMNS =
  "id, post_id, author_name, author_kind, body, slide, pin_x, pin_y, resolved_at, created_at";

export const reviewCommentsKey = (clientId: string | undefined) =>
  ["review_comments", clientId] as const;

/** Every comment on this client's posts, oldest first (the counts in All posts and the open post's thread). */
export function useReviewComments(clientId: string | undefined) {
  return useQuery({
    queryKey: reviewCommentsKey(clientId),
    enabled: !!clientId,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("review_comments")
        .select(COMMENT_COLUMNS)
        .eq("client_id", clientId!)
        .order("created_at");
      if (error) throw error;
      return ((data ?? []) as ReviewComment[]).map((c) => ({
        ...c,
        pin_x: c.pin_x == null ? null : Number(c.pin_x),
        pin_y: c.pin_y == null ? null : Number(c.pin_y),
      }));
    },
  });
}

/** The team's reply (signed in; author_kind team). */
export function useAddTeamComment(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (c: { post_id: string; author_name: string; body: string }) => {
      const { data, error } = await supabase
        .from("review_comments")
        .insert({ ...c, author_kind: "team" })
        .select(COMMENT_COLUMNS)
        .single();
      if (error) throw new Error("Couldn’t send the reply. Try again.");
      return data as ReviewComment;
    },
    onSuccess: (comment) =>
      queryClient.setQueryData<ReviewComment[]>(reviewCommentsKey(clientId), (old) => [
        ...(old ?? []),
        comment,
      ]),
  });
}

/** Resolve (or reopen) a comment. */
export function useResolveComment(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, resolved }: { id: string; resolved: boolean }) => {
      const resolved_at = resolved ? new Date().toISOString() : null;
      const { error } = await supabase.from("review_comments").update({ resolved_at }).eq("id", id);
      if (error) throw new Error("Couldn’t change the comment. Try again.");
      return { id, resolved_at };
    },
    onSuccess: ({ id, resolved_at }) =>
      queryClient.setQueryData<ReviewComment[]>(reviewCommentsKey(clientId), (old) =>
        (old ?? []).map((c) => (c.id === id ? { ...c, resolved_at } : c)),
      ),
  });
}

export const reviewReadsKey = ["review_reads"] as const;

/** When I last opened each post: post id → ISO time (only mine; RLS). */
export function useReviewReads(enabled: boolean) {
  return useQuery({
    queryKey: reviewReadsKey,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from("review_reads").select("post_id, seen_at");
      if (error) throw error;
      return new Map(
        ((data ?? []) as { post_id: string; seen_at: string }[]).map((r) => [r.post_id, r.seen_at]),
      );
    },
  });
}

/** I've seen this post's comments (opening it). A failure only leaves the count up, so it isn't shown. */
export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (postId: string) => {
      const seen_at = new Date().toISOString();
      await supabase
        .from("review_reads")
        .upsert({ post_id: postId, seen_at }, { onConflict: "user_id,post_id" });
      return { postId, seen_at };
    },
    onMutate: (postId) =>
      queryClient.setQueryData<Map<string, string>>(reviewReadsKey, (old) =>
        new Map(old ?? []).set(postId, new Date().toISOString()),
      ),
  });
}
