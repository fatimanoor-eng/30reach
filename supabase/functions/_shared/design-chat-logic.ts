// Design with Blip (2 Dec 2026, Figma 19m / 19n / M28d). Pure rules for the `design-chat` Edge Function,
// tested in design-chat-logic.test.ts. Blip is the art director: it never draws, it chooses how our templates
// are used (layout, style, words, slides, background colour, photo or scene) as JSON, and the app's renderer
// draws (text always fits). The draft types are mirrored in src/features/studio/blip-logic.ts.
//
// Cost: one Groq call per turn, ~1K tokens (the brief is facts, not raw JSON). Scenes: FLUX.1 schnell on
// Workers AI, ~173 of the free 10,000 units a day, only when asked, never with words in the picture.

export const LAYOUTS = ["cover", "quote", "number", "list", "photo", "point"] as const;
export type Layout = (typeof LAYOUTS)[number];
export const STYLES = ["light", "dark", "brand"] as const;
export type Style = (typeof STYLES)[number];
/** Where a slide's photo comes from: none, the one attached in the composer, a new scene, a brand photo, or
 * (edits) the one it already has. */
export const PHOTO_PICKS = ["none", "attached", "scene", "brand", "keep"] as const;
export type PhotoPick = (typeof PHOTO_PICKS)[number];

export type DraftSlide = {
  layout: Layout;
  headline: string;
  small: string;
  number: string;
  items: string[];
  fact: string;
  /** "Bigger headline": the renderer may set it 25 % larger (still fitted). */
  big: boolean;
  photo: PhotoPick;
};
export type Draft = { style: Style; bg: string | null; slides: DraftSlide[] };
export type Turn = {
  reply: string;
  chips: string[];
  mode: "options" | "edit" | "answer";
  posts: Draft[];
  scene: string | null;
};

export const MAX_SLIDES = 10;
export const MAX_OPTIONS = 4;
/** Carousels (live test, 3 Dec): 2 options (each a whole carousel); "another option" makes 1 more. */
export const CAROUSEL_OPTIONS = 2;
/** A carousel's end slide when Blip gives none. */
export const DEFAULT_CTA = "Save this for later";

// ───────────────────────────────────────────── carousels (live test, 3 Dec)
//
// "A carousel with 3 tips for learning Spanish" came back as 4 single posts with every tip on one slide.
// Whether a request is a carousel is decided here, in code (not left to the model): then each option is a
// cover, one slide per point and an end slide.

const COUNT = String.raw`(?:\d+|two|three|four|five|six|seven|eight|nine|ten|a few|several|some|top \d+)`;
const POINT_WORDS = String.raw`tips|steps|points|ways|reasons|myths|habits|mistakes|facts|rules|signs|lessons|tricks|hacks|ideas|things|questions`;
// Plural points that read as a list even without a number ("tips for learning Spanish").
const LIST_WORDS =
  /\b(tips|steps|ways|reasons|myths|habits|mistakes|facts|rules|signs|lessons|tricks|hacks)\b/i;

/** One post on purpose: "a single post", "one slide", "just one image". */
export const wantsSingle = (message: string) =>
  /\b(single|one|1)[- ](post|slide|image|picture|graphic)\b/i.test(message);

/** A carousel was asked for: the word, slides / swiping, or several tips / steps / points. */
export function wantsCarousel(message: string, cardFormat?: string | null): boolean {
  if (wantsSingle(message)) return false;
  if (/\b(carousel|slides|slideshow|swipe)\b/i.test(message)) return true;
  if (new RegExp(String.raw`\b${COUNT}\s+(?:[a-z-]+\s+)?(?:${POINT_WORDS})\b`, "i").test(message))
    return true;
  if (LIST_WORDS.test(message)) return true;
  return /^(carousel|document)$/i.test(cardFormat ?? "");
}

/** "Another option": one more carousel, not two. */
export const wantsOneMore = (message: string) => /\b(another|one more)\b/i.test(message);

const ORDINALS = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];

/**
 * Which slide a change is about: "slide 2", "the second slide", "the cover", "the last / end slide".
 * 0-based; null = the whole post. `count` = the open post's slides.
 */
