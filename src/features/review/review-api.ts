// Review, Part 1 (10 Dec; formats, captions, polls, threads and links 11 Dec, 20261227140000_review_formats.sql):
// review links and posts (team only, RLS: is_team()) and their files in the private
// "review-media" bucket at {client_id}/{post_id}/{n}.{ext}. SQL: supabase/migrations/20261227130000_review_posts.sql.
// A post's id is made here, so files can be uploaded before its first save; the first save inserts, later saves
// update (the columns the team may write are granted one by one, so no upsert).
// Review v2, Round B1 (14 Dec, 20261227170000_review_versions.sql): a version per platform (review_versions), each
// with its format, own caption / media (null = the main ones), poll, thread, link and the client's decision. A post
// and its versions are saved together by save_review_post(). The post's platforms, formats, captions and status
// are worked out from its versions (withVersions), so the screens that only show them didn't change.
// Round B2 (14 Dec, 20261227180000_review_profile.sql): profile setup items (kind "profile": one platform, one part,
// format "profile", no date) and the platform a comment was left on.
// Round C (15 Dec, 20261227190000_review_rounds.sql): review rounds (Round 1 internal, then a client round per
// send), the link's current round, a post's sent_at, and notes with a box, view, replies and "Hide from client".
// Sending is two SQL functions (send_review_round / send_review_update).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";
import { type GridDb, loadGridData } from "../../../supabase/functions/_shared/profile-grid";
import {
  lastDecision,
  postStatus,
  type VersionStatus,
} from "../../../supabase/functions/_shared/review-versions";
import type { PostKind } from "./profile-rules";
import type { Captions, FormatId, Formats, LinkCard, Poll, ThreadPart } from "./review-formats";
import type { ClientStatus } from "./review-share";
import { type ReviewMedia, REVIEW_PLATFORMS, type ReviewPlatform } from "./review-rules";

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
  /** Round C: the round the link is in now (null only before its migration ran). */
  current_round_id: string | null;
};

/** Round C: Round 1 is internal; each Send to client starts the next round, with the client. */
export type ReviewRound = {
  id: string;
  link_id: string;
  number: number;
  kind: "internal" | "client";
  message: string | null;
  started_by: string | null;
  started_at: string;
};
export type ReviewStatus = "draft" | "in_review";
/** The client's answer on the review link (Part 2). */
export type { ClientStatus, VersionStatus };

/** One platform's version of a post (Round B1). */
export type ReviewVersion = {
  platform: ReviewPlatform;
  /** "profile" for a profile setup item's one version. */
  format: FormatId | "profile";
  /** null = the main caption. */
  caption: string | null;
  /** null = the main media ("Main media"); a list = "Its own media". */
  media: ReviewMedia[] | null;
  poll: Poll | null;
  /** X thread parts 2 and on. */
  thread: ThreadPart<ReviewMedia>[];
  link: LinkCard | null;
  /** Polish round (16 Dec): TikTok's sound line ("original sound", a song); null = none. */
  sound: string | null;
  status: VersionStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  changed_after_approval: boolean;
  position: number;
  updated_at: string;
};

/** A post as stored: the idea (title, main caption, main media, date) and its versions. */
type PostRow = {
  id: string;
  client_id: string;
  review_link_id: string | null;
  caption: string;
  media: ReviewMedia[];
  goes_live_at: string | null;
  status: ReviewStatus;
  /** Round C: when it first went to the client (null: not sent yet). */
  sent_at: string | null;
  /** Part 2: shown to the client in the list (empty = the caption's first line). */
  title: string | null;
  kind: PostKind;
  created_at: string;
  updated_at: string;
  versions: ReviewVersion[];
};

