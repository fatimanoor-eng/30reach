// The post being edited on the Review page (22d): its media (uploading as soon as they're dropped), caption,
// platforms, time and link, and saving. Files go to {client}/{post}/{n}.{ext} with a new n each time, so a
// file is never overwritten; files taken out of a post are removed after the next successful save.
// Round 2 (11 Dec): a format per platform (picked from the media, changeable), per-platform captions, a poll,
// X thread parts (each with its own media, stored in the same folder) and a link card.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchLinkCard,
  type PostDraft,
  removeFiles,
  removeFolder,
  type ReviewPost,
  type ReviewStatus,
  uploadWithProgress,
  useSavePost,
} from "./review-api";
import {
  blankPoll,
  type Captions,
  domainOf,
  type FormatId,
  type Formats,
  type LinkCard,
  normalizePlatforms,
  normalizeUrl,
  partMediaProblem,
  type Poll,
  resolveFormats,
} from "./review-formats";
import { prepareImage, preparePdf, prepareVideo } from "./review-media";
import {
  checkAdd,
  etToIso,
  extensionFor,
  isoToEt,
  type MediaType,
  mediaPath,
  moveItem,
  nextMediaNumber,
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
  pages?: number | null;
  /** While uploading: a local preview. */
  localUrl?: string;
  /** 0–1 while uploading; undefined when the file is stored. */
  progress?: number;
  error?: string;
};

export type ComposerPart = { key: string; text: string; items: ComposerItem[] };

export type LinkState = { input: string; card: LinkCard | null; loading: boolean };

export type ComposerState = {
  postId: string;
  /** Not inserted yet: the first save inserts. */
  isNew: boolean;
  items: ComposerItem[];
  /** Part 2: shown to the client in the list ("" = the caption's first line). */
  title: string;
  caption: string;
  platforms: ReviewPlatform[];
  /** Formats picked by hand; the others follow the media. */
  formats: Formats;
  captions: Captions;
  poll: Poll | null;
  /** X thread, parts 2 and on. */
  thread: ComposerPart[];
  link: LinkState;
  /** "2026-12-28T12:00" in ET, or "". */
  goesLive: string;
  linkId: string | null;
  status: ReviewStatus | null;
  savedAt: string | null;
};

/** Where dropped files go: the post, or an X thread part (by its key). */
export type MediaTarget = "main" | { part: string };

const blankLink = (): LinkState => ({ input: "", card: null, loading: false });
const newPart = (): ComposerPart => ({ key: crypto.randomUUID(), text: "", items: [] });

const blank = (): ComposerState => ({
  postId: crypto.randomUUID(),
  isNew: true,
  items: [],
  title: "",
  caption: "",
  platforms: ["instagram"],
  formats: {},
  captions: {},
  poll: null,
  thread: [],
  link: blankLink(),
  goesLive: "",
  linkId: null,
  status: null,
  savedAt: null,
});

const toItem = (m: ReviewMedia): ComposerItem => ({ ...m, key: m.path });

const fromPost = (post: ReviewPost): ComposerState => ({
  postId: post.id,
  isNew: false,
  items: post.media.map(toItem),
  title: post.title ?? "",
  caption: post.caption,
  platforms: post.platforms,
  formats: post.formats ?? {},
  captions: post.captions ?? {},
  poll: post.poll ?? null,
  thread: (post.thread ?? []).map((p) => ({
    ...newPart(),
    text: p.text,
    items: p.media.map(toItem),
  })),
  link: post.link ? { input: post.link.url, card: post.link, loading: false } : blankLink(),
  goesLive: post.goes_live_at ? isoToEt(post.goes_live_at) : "",
  linkId: post.review_link_id,
  status: post.status,
  savedAt: post.updated_at,
});

/** What's saved for a list of files (failed uploads left out). */
const stored = (items: ComposerItem[]): ReviewMedia[] =>
  items
    .filter((i) => !i.error)
    .map(({ path, type, width, height, pages }) =>
      type === "pdf"
        ? { path, type, width, height, pages: pages ?? null }
        : { path, type, width, height },
    );

const allItems = (s: ComposerState) => [...s.items, ...s.thread.flatMap((p) => p.items)];

const CONTENT_TYPE = (type: MediaType, path: string) =>
  type === "image"
    ? "image/jpeg"
    : type === "pdf"
      ? "application/pdf"
      : path.endsWith(".mov")
        ? "video/quicktime"
        : "video/mp4";