export function slideRef(message: string, count: number): number | null {
  const m = message.match(/\bslide\s*(\d{1,2})\b/i);
  if (m) {
    const i = Number(m[1]) - 1;
    return i >= 0 && i < count ? i : null;
  }
  const ord = message.match(new RegExp(String.raw`\b(${ORDINALS.join("|")})\s+slide\b`, "i"));
  if (ord) {
    const i = ORDINALS.indexOf(ord[1].toLowerCase());
    return i < count ? i : null;
  }
  if (/\b(last|end|final)\s+slide\b/i.test(message) && count > 1) return count - 1;
  if (/\bcover\b/i.test(message) && count > 1) return 0;
  return null;
}

// ───────────────────────────────────────────── scenes (Workers AI allowance)

/** Workers AI's free allowance (neurons a day, resets 00:00 UTC). */
export const DAILY_UNITS = 10_000;
/** FLUX.1 schnell, 1024 × 1024, 4 steps: 4 tiles × (4.8 + 9.6 × 4) ≈ 173 neurons (measured price list). */
export const SCENE_UNITS = 173;
export const SCENE_STEPS = 4;
/** Scenes stop when fewer than this many are left, so a turn never runs into the hard limit. */
export const SCENES_FLOOR = 2;

export const scenesLeft = (usedUnits: number) =>
  Math.max(0, Math.floor((DAILY_UNITS - Math.max(0, usedUnits)) / SCENE_UNITS));
export const canMakeScene = (usedUnits: number) => scenesLeft(usedUnits) >= SCENES_FLOOR;

/** 00:00 UTC today, as an ISO string (usage_events are summed from here). */
export function utcDayStart(now = new Date()): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
}

/**
 * The FLUX prompt: what was asked + the brand's image recipe and colours, and always "no text". Words asked
 * for in quotes go on the post (the template), never into the picture, so they're taken out here.
 */