export type ReviewPost = PostRow & {
  // Worked out from the versions (withVersions).
  platforms: ReviewPlatform[];
  formats: Formats;
  /** Versions with their own caption. */
  captions: Captions;
  poll: Poll | null;
  thread: ThreadPart<ReviewMedia>[];
  link: LinkCard | null;
  client_status: ClientStatus;
  decided_by_name: string | null;
  decided_at: string | null;
  /** Edited after the client approved it (back to To review). */
  changed_after_approval: boolean;
};

const VERSION_COLUMNS =
  "platform, format, caption, media, poll, thread, link, sound, status, decided_by_name, decided_at, changed_after_approval, position, updated_at";
const POST_COLUMNS = `id, client_id, review_link_id, caption, media, goes_live_at, status, sent_at, title, kind, created_at, updated_at, versions:review_versions(${VERSION_COLUMNS})`;
const LINK_COLUMNS =
  "id, client_id, name, created_at, share_token, expires_at, revoked_at, reviewer_name, client_opened_at, client_opened_name, current_round_id";

/** A new link's reviewer: the name on this client's newest link that has one (Q1, 14 Dec). */
export function lastReviewerName(links: readonly ReviewLink[] | undefined): string | null {
  const named = (links ?? []).filter((l) => l.reviewer_name);
  named.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return named[0]?.reviewer_name ?? null;
}

/** The post's status for the screens that show one: "waiting" is a version's "to_review". */
export const clientStatus = (s: VersionStatus): ClientStatus => (s === "to_review" ? "waiting" : s);

/** A stored post with what its versions say: platforms (in the usual order), formats, own captions, status. */
export function withVersions(row: PostRow): ReviewPost {
  const versions = [...(row.versions ?? [])]
    .map((v) => ({
      ...v,
      thread: v.thread ?? [],
      poll: v.poll ?? null,
      link: v.link ?? null,
      sound: v.sound ?? null,
    }))
    .sort((a, b) => REVIEW_PLATFORMS.indexOf(a.platform) - REVIEW_PLATFORMS.indexOf(b.platform));
  const formats: Formats = {};
  const captions: Captions = {};
  for (const v of versions) {
    if (v.format !== "profile") formats[v.platform] = v.format;
    if (v.caption !== null) captions[v.platform] = v.caption;
  }
  const decided = lastDecision(versions);
  return {
    ...row,
    title: row.title ?? null,
    sent_at: row.sent_at ?? null,
    kind: row.kind ?? "post",
    versions,
    platforms: versions.map((v) => v.platform),
    formats,
    captions,
    poll: versions.find((v) => v.poll)?.poll ?? null,
    thread: versions.find((v) => v.platform === "x")?.thread ?? [],
    link: versions.find((v) => v.link)?.link ?? null,
    client_status: clientStatus(postStatus(versions)),
    decided_by_name: decided?.decided_by_name ?? null,
    decided_at: decided?.decided_at ?? null,
    changed_after_approval: versions.some(
      (v) => v.changed_after_approval && v.status === "to_review",
    ),
  };
}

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
      return ((data ?? []) as unknown as PostRow[]).map(withVersions);
    },
  });
}

/** "New link…": a name such as "Week 1" or "December posts"; names are unique per client (case ignored). */
export function useCreateLink(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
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

/** A version as the editor saves it (the client's decision isn't the team's to write). */
export type VersionDraft = Pick<
  ReviewVersion,
  "platform" | "format" | "caption" | "media" | "poll" | "thread" | "link" | "sound" | "position"
>;

export type PostDraft = Pick<
  ReviewPost,
  "id" | "review_link_id" | "caption" | "media" | "goes_live_at" | "status" | "title" | "kind"
> & { versions: VersionDraft[] };

/**
 * Overnight 1.4: a write that failed, in words: offline says so (and that nothing on screen is lost); anything else
 * gets `fallback`.
 */
/** Throws the offline message before a write starts, when the browser knows it's offline. */
function offlineFirst(fallback: string) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw failed(fallback);
}

