// The post being edited on the Review page (22d): its media (uploading as soon as they're dropped), caption,
// platforms, time and link, and saving. Files go to {client}/{post}/{n}.{ext} with a new n each time, so a
// file is never overwritten; files taken out of a post are removed after the next successful save.
// Round 2 (11 Dec): a format per platform (picked from the media, changeable), per-platform captions, a poll,
// X thread parts (each with its own media, stored in the same folder) and a link card.
// Round B1 (14 Dec, 24c): a version per platform. Each version uses the main media or its own (files are shared by
// path, so a file is only removed when nothing uses it). The version being edited (`selected`) is the one the panel
// and the preview show, and where pasted images go.
// Polish round (16 Dec): "Its own media" starts empty, with "Copy main media" (it started as a copy, so Facebook's own
// media showed Instagram's photos). A new post starts with no platform ticked. TikTok has a sound line.
// Round B2 (14 Dec): a profile setup item (kind "profile"): one platform, no date.
// Overnight 1.1 (15 Dec): it holds every part at once: the banner and profile picture are one image each in the main
// media (tagged with `part`; a new one replaces it), the bio is the main caption.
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
  type VersionDraft,
} from "./review-api";
import { hasBanner, type PostKind, type ProfileImagePart } from "./profile-rules";
import {
  blankPoll,
  type Captions,
  domainOf,
  type FormatId,
  type Formats,
  type LinkCard,
  mediaFor,
  normalizePlatforms,
  normalizeUrl,
  partMediaProblem,
  platformsAfterAdd,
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
  REVIEW_PLATFORMS,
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
  /** Profile items: the part this image is. */
  part?: ProfileImagePart;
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
  /** Round B2: a post, or a profile setup item. */
  kind: PostKind;
  /** Not inserted yet: the first save inserts. */
  isNew: boolean;
  /** The main media. */
  items: ComposerItem[];
  /** Versions with "Its own media" (Round B1); the others use the main media. */
  own: Partial<Record<ReviewPlatform, ComposerItem[]>>;
  /** The version being edited (the panel, the preview tab, where pasted images go). */
  selected: ReviewPlatform | null;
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
  /** Polish round: TikTok's sound line ("" = "original sound · {name}"). */
  sound: string;
  /** "2026-12-28T12:00" in ET, or "". */
  goesLive: string;
  linkId: string | null;
  status: ReviewStatus | null;
  savedAt: string | null;
};

/** Where dropped files go: the main media, a version's own media, an X thread part (by its key), or one part of a
 * profile item (its banner or profile picture). */
export type MediaTarget =
  "main" | { own: ReviewPlatform } | { part: string } | { profile: ProfileImagePart };

const blankLink = (): LinkState => ({ input: "", card: null, loading: false });
const newPart = (): ComposerPart => ({ key: crypto.randomUUID(), text: "", items: [] });

const blank = (kind: PostKind = "post"): ComposerState => ({
  postId: crypto.randomUUID(),
  kind,
  // A new profile item starts on LinkedIn (23e); the team picks the platform. Polish round: a new post starts with
  // none ticked (it was Instagram), so nothing goes somewhere by accident.
  isNew: true,
  items: [],
  own: {},
  selected: kind === "profile" ? "linkedin" : null,
  title: "",
  caption: "",
  platforms: kind === "profile" ? ["linkedin"] : [],
  formats: {},
  captions: {},
  poll: null,
  thread: [],
  link: blankLink(),
  sound: "",
  goesLive: "",
  linkId: null,
  status: null,
  savedAt: null,
});

const toItem = (m: ReviewMedia): ComposerItem => ({ ...m, key: m.path });

const fromPost = (post: ReviewPost): ComposerState => ({
  postId: post.id,
  kind: post.kind ?? "post",
  isNew: false,
  items: post.media.map(toItem),
  own: Object.fromEntries(
    post.versions.filter((v) => v.media).map((v) => [v.platform, v.media!.map(toItem)]),
  ),
  selected: post.platforms[0] ?? null,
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
  sound: post.versions.find((v) => v.platform === "tiktok")?.sound ?? "",
  goesLive: post.goes_live_at ? isoToEt(post.goes_live_at) : "",
  linkId: post.review_link_id,
  status: post.status,
  savedAt: post.updated_at,
});

/** What's saved for a list of files (failed uploads left out). */
const stored = (items: ComposerItem[]): ReviewMedia[] =>
  items
    .filter((i) => !i.error)
    .map(({ path, type, width, height, pages, part }) =>
      type === "pdf"
        ? { path, type, width, height, pages: pages ?? null }
        : part
          ? { path, type, width, height, part }
          : { path, type, width, height },
    );

/** Every file in the post (a file shared by the main media and a version's own media is listed once). */
const allItems = (s: ComposerState) => {
  const out = new Map<string, ComposerItem>();
  for (const i of [...s.items, ...Object.values(s.own).flat(), ...s.thread.flatMap((p) => p.items)])
    if (!out.has(i.path)) out.set(i.path, i);
  return [...out.values()];
};