export function scenePrompt(
  request: string,
  o: { recipe?: string; lighting?: string; palette: readonly string[] },
): string {
  const ask = request
    .replace(/["“”'‘’][^"“”'‘’]{0,80}["“”'‘’]/g, "")
    .replace(
      /\b(text|words?|letters?|caption|headline|logo|says?|saying|reads?|written)\b[^.,;]*/gi,
      "",
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  return [
    ask || "A calm, simple background scene",
    o.recipe?.slice(0, 240),
    o.lighting ? `Lighting: ${o.lighting.slice(0, 80)}.` : "",
    o.palette.length ? `Colour palette: ${o.palette.slice(0, 5).join(", ")}.` : "",
    "Leave calm empty space for a headline. No text, no letters, no words, no numbers, no logos, no signs, no watermarks, no faces looking at the camera.",
  ]
    .filter(Boolean)
    .join(" ");
}

// ───────────────────────────────────────────── the brief

export type PostFacts = {
  size: string;
  style: Style;
  bg: string | null;
  slides: {
    layout: Layout;
    headline: string;
    small?: string;
    number?: string;
    items?: string[];
    fact?: string;
    big?: boolean;
    photo: boolean;
  }[];
};

const clip = (s: string | undefined, n: number) =>
  (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** The open post as a few lines (≈ 60–120 tokens), not raw JSON. */
export function postFacts(p: PostFacts): string {
  const head = `Open post: ${p.size}, style ${p.style}${p.bg ? `, background ${p.bg}` : ""}, ${p.slides.length} slide${p.slides.length === 1 ? "" : "s"}.`;
  const slides = p.slides.slice(0, MAX_SLIDES).map((s, i) => {
    const parts = [
      `${i + 1}. ${s.layout}`,
      `headline "${clip(s.headline, 90)}"`,
      s.small ? `small "${clip(s.small, 40)}"` : "",
      s.number ? `number "${clip(s.number, 8)}"` : "",
      s.items?.length
        ? `items ${s.items
            .slice(0, 5)
            .map((x) => `"${clip(x, 50)}"`)
            .join(", ")}`
        : "",
      s.fact ? `fact "${clip(s.fact, 120)}"` : "",
      s.big ? "big headline" : "",
      s.photo ? (s.layout === "photo" ? "has a photo" : "has a background picture") : "",
    ];
    return parts.filter(Boolean).join(" · ");
  });
  return [head, ...slides].join("\n");
}

const S = { type: "string" };
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const LIST = { type: "array", items: S };

export const TURN_SCHEMA = {
  name: "design_turn",
  schema: obj({
    reply: S,
    chips: LIST,
    mode: { type: "string", enum: ["options", "edit", "answer"] },
    words: obj({
      lead: { type: "string", enum: [...LAYOUTS, ""] },
      headlines: LIST,
      small: S,
      label: S,
      number: S,
      items: LIST,
      fact: S,
      slides: LIST,
      cta: S,
      photo: { type: "string", enum: [...PHOTO_PICKS] },
      bg: S,
    }),
    posts: {
      type: "array",
      items: obj({
        style: { type: "string", enum: [...STYLES] },
        bg: S,
        slides: {
          type: "array",
          items: obj({
            layout: { type: "string", enum: [...LAYOUTS] },
            headline: S,
            small: S,
            number: S,
            items: { type: "array", items: S },
            fact: S,
            big: { type: "boolean" },
            photo: { type: "string", enum: [...PHOTO_PICKS] },
          }),
        },
      }),
    },
    scene: S,
  }),
};

export function turnSystem(o: {
  client: string;
  rules: string;
  scenes: boolean;
  /** Live test (3 Dec): code decided this is a carousel. */
  carousel?: boolean;
}): string {
  return [
    `You are Blip, art director at Breakthirty, making social posts for ${o.client}. You choose words and how the templates are used; the app draws them. JSON only.`,
    "mode: options = a NEW post: fill `words` (the app makes 4 options from them), posts []. edit = a change to the open post: ONE post in `posts`, the whole post after the change, the rest as it was; words: lead '' and the rest empty. answer = a question: reply only.",
    "words: lead = the template you'd pick; headlines = 3–4 different headlines (≤ 60 chars); small = a short line (≤ 30); label = 'Myth' for myth vs fact (then the headlines state the myth as people say it, e.g. 'GLP-1 is a shortcut'), else a 1–2 word label; number = a big number if the idea has one ('40%'), else ''; items = 3–5 short points (≤ 50) when useful; fact = the answer to a myth (≤ 140), else ''; slides = carousel slide lines (≤ 60) only when they want a carousel, else []; cta = a carousel's end slide (≤ 40), else ''; photo / bg as below.",
    o.carousel
      ? "This is a CAROUSEL: slides = one point per slide (3–8 lines, ≤ 60 chars each; never all the points on one slide), headlines = cover headlines, cta = the end slide ('Save this for later', 'Follow for more tips'). In an edit, change only the slide they name and keep the others word for word."
      : "",
    "Templates: cover (statement) · quote (myth or quote + fact) · number (big number + line) · list (headline + items) · photo (photo on top) · point (carousel slide).",
    "posts (edit): style light | dark | brand; bg '#RRGGBB' only when they name a colour, else ''; slides with layout, headline, small, number, items, fact, big (true only if they ask for a bigger headline), photo.",
    "photo: none · attached (theirs) · scene (new background picture) · brand · keep. On photo layout it's on top; elsewhere a soft background.",
    o.scenes
      ? "scene: if they want a background picture, one sentence of what's in it (never text), and photo 'scene'; else ''."
      : "scene: '' (none left today; say so if asked, use brand photos).",
    "reply: 1–2 short warm sentences, say which you'd pick. chips: 2–3 follow-ups ≤ 24 chars ('Use this one', 'Warmer', 'Try a photo').",
    `Follow the Design DNA and voice. ${o.rules}`,
  ].join("\n");
}

export function turnUser(o: {
  message: string;
  brief: string;
  open: string | null;
  history: readonly { role: "user" | "blip"; body: string }[];
  card?: string | null;
  /** Live test: the inspiration image, described (never the image itself). */
  inspiration?: string | null;
  attached: boolean;
  brandPhotos: number;
  size: string;
  platform: string;
}): string {
  return [
    o.brief,
    `Making: ${o.platform}, ${o.size}. Brand photos: ${o.brandPhotos}. Attached photo: ${o.attached ? "yes" : "no"}.`,
    o.card ? `From the calendar card: ${o.card}` : "",
    o.inspiration ?? "",
    o.open ?? "No post open yet.",
    o.history.length
      ? `Earlier:\n${o.history.map((h) => `${h.role === "user" ? "They" : "Blip"}: ${clip(h.body, 160)}`).join("\n")}`
      : "",
    `They say: ${clip(o.message, 600)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

// ───────────────────────────────────────────── checking the answer

const str = (v: unknown, n: number) => (typeof v === "string" ? clip(v, n) : "");
const hex = (v: unknown) =>
  typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toUpperCase() : null;

/** One slide as the templates can draw it: layouts that lack what they need fall back to the statement. */
export function cleanSlide(
  raw: unknown,
  o: { photos: { attached: boolean; brand: boolean; scene: boolean }; first: boolean },
): DraftSlide | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const headline = str(r.headline, 90);
  if (!headline) return null;
  let layout = (LAYOUTS as readonly string[]).includes(String(r.layout))
    ? (r.layout as Layout)
    : "cover";
  const items = (Array.isArray(r.items) ? r.items : [])
    .map((x) => str(x, 60))
    .filter(Boolean)
    .slice(0, 5);
  const number = str(r.number, 8);
  let photo = (PHOTO_PICKS as readonly string[]).includes(String(r.photo))
    ? (r.photo as PhotoPick)
    : "none";
  // A photo that isn't there: the next best one, or none.
  const have = (p: PhotoPick) =>
    p === "attached"
      ? o.photos.attached
      : p === "brand"
        ? o.photos.brand
        : p === "scene"
          ? o.photos.scene
          : true;
  if (!have(photo))
    photo = o.photos.attached ? "attached" : o.photos.brand && photo !== "none" ? "brand" : "none";
  if (layout === "number" && !number) layout = "cover";
  if (layout === "list" && items.length < 2) layout = "cover";
  if (layout === "photo" && photo === "none") layout = "cover";
  if (layout === "point" && o.first) layout = "cover";
  return {
    layout,
    headline,
    small: str(r.small, 40),
    number: layout === "number" ? number : "",
    items: layout === "list" ? items : [],
    fact: layout === "quote" ? str(r.fact, 160) : "",
    big: r.big === true,
    // On the photo layout: the picture on top. Anywhere else: a background behind the words.
    photo,
  };
}

export function cleanDraft(
  raw: unknown,
  photos: { attached: boolean; brand: boolean; scene: boolean },
): Draft | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const slides = (Array.isArray(r.slides) ? r.slides : [])
    .slice(0, MAX_SLIDES)
    .map((s) => cleanSlide(s, { photos, first: false }))
    .filter((s): s is DraftSlide => !!s)
    .map((s, i) => (i === 0 && s.layout === "point" ? { ...s, layout: "cover" as Layout } : s));
  if (!slides.length) return null;
  return {
    style: (STYLES as readonly string[]).includes(String(r.style)) ? (r.style as Style) : "light",
    bg: hex(r.bg),
    slides,
  };
}

/** Groq's answer → a Turn, or null (asked again once). An edit without an open post becomes options. */
export function validateTurn(
  raw: unknown,
  o: {
    hasOpen: boolean;
    photos: { attached: boolean; brand: boolean };
    scenes: boolean;
    /** The brand's palette: a bg that is one of its own colours becomes the matching style. */
    palette?: readonly { role: string; hex: string }[];
    /** Live test: an inspiration image's design steers the options (its template, its kind of picture). */
    inspiration?: Inspiration | null;
    /** Live test (3 Dec): a carousel was asked for (decided in code); `one` = "another option". */
    carousel?: boolean;
    one?: boolean;
    /** The open post as drafts (photos "keep"), and the slide a change names: only that slide changes. */
    open?: Draft | null;
    target?: number | null;
  },
): Turn | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const reply = str(r.reply, 300);
  // An inspiration with a photo and no scene from Blip: its own scene idea (still only when scenes are on).
  const scene = o.scenes
    ? str(r.scene, 300) || (o.inspiration?.hasPhoto ? o.inspiration.scene : "")
    : "";
  const photos = { ...o.photos, scene: !!scene };
  let mode = r.mode === "edit" ? "edit" : r.mode === "answer" ? "answer" : "options";
  if (mode === "edit" && !o.hasOpen) mode = "options";
  const edits = (Array.isArray(r.posts) ? r.posts : [])
    .map((p) => cleanDraft(p, photos))
    .filter((p): p is Draft => !!p)
    .map((p) => paletteBg(p, o.palette ?? []));
  // New posts: the words from Blip, the 4 options from code (different templates and styles, always).
  // A model that sent posts instead of words: their words are used.
  let posts: Draft[] = [];
  if (mode === "edit") posts = edits.slice(0, 1).map((d) => oneSlideEdit(d, o.open, o.target));
  else if (mode === "options") {
    const found = cleanWords(r.words, edits, photos);
    const words = found && o.inspiration ? steerWords(found, o.inspiration, photos.scene) : found;
    const carousels =
      words && o.carousel
        ? carouselOptions(words, photos, o.palette ?? [], o.one ? 1 : CAROUSEL_OPTIONS)
        : null;
    posts = carousels ?? (words ? optionsFromWords(words, photos, o.palette ?? []) : []);
  }
  if (mode !== "answer" && !posts.length) return null;
  if (!reply && mode === "answer") return null;
  let chips = (Array.isArray(r.chips) ? r.chips : [])
    .map((c) => str(c, 28))
    .filter(Boolean)
    .slice(0, 3);
  // Carousels: "Another option" is always offered (only 2 come at a time).
  if (mode === "options" && o.carousel && posts.length && posts[0].slides.length > 1)
    chips = ["Another option", ...chips.filter((c) => !/another|more option/i.test(c))].slice(0, 3);
  const usesScene = posts.some((p) => p.slides.some((sl) => sl.photo === "scene"));
  return {
    reply: reply || (mode === "edit" ? "Done." : "Here are some directions."),
    chips,
    mode: mode as Turn["mode"],
    posts: mode === "answer" ? [] : posts,
    scene: scene && usesScene ? scene : null,
  };
}

/**
 * Blip often "asks" for the brand's own background: that's a style, not an off-palette colour (which the
 * checks flag). bg = the bg colour → light, text → dark, primary → brand; accent / extra stay as asked.
 */
export function paletteBg(d: Draft, palette: readonly { role: string; hex: string }[]): Draft {
  if (!d.bg) return d;
  const role = palette.find((p) => p.hex.toUpperCase() === d.bg)?.role;
  const style =
    role === "bg" ? "light" : role === "text" ? "dark" : role === "primary" ? "brand" : null;
  return style ? { ...d, style, bg: null } : d;
}

export type Words = {
  lead: Layout;
  headlines: string[];
  small: string;
  label: string;
  number: string;
  items: string[];
  fact: string;
  slides: string[];
  /** A carousel's end slide (call to action). */
  cta: string;
  photo: PhotoPick;
  bg: string | null;
};

/** Blip's words for a new post (or, failing that, the words of the posts it sent). Null = nothing usable. */
export function cleanWords(
  raw: unknown,
  fallback: readonly Draft[],
  photos: { attached: boolean; brand: boolean; scene: boolean },
): Words | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const list = (v: unknown, n: number, max: number) =>
    (Array.isArray(v) ? v : [])
      .map((x) => str(x, max))
      .filter(Boolean)
      .slice(0, n);
  let headlines = list(r.headlines, 4, 90);
  if (!headlines.length)
    headlines = fallback
      .map((d) => d.slides[0]?.headline)
      .filter(Boolean)
      .slice(0, 4);
  if (!headlines.length) return null;
  const first = fallback[0]?.slides[0];
  let photo = (PHOTO_PICKS as readonly string[]).includes(String(r.photo))
    ? (r.photo as PhotoPick)
    : (first?.photo ?? "none");
  if (photo === "keep") photo = "none";
  if (photo === "scene" && !photos.scene)
    photo = photos.attached ? "attached" : photos.brand ? "brand" : "none";
  if (photo === "attached" && !photos.attached) photo = photos.brand ? "brand" : "none";
  if (photo === "brand" && !photos.brand) photo = "none";
  return {
    lead: (LAYOUTS as readonly string[]).includes(String(r.lead))
      ? (r.lead as Layout)
      : (first?.layout ?? "cover"),
    headlines,
    small: str(r.small, 40) || first?.small || "",
    label: str(r.label, 24),
    number: str(r.number, 8) || first?.number || "",
    items: list(r.items, 5, 60).length ? list(r.items, 5, 60) : (first?.items ?? []),
    fact: str(r.fact, 160) || first?.fact || "",
    slides: list(r.slides, MAX_SLIDES - 1, 90),
    cta: str(r.cta, 40),
    photo,
    bg: hex(r.bg),
  };
}

const OPTION_STYLES: Style[] = ["dark", "light", "brand", "light"];

/**
 * 4 options from the words: Blip's pick first, then the other templates the words can fill (a number for
 * "number", a fact or a Myth label for "quote", items for "list", a picture for "photo"), never twice;
 * styles in turn (dark, light, brand, light, as S2's options). A carousel adds its point slides to each.
 */
export function optionsFromWords(
  w: Words,
  photos: { attached: boolean; brand: boolean; scene: boolean },
  palette: readonly { role: string; hex: string }[] = [],
): Draft[] {
  const picture = w.photo !== "none";
  const can = (l: Layout) =>
    l === "number"
      ? !!w.number
      : l === "quote"
        ? !!w.fact || /myth|quote/i.test(w.label)
        : l === "list"
          ? w.items.length >= 2
          : l === "photo"
            ? picture || photos.attached || photos.brand || photos.scene
            : l === "cover";
  const order: Layout[] = [w.lead, "quote", "number", "list", "photo", "cover"];
  const layouts = [...new Set(order.filter((l) => l !== "point" && can(l)))];
  while (layouts.length < MAX_OPTIONS) layouts.push("cover");
  const extra: DraftSlide[] = w.slides.map((h) => ({
    layout: "point",
    headline: h,
    small: "",
    number: "",
    items: [],
    fact: "",
    big: false,
    photo: "none",
  }));
  const asked = w.bg; // an asked-for colour goes on Blip's pick only; the others show the brand's styles
  const drafts = layouts.slice(0, MAX_OPTIONS).map((layout, i) => {
    const photo: PhotoPick =
      layout === "photo"
        ? picture
          ? w.photo
          : photos.attached
            ? "attached"
            : photos.scene
              ? "scene"
              : "brand"
        : i === 0 && picture
          ? w.photo
          : "none";
    const cover: DraftSlide = {
      layout,
      headline: w.headlines[i % w.headlines.length],
      small: layout === "quote" ? w.label || "Myth" : layout === "number" ? w.small : w.small,
      number: layout === "number" ? w.number : "",
      items: layout === "list" ? w.items : [],
      fact: layout === "quote" ? w.fact : "",
      big: false,
      photo,
    };
    const draft: Draft = {
      style: OPTION_STYLES[i],
      bg: i === 0 ? asked : null,
      slides: [cover, ...extra],
    };
    return paletteBg(draft, palette);
  });
  return withPictures(drafts, w, photos);
}

const CAROUSEL_STYLES: Style[] = ["dark", "light", "brand"];

/**
 * Carousel options (live test, 3 Dec): each a cover (Blip's headline, "Swipe"), one point slide per point
 * (Blip's slide lines, else its items) and an end slide (the call to action). Null when there aren't 2 points
 * (then the usual single-post options). Option 1 is Blip's pick (its picture, its colour); option 2 another
 * headline and style.
 */
export function carouselOptions(
  w: Words,
  photos: { attached: boolean; brand: boolean; scene: boolean },
  palette: readonly { role: string; hex: string }[] = [],
  count = CAROUSEL_OPTIONS,
): Draft[] | null {
  const points = (w.slides.length >= 2 ? w.slides : w.items).slice(0, MAX_SLIDES - 2);
  if (points.length < 2) return null;
  const picture = w.photo !== "none";
  const blank = {
    small: "",
    number: "",
    items: [],
    fact: "",
    big: false,
    photo: "none" as PhotoPick,
  };
  const drafts = Array.from({ length: count }, (_, i): Draft => {
    const photoCover = i === 0 && picture && w.lead === "photo";
    const cover: DraftSlide = {
      ...blank,
      layout: photoCover ? "photo" : "cover",
      headline: w.headlines[i % w.headlines.length],
      small: w.small || "Swipe",
      photo: i === 0 && picture ? w.photo : "none",
    };
    const middle = points.map((h): DraftSlide => ({ ...blank, layout: "point", headline: h }));
    const end: DraftSlide = { ...blank, layout: "cover", headline: w.cta || DEFAULT_CTA };
    return paletteBg(
      {
        style: CAROUSEL_STYLES[i % CAROUSEL_STYLES.length],
        bg: i === 0 ? w.bg : null,
        slides: [cover, ...middle, end],
      },
      palette,
    );
  });
  return withPictures(drafts, w, photos);
}

/** The open post as drafts: every slide as it is (its picture kept). */
export function openDraft(spec: {
  style?: string;
  bg?: string | null;
  slides?: readonly {
    layout: string;
    headline: string;
    small?: string;
    number?: string;
    items?: string[];
    fact?: string;
    big?: boolean;
    photo?: unknown;
  }[];
}): Draft | null {
  const slides = (spec.slides ?? []).slice(0, MAX_SLIDES).map((sl): DraftSlide => ({
    layout: (LAYOUTS as readonly string[]).includes(sl.layout) ? (sl.layout as Layout) : "cover",
    headline: sl.headline ?? "",
    small: sl.small ?? "",
    number: sl.number ?? "",
    items: sl.items ?? [],
    fact: sl.fact ?? "",
    big: sl.big === true,
    photo: sl.photo ? "keep" : "none",
  }));
  if (!slides.length) return null;
  return {
    style: (STYLES as readonly string[]).includes(String(spec.style))
      ? (spec.style as Style)
      : "light",
    bg: spec.bg ?? null,
    slides,
  };
}

/**
 * "Make slide 2 shorter" (live test, 3 Dec): only the named slide changes, whatever else the model sent.
 * Its new version is the model's slide at that place (or its only slide); everything else stays as it was.
 */
export function oneSlideEdit(edit: Draft, open?: Draft | null, target?: number | null): Draft {
  if (!open || target === null || target === undefined || target >= open.slides.length) return edit;
  const changed =
    edit.slides.length === open.slides.length
      ? edit.slides[target]
      : edit.slides.length === 1
        ? edit.slides[0]
        : edit.slides[target];
  if (!changed) return edit;
  const slides = [...open.slides];
  // Only the whole post back says where a slide's template changed; a lone slide keeps its place's template
  // (a point stays a point). The cover is never a numbered point.
  const whole = edit.slides.length === open.slides.length;
  const layout = whole ? changed.layout : open.slides[target].layout;
  slides[target] = {
    ...changed,
    layout: target === 0 && layout === "point" ? open.slides[0].layout : layout,
  };
  return { style: open.style, bg: open.bg, slides };
}

/** How many of the 4 options show a picture when there is one to show (live test, 2 Dec). */
export const MIN_PICTURE_OPTIONS = 2;

/**
 * Live test (2 Dec): the first options were all words on flat colour. When a picture is available (the one
 * attached, a scene, brand photos), at least 2 options use one: the photo template counts; then a statement
 * (or number / quote / list) gets it as a background. Blip's own pick (option 1) stays as it chose.
 */
export function withPictures(
  drafts: Draft[],
  w: Pick<Words, "photo">,
  photos: { attached: boolean; brand: boolean; scene: boolean },
): Draft[] {
  const source: PhotoPick | null =
    w.photo !== "none"
      ? w.photo
      : photos.scene
        ? "scene"
        : photos.attached
          ? "attached"
          : photos.brand
            ? "brand"
            : null;
  if (!source) return drafts;
  let count = drafts.filter((d) => d.slides[0].photo !== "none").length;
  const out = drafts.map((d) => ({ ...d, slides: [...d.slides] }));
  for (const layout of ["cover", "number", "quote", "list"] as const) {
    for (let i = 1; i < out.length && count < MIN_PICTURE_OPTIONS; i++) {
      const first = out[i].slides[0];
      if (first.layout !== layout || first.photo !== "none") continue;
      out[i].slides[0] = { ...first, photo: source };
      count++;
    }
  }
  return out;
}

/** A short chat title from the first message ("Black Friday post, big 40% off"). */
export const chatTitle = (message: string) => {
  const t = clip(message, 120);
  return t.length > 60 ? `${t.slice(0, 57).replace(/\s+\S*$/, "")}…` : t;
};

// ───────────────────────────────────────────── photos → files

export type AssetRef = { bucket: string; path: string };
export type ResolvedSlide = Omit<DraftSlide, "photo"> & { photo: AssetRef | null };
export type ResolvedDraft = { style: Style; bg: string | null; slides: ResolvedSlide[] };

/**
 * Each slide's photo choice → a stored file. "scene" with no scene made (none left, or it failed) and other
 * missing pictures fall back to the attached photo, then a brand photo (in turn), then none; a photo layout
 * left without a picture becomes the statement. "keep" = the open post's photo on the same slide.
 */
export function resolvePhotos(
  d: Draft,
  o: {
    attached: AssetRef | null;
    brand: readonly AssetRef[];
    scene: AssetRef | null;
    keep?: readonly (AssetRef | null | undefined)[];
  },
  offset = 0,
): ResolvedDraft {
  let n = offset;
  const nextBrand = () => (o.brand.length ? o.brand[n++ % o.brand.length] : null);
  const slides = d.slides.map((s, i): ResolvedSlide => {
    let photo: AssetRef | null = null;
    if (s.photo === "keep") photo = o.keep?.[i] ?? null;
    else if (s.photo === "scene") photo = o.scene ?? o.attached ?? nextBrand();
    else if (s.photo === "attached") photo = o.attached ?? nextBrand();
    else if (s.photo === "brand") photo = nextBrand() ?? o.attached;
    const layout = s.layout === "photo" && !photo ? "cover" : s.layout;
    return { ...s, layout, photo };
  });
  return { style: d.style, bg: d.bg, slides };
}

// ───────────────────────────────────────────── inspiration images (live test, 2 Dec)
//
// "Redesign this in our brand": the vision model (qwen3.8-27b, free: ~8K tokens in and 1K out a minute)
// reads the image's DESIGN only (layout, hierarchy, mood, photo style). The image is never stored; only this
// short description is kept with the message. Words, logos and brand names in it are never transcribed.

export type Inspiration = {
  layout: Layout;
  hierarchy: string;
  mood: string;
  photoStyle: string;
  scene: string;
  hasPhoto: boolean;
  bigNumber: boolean;
};

/** The browser's JPEG data URL, ≤ 768 px on the long side (~700 tokens). */
export const MAX_INSPIRATION_CHARS = 900_000;
export const INSPIRATION_TOKENS = 350;

export const INSPIRATION_SCHEMA = {
  name: "inspiration",
  schema: obj({
    layout: { type: "string", enum: [...LAYOUTS] },
    hierarchy: S,
    mood: S,
    photo_style: S,
    scene: S,
    has_photo: { type: "boolean" },
    big_number: { type: "boolean" },
  }),
};

export function inspirationSystem(): string {
  return [
    "You describe the DESIGN of a social media post image so an art director can make a new, different post in another brand's style. JSON only.",
    "Never copy, quote or transcribe any words, numbers, logos or brand names you see. Describe shapes, sizes, positions, colours in plain words.",
    "layout: the closest of cover (one big statement), quote (a quote or myth), number (a big number), list (several points), photo (a photo with words below), point (a carousel slide).",
    "hierarchy: one sentence on what is biggest and how the eye moves. mood: 3–6 words. photo_style: one sentence on the photo (or 'no photo'). scene: one sentence describing a similar background picture with no people's faces and no text, or '' if there's no photo. has_photo, big_number: true or false.",
  ].join("\n");
}

const unquoted = (v: unknown, n: number) =>
  str(v, n)
    .replace(/["“”'‘’][^"“”'‘’]{0,120}["“”'‘’]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function validateInspiration(raw: unknown): Inspiration | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const layout = (LAYOUTS as readonly string[]).includes(String(r.layout))
    ? (r.layout as Layout)
    : "cover";
  const out: Inspiration = {
    layout: layout === "point" ? "cover" : layout,
    hierarchy: unquoted(r.hierarchy, 200),
    mood: unquoted(r.mood, 60),
    photoStyle: unquoted(r.photo_style, 200),
    scene: unquoted(r.scene, 240),
    hasPhoto: r.has_photo === true,
    bigNumber: r.big_number === true,
  };
  return out.hierarchy || out.mood ? out : null;
}

/** The inspiration as a few lines for the design turn (~60 tokens). */
export function inspirationBrief(i: Inspiration): string {
  return [
    "Inspiration image (take the idea only; never copy its words, logos or brand; make it in this brand's colours, fonts and voice):",
    `closest template ${i.layout}; ${i.hierarchy}`,
    `mood: ${i.mood}; photo: ${i.photoStyle || "none"}${i.bigNumber ? "; a big number leads" : ""}`,
  ].join("\n");
}

/**
 * The inspiration steers the 4 options: its template first (when the words can fill it), and a picture
 * like its photo (a scene, else a brand photo) when it had one and Blip chose none.
 */
export function steerWords(w: Words, i: Inspiration, scenes: boolean): Words {
  const lead = i.layout === "number" && !w.number ? w.lead : i.layout;
  const photo: PhotoPick =
    w.photo !== "none" || !i.hasPhoto ? w.photo : scenes && i.scene ? "scene" : "brand";
  return { ...w, lead, photo };
}