export function failed(fallback: string): Error {
  return new Error(
    typeof navigator !== "undefined" && navigator.onLine === false
      ? "You’re offline. Nothing on screen is lost: try again once you’re back online."
      : fallback,
  );
}

/**
 * Save a post and its versions together (save_review_post: insert the first time, update after; versions turned off
 * are deleted). Files no longer in it are removed afterwards.
 */
export function useSavePost(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async ({
      draft,
      isNew,
      removed,
    }: {
      draft: PostDraft;
      isNew: boolean;
      removed: string[];
    }): Promise<ReviewPost> => {
      // Offline: say so at once (the request would wait on the session's refresh, retrying, with "Saving…" up).
      offlineFirst("Couldn’t save the post. Try again.");
      const { versions, ...post } = draft;
      const { error: saveError } = await supabase.rpc("save_review_post", {
        p_post: { ...post, client_id: clientId },
        p_versions: versions,
        p_is_new: isNew,
      });
      if (saveError) throw failed("Couldn’t save the post. Try again.");
      const { data, error } = await supabase
        .from("review_posts")
        .select(POST_COLUMNS)
        .eq("id", draft.id)
        .single();
      if (error) throw failed("Couldn’t save the post. Try again.");
      // The post is saved; a file left over here only costs storage, so a failure isn't shown.
      if (removed.length) await removeFiles(removed);
      return withVersions(data as unknown as PostRow);
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: reviewPostsKey(clientId) }),
  });
}

/** Delete a post and every file under its folder (files first: a row without files would show broken). */
export function useDeletePost(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async (post: Pick<ReviewPost, "id">) => {
      offlineFirst("Couldn’t delete the post. Try again.");
      await removeFolder(clientId!, post.id);
      const { error } = await supabase.from("review_posts").delete().eq("id", post.id);
      if (error) throw failed("Couldn’t delete the post. Try again.");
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
 * Round F: one platform's real profile grid for the team editor, read with the team's own access (RLS): the client's
 * own pulled posts and its approved Review posts not on `linkId` (the editor adds that link's posts itself). The
 * same queries review-public runs for the client (loadGridData).
 */
export function useTeamGrid(
  clientId: string | undefined,
  platform: ReviewPlatform | null,
  linkId: string | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["review_grid", clientId, platform, linkId],
    enabled: enabled && !!clientId && !!platform,
    staleTime: 30 * 60_000,
    refetchOnWindowFocus: true,
    queryFn: () =>
      loadGridData(
        supabase as unknown as GridDb,
        async (bucket, paths) => {
          const out = new Map<string, string>();
          if (!paths.length) return out;
          const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, 3600);
          if (error) throw error;
          for (const row of data ?? [])
            if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
          return out;
        },
        { clientId: clientId!, platform: platform!, excludeLink: linkId },
      ),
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
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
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

/**
 * Polish round (16 Dec): delete a link and every post on it. Each post's files come out of storage first (a row
 * without its files would show broken), then delete_review_link removes the posts and the link together.
 */
export function useDeleteLink(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ link, postIds }: { link: Pick<ReviewLink, "id">; postIds: string[] }) => {
      offlineFirst("Couldn’t delete the link. Try again.");
      for (const id of postIds) await removeFolder(clientId!, id);
      const { data, error } = await supabase.rpc("delete_review_link", { p_link: link.id });
      if (error) throw failed("Couldn’t delete the link. Try again.");
      return Number(data ?? 0);
    },
    onSuccess: (_n, { link }) =>
      queryClient.setQueryData<ReviewLink[]>(reviewLinksKey(clientId), (old) =>
        (old ?? []).filter((l) => l.id !== link.id),
      ),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: reviewLinksKey(clientId) }),
        queryClient.invalidateQueries({ queryKey: reviewPostsKey(clientId) }),
        queryClient.invalidateQueries({ queryKey: reviewCommentsKey(clientId) }),
      ]),
  });
}