/** The list a target points at (null: a thread part that's gone). */
function listOf(s: ComposerState, target: MediaTarget): ComposerItem[] | null {
  if (target === "main") return s.items;
  if ("profile" in target) return s.items.filter((i) => i.part === target.profile);
  if ("own" in target) return s.own[target.own] ?? null;
  return s.thread.find((p) => p.key === target.part)?.items ?? null;
}

/** The same state with one list changed. */
function withList(
  s: ComposerState,
  target: MediaTarget,
  change: (items: ComposerItem[]) => ComposerItem[],
): ComposerState {
  if (target === "main") return { ...s, items: change(s.items) };
  if ("profile" in target) {
    const mine = change(s.items.filter((i) => i.part === target.profile));
    const others = s.items.filter((i) => i.part !== target.profile);
    // Banner first, then the picture (the order they're saved in).
    const items = target.profile === "banner" ? [...mine, ...others] : [...others, ...mine];
    return { ...s, items };
  }
  if ("own" in target)
    return { ...s, own: { ...s.own, [target.own]: change(s.own[target.own] ?? []) } };
  return {
    ...s,
    thread: s.thread.map((p) => (p.key === target.part ? { ...p, items: change(p.items) } : p)),
  };
}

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
  const load = useCallback(
    (post: ReviewPost | null, linkId: string | null = null, kind: PostKind = "post"): string => {
      const next = post ? fromPost(post) : { ...blank(kind), linkId };
      const paths = allItems(next).map((i) => i.path);
      used.current = new Set(paths);
      saved.current = new Set(paths);
      latestLink.current = "";
      setState(next);
      setDirty(false);
      setFreshUploads(false);
      return next.postId;
    },
    [],
  );

  /** Change one file, wherever it is (the post or a thread part). */
  const setItem = (path: string, change: Partial<ComposerItem>) =>
    setState((s) => {
      const map = (items: ComposerItem[]) =>
        items.map((i) => (i.path === path ? { ...i, ...change } : i));
      return {
        ...s,
        items: map(s.items),
        own: Object.fromEntries(Object.entries(s.own).map(([k, list]) => [k, map(list!)])),
        thread: s.thread.map((p) => ({ ...p, items: map(p.items) })),
      };
    });

  /** Drop or browse: check, then prepare and upload each file at once. */
  const addFiles = useCallback(
    (files: File[], target: MediaTarget = "main"): string[] => {
      if (!clientId) return [];
      const part =
        target !== "main" && "part" in target
          ? state.thread.find((p) => p.key === target.part)
          : null;
      const profilePart = target !== "main" && "profile" in target ? target.profile : undefined;
      const existing = listOf(state, target);
      if (!existing) return [];
      const profile = state.kind === "profile";
      // A profile item's banner or picture is one image: a new one replaces it (only its own part).
      const { accept: checked, errors } = checkAdd(profile ? [] : existing, files);
      let accept = checked;
      if (profile) {
        const images = checked.filter((a) => a.type === "image");
        if (images.length < checked.length)
          errors.push("A profile image is a photo, not a video or PDF.");
        if (images.length > 1) errors.push("A profile image is one photo: the first one was used.");
        accept = images.slice(0, 1);
      }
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
        ...(profilePart ? { part: profilePart } : {}),
      }));
      update((s) => {
        const next = withList(s, target, (items) => (profile ? fresh : [...items, ...fresh]));
        if (profile || target !== "main") return next;
        // A PDF on a post ticked for Instagram: LinkedIn is the one that can take it.
        const platforms = platformsAfterAdd(next.platforms, next.items, next.own);
        if (platforms.join() === next.platforms.join()) return next;
        return { ...next, platforms, selected: platforms[0] ?? next.selected };
      });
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
    [clientId, state, update],
  );

  /** Take a file out of one list (the main media, a version's own, a thread part). */
  const removeItem = useCallback(
    (path: string, target: MediaTarget = "main") =>
      update((s) => {
        const next = withList(s, target, (items) => items.filter((i) => i.path !== path));
        // Its local preview is freed once nothing shows the file any more.
        const gone = allItems(s).find((i) => i.path === path);
        if (gone?.localUrl && !allItems(next).some((i) => i.path === path))
          URL.revokeObjectURL(gone.localUrl);
        return next;
      }),
    [update],
  );

  const reorder = useCallback(
    (from: number, to: number, target: MediaTarget = "main") =>
      update((s) => withList(s, target, (items) => moveItem(items, from, to))),
    [update],
  );

  /** "Main media" / "Its own media" for a version. Its own starts empty (Polish round; "Copy main media" fills it). */
  const setOwnMedia = useCallback(
    (platform: ReviewPlatform, on: boolean) =>
      update((s) => {
        const own = { ...s.own };
        if (on) own[platform] = own[platform] ?? [];
        else delete own[platform];
        const next = { ...s, own };
        for (const i of allItems(s))
          if (i.localUrl && !allItems(next).some((n) => n.path === i.path))
            URL.revokeObjectURL(i.localUrl);
        return next;
      }),
    [update],
  );

  /** "Copy main media": the version's own media gets the main media's files (shared by path), after what it has. */
  const copyMainMedia = useCallback(
    (platform: ReviewPlatform) =>
      update((s) => {
        const mine = s.own[platform] ?? [];
        const add = s.items.filter((i) => !i.error && !mine.some((m) => m.path === i.path));
        return { ...s, own: { ...s.own, [platform]: [...mine, ...add.map((i) => ({ ...i }))] } };
      }),
    [update],
  );

  /** Polish round: TikTok's sound line. */
  const setSound = useCallback((sound: string) => update((s) => ({ ...s, sound })), [update]);

  /** Turn a version on (it becomes the one edited) or off. */
  const setPlatform = useCallback(
    (platform: ReviewPlatform, on: boolean) =>
      update((s) => {
        const platforms = on
          ? REVIEW_PLATFORMS.filter((p) => p === platform || s.platforms.includes(p))
          : s.platforms.filter((p) => p !== platform);
        const own = { ...s.own };
        if (!on) delete own[platform];
        const selected = on
          ? platform
          : s.selected === platform
            ? (platforms[0] ?? null)
            : s.selected;
        return { ...s, platforms, own, selected };
      }),
    [update],
  );

  /** A profile item's platform (one only). A banner stays in the form but isn't saved for Instagram or TikTok. */
  const setProfilePlatform = useCallback(
    (platform: ReviewPlatform) =>
      update((s) => ({ ...s, platforms: [platform], selected: platform })),
    [update],
  );

  /** Pick the version to edit (not a change to the post). */
  const select = useCallback(
    (platform: ReviewPlatform) => setState((s) => ({ ...s, selected: platform })),
    [],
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
  const profile = state.kind === "profile";
  const platforms = useMemo(
    () =>
      profile
        ? state.platforms.slice(0, 1)
        : normalizePlatforms(state.platforms, state.items, state.own),
    [profile, state.platforms, state.items, state.own],
  );
  // A profile item: its banner (where the platform has one) and its profile picture.
  const media: ReviewMedia[] = profile
    ? stored(
        state.items.filter(
          (i) =>
            i.part === "avatar" || (i.part === "banner" && hasBanner(platforms[0] ?? "linkedin")),
        ),
      )
    : stored(state.items);
  const formats = useMemo(
    () => (profile ? {} : resolveFormats(platforms, state.formats, state.items, state.own)),
    [profile, platforms, state.formats, state.items, state.own],
  );
  /** The files a version shows: its own, else the main media. */
  const itemsFor = (p: ReviewPlatform) => mediaFor(p, state.items, state.own);
  /** Where pasted or dropped files go for the version being edited. */
  const selectedTarget: MediaTarget = profile
    ? { profile: "avatar" }
    : state.selected && state.own[state.selected]
      ? { own: state.selected }
      : "main";

  /** The post and its versions as they'd be saved now (also what "Saving sends … back" compares). */
  function draftOf(status: ReviewStatus | null): PostDraft {
    const linkUrl = normalizeUrl(state.link.input);
    const link: LinkCard | null = linkUrl
      ? state.link.card?.url === linkUrl
        ? state.link.card
        : { url: linkUrl, domain: domainOf(linkUrl), title: null, image: null }
      : null;
    if (profile)
      return {
        id: state.postId,
        review_link_id: state.linkId,
        title: state.title.trim() || null,
        caption: state.caption,
        media,
        goes_live_at: null,
        status: status ?? state.status ?? "draft",
        kind: "profile",
        versions: platforms.map((p) => ({
          platform: p,
          format: "profile",
          caption: null,
          media: null,
          poll: null,
          thread: [],
          link: null,
          sound: null,
          position: REVIEW_PLATFORMS.indexOf(p),
        })),
      };
    const versions: VersionDraft[] = platforms
      .filter((p) => formats[p])
      .map((p) => {
        const format = formats[p]!;
        const own = state.own[p];
        return {
          platform: p,
          format,
          caption: state.captions[p] ?? null,
          media: own ? stored(own) : null,
          poll: format === "poll" ? state.poll : null,
          thread:
            p === "x" && format === "thread"
              ? state.thread.map((part) => ({ text: part.text, media: stored(part.items) }))
              : [],
          link: format === "link" ? link : null,
          sound:
            p === "tiktok" ? state.sound.trim().replace(/\s+/g, " ").slice(0, 150) || null : null,
          position: REVIEW_PLATFORMS.indexOf(p),
        };
      });
    return {
      id: state.postId,
      review_link_id: state.linkId,
      title: state.title.trim() || null,
      caption: state.caption,
      media,
      goes_live_at: state.goesLive ? etToIso(state.goesLive) : null,
      status: status ?? state.status ?? "draft",
      kind: "post",
      versions,
    };
  }

  async function submit(status: ReviewStatus) {
    const draft = draftOf(status);
    const keep = new Set(
      [
        ...media,
        ...draft.versions.flatMap((v) => [...(v.media ?? []), ...v.thread.flatMap((p) => p.media)]),
      ].map((m) => m.path),
    );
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
    setOwnMedia,
    copyMainMedia,
    setSound,
    setPlatform,
    setProfilePlatform,
    select,
    itemsFor,
    selectedTarget,
    draftOf,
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
