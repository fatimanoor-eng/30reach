// The post being edited on the Review page (22d): its media (uploading as soon as they're dropped), caption,
// platforms, time and link, and saving. Files go to {client}/{post}/{n}.{ext} with a new n each time, so a
// file is never overwritten; files taken out of a post are removed after the next successful save.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type PostDraft,
  removeFiles,
  removeFolder,
  type ReviewPost,
  type ReviewStatus,
  uploadWithProgress,
  useSavePost,
} from "./review-api";
import { prepareImage, prepareVideo } from "./review-media";
import {
  checkAdd,
  etToIso,
  extensionFor,
  isoToEt,
  type MediaType,
  mediaPath,
  moveItem,
  nextMediaNumber,
  normalizePlatforms,
  type ReviewMedia,
  type ReviewPlatform,
} from "./review-rules";

export type ComposerItem = {
  /** Stable key for React and drag and drop (the path). */
  key: string;
  path: string;
  type: MediaType;
  width: number | null;
  height: number | null;
  /** While uploading: a local preview. */
  localUrl?: string;
  /** 0–1 while uploading; undefined when the file is stored. */
  progress?: number;
  error?: string;
};

export type ComposerState = {
  postId: string;
  /** Not inserted yet: the first save inserts. */
  isNew: boolean;
  items: ComposerItem[];
  caption: string;
  platforms: ReviewPlatform[];
  /** "2026-12-28T12:00" in ET, or "". */
  goesLive: string;
  linkId: string | null;
  status: ReviewStatus | null;
  savedAt: string | null;
};

const blank = (): ComposerState => ({
  postId: crypto.randomUUID(),
  isNew: true,
  items: [],
  caption: "",
  platforms: ["instagram"],
  goesLive: "",
  linkId: null,
  status: null,
  savedAt: null,
});

const fromPost = (post: ReviewPost): ComposerState => ({
  postId: post.id,
  isNew: false,
  items: post.media.map((m) => ({ ...m, key: m.path })),
  caption: post.caption,
  platforms: post.platforms,
  goesLive: post.goes_live_at ? isoToEt(post.goes_live_at) : "",
  linkId: post.review_link_id,
  status: post.status,
  savedAt: post.updated_at,
});

export function useComposer(clientId: string | undefined) {
  const [state, setState] = useState<ComposerState>(blank);
  const [dirty, setDirty] = useState(false);
  /** Files uploaded since the last save or load (leaving would lose them). */
  const [freshUploads, setFreshUploads] = useState(false);
  /** Every path this post has used (saved or uploaded here): for n, and to clean up. */
  const used = useRef<Set<string>>(new Set());
  const saved = useRef<Set<string>>(new Set());
  const save = useSavePost(clientId);

  const update = useCallback((change: (s: ComposerState) => ComposerState) => {
    setState(change);
    setDirty(true);
  }, []);

  const load = useCallback((post: ReviewPost | null) => {
    const next = post ? fromPost(post) : blank();
    used.current = new Set(next.items.map((i) => i.path));
    saved.current = new Set(next.items.map((i) => i.path));
    setState(next);
    setDirty(false);
    setFreshUploads(false);
  }, []);

  const setItem = (path: string, change: Partial<ComposerItem>) =>
    setState((s) => ({
      ...s,
      items: s.items.map((i) => (i.path === path ? { ...i, ...change } : i)),
    }));

  /** Drop or browse: check, then prepare and upload each file at once. */
  const addFiles = useCallback(
    (files: File[]): string[] => {
      if (!clientId) return [];
      const { accept, errors } = checkAdd(state.items, files);
      const postId = state.postId;
      let n = nextMediaNumber([...used.current]);
      const added = accept.map(({ file, type }) => {
        const path = mediaPath(clientId, postId, n++, extensionFor(type, file));
        used.current.add(path);
        return { file, type, path };
      });
      if (!added.length) return errors;
      setFreshUploads(true);
      update((s) => ({
        ...s,
        items: [
          ...s.items,
          ...added.map(({ file, type, path }) => ({
            key: path,
            path,
            type,
            width: null,
            height: null,
            localUrl: URL.createObjectURL(file),
            progress: 0,
          })),
        ],
      }));
      for (const { file, type, path } of added)
        void (async () => {
          try {
            const prepared = type === "image" ? await prepareImage(file) : await prepareVideo(file);
            setItem(path, { width: prepared.width, height: prepared.height });
            const contentType =
              type === "image"
                ? "image/jpeg"
                : path.endsWith(".mov")
                  ? "video/quicktime"
                  : "video/mp4";
            await uploadWithProgress(path, prepared.blob, contentType, (p) =>
              setItem(path, { progress: p }),
            );
            setItem(path, { progress: undefined });
          } catch (e) {
            setItem(path, {
              progress: undefined,
              error: e instanceof Error ? e.message : "The upload didn’t finish.",
            });
          }
        })();
      return errors;
    },
    [clientId, state.items, state.postId, update],
  );

  const removeItem = useCallback(
    (path: string) =>
      update((s) => {
        const gone = s.items.find((i) => i.path === path);
        if (gone?.localUrl) URL.revokeObjectURL(gone.localUrl);
        return { ...s, items: s.items.filter((i) => i.path !== path) };
      }),
    [update],
  );

  const reorder = useCallback(
    (from: number, to: number) => update((s) => ({ ...s, items: moveItem(s.items, from, to) })),
    [update],
  );

  const uploading = state.items.some((i) => i.progress !== undefined);
  const failed = state.items.some((i) => i.error);
  const platforms = useMemo(
    () => normalizePlatforms(state.platforms, state.items),
    [state.platforms, state.items],
  );

  const media: ReviewMedia[] = state.items
    .filter((i) => !i.error)
    .map(({ path, type, width, height }) => ({ path, type, width, height }));

  async function submit(status: ReviewStatus) {
    const draft: PostDraft = {
      id: state.postId,
      review_link_id: state.linkId,
      caption: state.caption,
      platforms,
      media,
      goes_live_at: state.goesLive ? etToIso(state.goesLive) : null,
      status,
    };
    const keep = new Set(media.map((m) => m.path));
    const removed = [...used.current].filter((p) => !keep.has(p));
    const post = await save.mutateAsync({ draft, isNew: state.isNew, removed });
    for (const p of removed) used.current.delete(p);
    saved.current = new Set(keep);
    setState((s) => ({ ...s, isNew: false, status: post.status, savedAt: post.updated_at }));
    setDirty(false);
    setFreshUploads(false);
    return post;
  }

  /** Leave the post without saving: files uploaded since the last save are removed. */
  async function discard() {
    if (!clientId) return;
    if (state.isNew) {
      if (used.current.size) await removeFolder(clientId, state.postId);
    } else await removeFiles([...used.current].filter((p) => !saved.current.has(p)));
  }

  // Local previews are freed when the page closes.
  const items = useRef(state.items);
  useEffect(() => {
    items.current = state.items;
  }, [state.items]);
  useEffect(
    () => () => {
      for (const i of items.current) if (i.localUrl) URL.revokeObjectURL(i.localUrl);
    },
    [],
  );

  return {
    state,
    dirty,
    update,
    load,
    addFiles,
    removeItem,
    reorder,
    uploading,
    failed,
    platforms,
    media,
    submit,
    discard,
    saving: save.isPending,
    /** Uploaded here and not saved yet: leaving would lose them. */
    hasUnsavedUploads: freshUploads,
  };
}

export type Composer = ReturnType<typeof useComposer>;