export function useComposer(clientId: string | undefined) {
  const [state, setState] = useState<ComposerState>(blank);
  const [dirty, setDirty] = useState(false);
  /** Files uploaded since the last save or load (leaving would lose them). */
  const [freshUploads, setFreshUploads] = useState(false);
  /** Every path this post has used (saved or uploaded here): for n, and to clean up. */
  const used = useRef<Set<string>>(new Set());
  const saved = useRef<Set<string>>(new Set());
  const latestLink = useRef("");
  const save = useSavePost(clientId);

  const update = useCallback((change: (s: ComposerState) => ComposerState) => {
    setState(change);
    setDirty(true);
  }, []);

  /** Open a saved post, or start a new one (in `linkId`, or none = a draft). Returns the post's id. */
  const load = useCallback((post: ReviewPost | null, linkId: string | null = null): string => {
    const next = post ? fromPost(post) : { ...blank(), linkId };
    const paths = allItems(next).map((i) => i.path);
    used.current = new Set(paths);
    saved.current = new Set(paths);
    latestLink.current = "";
    setState(next);
    setDirty(false);
    setFreshUploads(false);
    return next.postId;
  }, []);

  /** Change one file, wherever it is (the post or a thread part). */
  const setItem = (path: string, change: Partial<ComposerItem>) =>
    setState((s) => {
      const map = (items: ComposerItem[]) =>
        items.map((i) => (i.path === path ? { ...i, ...change } : i));
      return {
        ...s,
        items: map(s.items),
        thread: s.thread.map((p) => ({ ...p, items: map(p.items) })),
      };
    });

  /** Drop or browse: check, then prepare and upload each file at once. */
  const addFiles = useCallback(
    (files: File[], target: MediaTarget = "main"): string[] => {
      if (!clientId) return [];
      const part = target === "main" ? null : state.thread.find((p) => p.key === target.part);
      if (target !== "main" && !part) return [];
      const existing = part ? part.items : state.items;
      const { accept: checked, errors } = checkAdd(existing, files);
      let accept = checked;
      if (part) {
        // An X thread part: up to 4 images or one video, never a PDF.
        const noPdf = checked.filter((a) => a.type !== "pdf");
        if (noPdf.length < checked.length) errors.push("X can’t post a PDF.");
        accept = noPdf;
        while (accept.length && partMediaProblem([...existing, ...accept]))
          accept = accept.slice(0, -1);
        if (accept.length < noPdf.length)
          errors.push("A thread part takes up to 4 images or one video.");
      }
      const postId = state.postId;
      let n = nextMediaNumber([...used.current]);
      const added = accept.map(({ file, type }) => {
        const path = mediaPath(clientId, postId, n++, extensionFor(type, file));
        used.current.add(path);
        return { file, type, path };
      });
      if (!added.length) return errors;
      setFreshUploads(true);
      const fresh: ComposerItem[] = added.map(({ file, type, path }) => ({
        key: path,
        path,
        type,
        width: null,
        height: null,
        localUrl: URL.createObjectURL(file),
        progress: 0,
      }));
      update((s) =>
        part
          ? {
              ...s,
              thread: s.thread.map((p) =>
                p.key === part.key ? { ...p, items: [...p.items, ...fresh] } : p,
              ),
            }
          : { ...s, items: [...s.items, ...fresh] },
      );
      for (const { file, type, path } of added)
        void (async () => {
          try {
            const prepared =
              type === "image"
                ? await prepareImage(file)
                : type === "pdf"
                  ? await preparePdf(file)
                  : await prepareVideo(file);
            setItem(path, {
              width: prepared.width,
              height: prepared.height,
              pages: "pages" in prepared ? (prepared.pages as number | null) : undefined,
            });
            await uploadWithProgress(path, prepared.blob, CONTENT_TYPE(type, path), (p) =>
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
    [clientId, state.items, state.thread, state.postId, update],
  );

  const removeItem = useCallback(
    (path: string) =>
      update((s) => {
        const gone = allItems(s).find((i) => i.path === path);
        if (gone?.localUrl) URL.revokeObjectURL(gone.localUrl);
        return {
          ...s,
          items: s.items.filter((i) => i.path !== path),
          thread: s.thread.map((p) => ({ ...p, items: p.items.filter((i) => i.path !== path) })),
        };
      }),
    [update],
  );

  const reorder = useCallback(
    (from: number, to: number) => update((s) => ({ ...s, items: moveItem(s.items, from, to) })),
    [update],
  );

  const setFormat = useCallback(
    (platform: ReviewPlatform, format: FormatId) =>
      update((s) => ({
        ...s,
        formats: { ...s.formats, [platform]: format },
        // A poll starts with two empty options; a thread with an empty part 2.
        poll: format === "poll" && !s.poll ? blankPoll() : s.poll,
        thread: format === "thread" && !s.thread.length ? [newPart()] : s.thread,
      })),
    [update],
  );

  /** A platform's own caption; undefined goes back to the main caption. */
  const setPlatformCaption = useCallback(
    (platform: ReviewPlatform, caption: string | undefined) =>
      update((s) => {
        const captions = { ...s.captions };
        if (caption === undefined) delete captions[platform];
        else captions[platform] = caption;
        return { ...s, captions };
      }),
    [update],
  );

  const setPoll = useCallback(
    (change: (p: Poll) => Poll) => update((s) => ({ ...s, poll: change(s.poll ?? blankPoll()) })),
    [update],
  );

  const addPart = useCallback(
    () => update((s) => ({ ...s, thread: [...s.thread, newPart()] })),
    [update],
  );
  const setPartText = useCallback(
    (key: string, text: string) =>
      update((s) => ({
        ...s,
        thread: s.thread.map((p) => (p.key === key ? { ...p, text } : p)),
      })),
    [update],
  );
  const removePart = useCallback(
    (key: string) =>
      update((s) => {
        for (const i of s.thread.find((p) => p.key === key)?.items ?? [])
          if (i.localUrl) URL.revokeObjectURL(i.localUrl);
        return { ...s, thread: s.thread.filter((p) => p.key !== key) };
      }),
    [update],
  );

  /** Typing the link; its card is fetched by fetchCard (on blur or Enter). */
  const setLinkInput = useCallback(
    (input: string) =>
      update((s) => ({
        ...s,
        link: {
          input,
          card: s.link.card && s.link.card.url === normalizeUrl(input) ? s.link.card : null,
          loading: false,
        },
      })),
    [update],
  );
  const fetchCard = useCallback(async () => {
    const url = normalizeUrl(state.link.input);
    if (!url || state.link.card?.url === url || latestLink.current === url) return;
    latestLink.current = url;
    setState((s) => ({ ...s, link: { ...s.link, loading: true } }));
    const card = await fetchLinkCard(url);
    if (latestLink.current !== url) return;
    setState((s) =>
      normalizeUrl(s.link.input) === url ? { ...s, link: { ...s.link, card, loading: false } } : s,
    );
    latestLink.current = "";
  }, [state.link.input, state.link.card]);

  const everything = allItems(state);
  const uploading = everything.some((i) => i.progress !== undefined);
  const failed = everything.some((i) => i.error);
  const platforms = useMemo(
    () => normalizePlatforms(state.platforms, state.items),
    [state.platforms, state.items],
  );
  const media: ReviewMedia[] = stored(state.items);
  const formats = useMemo(
    () => resolveFormats(platforms, state.formats, state.items),
    [platforms, state.formats, state.items],
  );
  const uses = (f: FormatId) => Object.values(formats).includes(f);

  async function submit(status: ReviewStatus) {
    const linkUrl = normalizeUrl(state.link.input);
    const draft: PostDraft = {
      id: state.postId,
      review_link_id: state.linkId,
      title: state.title.trim() || null,
      caption: state.caption,
      platforms,
      media,
      goes_live_at: state.goesLive ? etToIso(state.goesLive) : null,
      status,
      formats,
      captions: Object.fromEntries(
        Object.entries(state.captions).filter(([p]) => platforms.includes(p as ReviewPlatform)),
      ),
      poll: uses("poll") ? state.poll : null,
      thread:
        formats.x === "thread"
          ? state.thread.map((p) => ({ text: p.text, media: stored(p.items) }))
          : [],
      link:
        uses("link") && linkUrl
          ? state.link.card?.url === linkUrl
            ? state.link.card
            : { url: linkUrl, domain: domainOf(linkUrl), title: null, image: null }
          : null,
    };
    const keep = new Set([...media, ...draft.thread.flatMap((p) => p.media)].map((m) => m.path));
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
  const items = useRef(everything);
  useEffect(() => {
    items.current = everything;
  });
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
    setFormat,
    setPlatformCaption,
    setPoll,
    addPart,
    setPartText,
    removePart,
    setLinkInput,
    fetchCard,
    uploading,
    failed,
    platforms,
    /** Every ticked platform's format, resolved from the media and the picks. */
    formats,
    media,
    submit,
    discard,
    saving: save.isPending,
    /** Uploaded here and not saved yet: leaving would lose them. */
    hasUnsavedUploads: freshUploads,
  };
}

export type Composer = ReturnType<typeof useComposer>;