/** "New link": a new token and 30 more days; the old address stops working. */
export function useNewToken(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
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

/** Round C: the screen a note was left on. */
export type NoteView =
  "feed" | "profile" | "opened" | "full" | "post" | "page_desktop" | "page_phone";

export type ReviewComment = {
  id: string;
  post_id: string;
  author_name: string;
  author_kind: "team" | "client";
  body: string;
  slide: number;
  pin_x: number | null;
  pin_y: number | null;
  /** Round C: a box from the pin (its top-left corner), in %; null = a pin. */
  box_w: number | null;
  box_h: number | null;
  /** Round C: the screen it was left on. */
  view: NoteView | null;
  /** Round B2: the platform it was left on (null: the whole post). */
  platform: ReviewPlatform | null;
  /** Round C: the round it belongs to (null: a draft in no link). */
  round_id: string | null;
  /** Round C: a reply's note. */
  parent_id: string | null;
  /** Round C: the team hid it from the client. */
  hidden_from_client: boolean;
  /** Polish round (16 Dec): the team members a team note @mentions. */
  mentions: string[];
  /** Polish round: the client changed their note (review-public). */
  edited_at: string | null;
  resolved_at: string | null;
  created_by: string | null;
  created_at: string;
};
const COMMENT_COLUMNS =
  "id, post_id, author_name, author_kind, body, slide, pin_x, pin_y, box_w, box_h, view, platform, round_id, parent_id, hidden_from_client, mentions, edited_at, resolved_at, created_by, created_at";

const num = (v: unknown) => (v == null ? null : Number(v));
/** numeric columns arrive as strings. */
const fromRow = (c: ReviewComment): ReviewComment => ({
  ...c,
  pin_x: num(c.pin_x),
  pin_y: num(c.pin_y),
  box_w: num(c.box_w),
  box_h: num(c.box_h),
  view: c.view ?? null,
  round_id: c.round_id ?? null,
  parent_id: c.parent_id ?? null,
  hidden_from_client: c.hidden_from_client ?? false,
  mentions: c.mentions ?? [],
  edited_at: c.edited_at ?? null,
  created_by: c.created_by ?? null,
});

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
      return ((data ?? []) as ReviewComment[]).map(fromRow);
    },
  });
}

/** A team note or reply (signed in; author_kind team). The database puts it in the link's current round. */
export function useAddTeamComment(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async (c: {
      post_id: string;
      author_name: string;
      body: string;
      /** The platform the team is looking at (Round B2). A reply takes its note's. */
      platform: ReviewPlatform | null;
      /** Round C: a reply's note. */
      parent_id?: string | null;
      /** Round C: where on the media (a pin, or a box from it), and the screen. */
      slide?: number;
      pin_x?: number | null;
      pin_y?: number | null;
      box_w?: number | null;
      box_h?: number | null;
      view?: NoteView | null;
      /** Round C: a team note in a client round can start hidden from the client. */
      hidden_from_client?: boolean;
      /** Polish round: the team members it @mentions (they get an in-app notification). */
      mentions?: string[];
    }) => {
      const { data, error } = await supabase
        .from("review_comments")
        .insert({ ...c, author_kind: "team" })
        .select(COMMENT_COLUMNS)
        .single();
      if (error) throw new Error("Couldn’t save the note. Try again.");
      return fromRow(data as ReviewComment);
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
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async ({ id, resolved }: { id: string; resolved: boolean }) => {
      const resolved_at = resolved ? new Date().toISOString() : null;
      const me = resolved
        ? ((await supabase.auth.getSession()).data.session?.user.id ?? null)
        : null;
      const { error } = await supabase
        .from("review_comments")
        .update({ resolved_at, resolved_by: me })
        .eq("id", id);
      if (error) throw new Error("Couldn’t change the comment. Try again.");
      return { id, resolved_at };
    },
    onSuccess: ({ id, resolved_at }) =>
      queryClient.setQueryData<ReviewComment[]>(reviewCommentsKey(clientId), (old) =>
        (old ?? []).map((c) => (c.id === id ? { ...c, resolved_at } : c)),
      ),
  });
}

/** Round C: "Hide from client" (or show again) on a single note. */
export function useHideComment(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async ({ id, hidden }: { id: string; hidden: boolean }) => {
      const { error } = await supabase
        .from("review_comments")
        .update({ hidden_from_client: hidden })
        .eq("id", id);
      if (error) throw new Error("Couldn’t change the note. Try again.");
      return { id, hidden };
    },
    onSuccess: ({ id, hidden }) =>
      queryClient.setQueryData<ReviewComment[]>(reviewCommentsKey(clientId), (old) =>
        (old ?? []).map((c) => (c.id === id ? { ...c, hidden_from_client: hidden } : c)),
      ),
  });
}

// ───────────────────────────────────────────── Round C: rounds and sending

export const reviewRoundsKey = (clientId: string | undefined) =>
  ["review_rounds", clientId] as const;

/** Every round of this client's links, oldest first. */
export function useReviewRounds(clientId: string | undefined) {
  return useQuery({
    queryKey: reviewRoundsKey(clientId),
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("review_rounds")
        .select("id, link_id, number, kind, message, started_by, started_at")
        .eq("client_id", clientId!)
        .order("number");
      if (error) throw error;
      return (data ?? []) as ReviewRound[];
    },
  });
}

const sendError = (code: string | undefined, message: string | undefined) =>
  new Error(
    message?.includes("link_ended")
      ? "This link has ended. Make a new link in its settings first."
      : code === "42501"
        ? "Only the team can send a link."
        : "Couldn’t send it. Try again.",
  );

/** After a send: the link's round, its posts' sent_at and the rounds list are new. */
function refreshAfterSend(queryClient: ReturnType<typeof useQueryClient>, clientId?: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: reviewLinksKey(clientId) }),
    queryClient.invalidateQueries({ queryKey: reviewPostsKey(clientId) }),
    queryClient.invalidateQueries({ queryKey: reviewRoundsKey(clientId) }),
  ]);
}

/** "Send to client" / "Send again" (24d): starts the next client round. */
export function useSendRound(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async ({ linkId, message }: { linkId: string; message: string }) => {
      const { data, error } = await supabase.rpc("send_review_round", {
        p_link: linkId,
        p_message: message,
      });
      if (error) throw sendError(error.code, error.message);
      const row = (Array.isArray(data) ? data[0] : data) as
        { round_number: number; posts_sent: number } | undefined;
      return { round: row?.round_number ?? 0, sent: row?.posts_sent ?? 0 };
    },
    onSuccess: () => refreshAfterSend(queryClient, clientId),
  });
}

/** "Send update": the posts added since the round started go to the client, in the same round. */
export function useSendUpdate(clientId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    mutationFn: async (linkId: string) => {
      const { data, error } = await supabase.rpc("send_review_update", { p_link: linkId });
      if (error) throw sendError(error.code, error.message);
      return Number(data ?? 0);
    },
    onSuccess: () => refreshAfterSend(queryClient, clientId),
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
    // Overnight 1.4: offline, fail with the reason at once (React Query would wait, paused, showing nothing).
    networkMode: "always",
    // seen_at: from seenStamp (now, or the newest comment if the server's clock is ahead).
    mutationFn: async ({ postId, seen_at }: { postId: string; seen_at: string }) => {
      await supabase
        .from("review_reads")
        .upsert({ post_id: postId, seen_at }, { onConflict: "user_id,post_id" });
      return { postId, seen_at };
    },
    onMutate: ({ postId, seen_at }) =>
      queryClient.setQueryData<Map<string, string>>(reviewReadsKey, (old) =>
        new Map(old ?? []).set(postId, seen_at),
      ),
  });
}
