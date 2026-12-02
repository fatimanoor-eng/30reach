import { describe, expect, it } from "vitest";
import {
  canMakeScene,
  chatTitle,
  inspirationBrief,
  inspirationSystem,
  validateInspiration,
  postFacts,
  resolvePhotos,
  scenePrompt,
  scenesLeft,
  turnSystem,
  turnUser,
  utcDayStart,
  validateTurn,
} from "./design-chat-logic.ts";

const PHOTOS = { attached: false, brand: true };
const slide = (o: Record<string, unknown> = {}) => ({
  layout: "cover",
  headline: "40% off every plan",
  small: "This week",
  number: "",
  items: [],
  fact: "",
  big: false,
  photo: "none",
  ...o,
});

describe("Design with Blip: scenes allowance", () => {
  it("counts scenes left from today's units (10,000 free, ~173 each)", () => {
    expect(scenesLeft(0)).toBe(57);
    expect(scenesLeft(173 * 12)).toBe(45);
    expect(scenesLeft(20_000)).toBe(0);
    expect(canMakeScene(173 * 55)).toBe(true); // 2 left
    expect(canMakeScene(173 * 56)).toBe(false); // 1 left: off until midnight UTC
  });

  it("the day starts at 00:00 UTC", () => {
    expect(utcDayStart(new Date("2026-12-02T23:30:00-05:00"))).toBe("2026-12-03T00:00:00.000Z");
  });

  it("scene prompts never ask for words in the picture", () => {
    const p = scenePrompt('a soft kitchen with the words "40% off" written on a sign', {
      recipe: "Natural-light lifestyle photos.",
      palette: ["#F4F1EA", "#9DB0A0"],
    });
    expect(p).not.toContain("40% off");
    expect(p).toMatch(/^a soft kitchen/);
    expect(p).toContain("No text, no letters, no words");
    expect(p).toContain("#F4F1EA");
  });
});

describe("Design with Blip: checking Groq's turn", () => {
  it("an edit without an open post becomes options; an edit returns one post", () => {
    const raw = {
      reply: "Warmer now.",
      chips: [],
      mode: "edit",
      posts: [
        { style: "light", bg: "", slides: [slide()] },
        { style: "dark", bg: "", slides: [slide()] },
      ],
      scene: "",
    };
    expect(validateTurn(raw, { hasOpen: false, photos: PHOTOS, scenes: true })!.mode).toBe(
      "options",
    );
    const t = validateTurn(raw, { hasOpen: true, photos: PHOTOS, scenes: true })!;
    expect(t.mode).toBe("edit");
    expect(t.posts).toHaveLength(1);
  });

  it("a scene only when a slide uses it, and never when scenes are off", () => {
    const raw = (photo: string) => ({
      reply: "A warm kitchen behind it.",
      chips: [],
      mode: "options",
      words: WORDS({ lead: "photo", photo }),
      posts: [],
      scene: "a sunlit kitchen counter",
    });
    expect(
      validateTurn(raw("scene"), { hasOpen: false, photos: PHOTOS, scenes: true })!.scene,
    ).toBe("a sunlit kitchen counter");
    expect(
      validateTurn(raw("brand"), { hasOpen: false, photos: PHOTOS, scenes: true })!.scene,
    ).toBeNull();
    const off = validateTurn(raw("scene"), { hasOpen: false, photos: PHOTOS, scenes: false })!;
    expect(off.scene).toBeNull();
    expect(off.posts[0].slides[0]).toMatchObject({ layout: "photo", photo: "brand" });
  });

  it("answers without a post; nonsense is refused (asked again)", () => {
    expect(
      validateTurn(
        { reply: "Scenes reset at midnight UTC.", chips: [], mode: "answer", posts: [], scene: "" },
        { hasOpen: true, photos: PHOTOS, scenes: true },
      ),
    ).toMatchObject({ mode: "answer", posts: [] });
    expect(
      validateTurn(
        { mode: "options", posts: [] },
        { hasOpen: false, photos: PHOTOS, scenes: true },
      ),
    ).toBeNull();
    expect(validateTurn(null, { hasOpen: false, photos: PHOTOS, scenes: true })).toBeNull();
  });
});

const WORDS = (o: Record<string, unknown> = {}) => ({
  lead: "number",
  headlines: ["Off every plan this week", "Black Friday at OBU", "Your plan, for less"],
  small: "Black Friday",
  label: "",
  number: "40%",
  items: ["Every plan", "This week only"],
  fact: "",
  slides: [],
  photo: "none",
  bg: "",
  ...o,
});
const turn = (words: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  validateTurn(
    {
      reply: "Four directions.",
      chips: ["Use this one"],
      mode: "options",
      words,
      posts: [],
      scene: "",
      ...extra,
    },
    {
      hasOpen: false,
      photos: PHOTOS,
      scenes: true,
      palette: [
        { role: "bg", hex: "#F4F1EA" },
        { role: "text", hex: "#0B0B0C" },
        { role: "primary", hex: "#9DB0A0" },
      ],
    },
  )!;

describe("Design with Blip: 4 options from Blip's words", () => {
  it("Blip's pick first, then other templates the words fill, never twice; styles in turn", () => {
    const t = turn(WORDS());
    expect(t.posts).toHaveLength(4);
    expect(t.posts.map((p) => p.slides[0].layout)).toEqual(["number", "list", "photo", "cover"]);
    expect(t.posts.map((p) => p.style)).toEqual(["dark", "light", "brand", "light"]);
    expect(t.posts[0].slides[0]).toMatchObject({
      number: "40%",
      headline: "Off every plan this week",
    });
    expect(t.posts[1].slides[0].items).toEqual(["Every plan", "This week only"]);
    expect(t.posts[2].slides[0].photo).toBe("brand");
  });

  it("myth vs fact: the quote template with the fact, first", () => {
    const t = turn(
      WORDS({
        lead: "quote",
        label: "Myth",
        headlines: ["GLP-1 is a shortcut"],
        fact: "It works with a plan.",
        number: "",
        items: [],
      }),
    );
    expect(t.posts[0].slides[0]).toMatchObject({
      layout: "quote",
      small: "Myth",
      fact: "It works with a plan.",
    });
    expect(new Set(t.posts.map((p) => `${p.slides[0].layout}:${p.style}`)).size).toBe(4);
  });

  it("an asked-for colour on Blip's pick only; a brand colour becomes its style", () => {
    expect(turn(WORDS({ bg: "#800080" })).posts.map((p) => p.bg)).toEqual([
      "#800080",
      null,
      null,
      null,
    ]);
    expect(turn(WORDS({ bg: "#9DB0A0" })).posts[0]).toMatchObject({ style: "brand", bg: null });
  });

  it("live test: at least 2 of the 4 options show a picture when there is one", () => {
    const t = turn(WORDS({ lead: "cover", number: "", items: [] }));
    expect(t.posts.filter((p) => p.slides[0].photo !== "none").length).toBeGreaterThanOrEqual(2);
    // Blip's own pick stays as it chose (flat colour here)
    expect(t.posts[0].slides[0].photo).toBe("none");
    // no pictures anywhere: nothing to add
    const none = validateTurn(
      {
        reply: "Four.",
        chips: [],
        mode: "options",
        words: WORDS({ lead: "cover" }),
        posts: [],
        scene: "",
      },
      { hasOpen: false, photos: { attached: false, brand: false }, scenes: false },
    )!;
    expect(none.posts.every((p) => p.slides[0].photo === "none")).toBe(true);
  });

  it("carousel lines become point slides on every option", () => {
    const t = turn(WORDS({ slides: ["It’s a medical treatment.", "You still build habits."] }));
    expect(t.posts.every((p) => p.slides.length === 3 && p.slides[2].layout === "point")).toBe(
      true,
    );
  });

  it("a model that sent posts instead of words still gives 4 options", () => {
    const t = turn(
      {},
      { posts: [{ style: "dark", bg: "", slides: [slide({ layout: "number", number: "40%" })] }] },
    );
    expect(t.posts).toHaveLength(4);
    expect(t.posts[0].slides[0]).toMatchObject({ layout: "number", number: "40%" });
  });
});

describe("Design with Blip: photos → files", () => {
  const A = { bucket: "brand-assets", path: "c/a.jpg" };
  const B1 = { bucket: "brand-assets", path: "c/b1.jpg" };
  const B2 = { bucket: "brand-assets", path: "c/b2.jpg" };
  const S = { bucket: "brand-assets", path: "c/scene.jpg" };
  const draft = (photo: string, layout = "photo") => ({
    style: "light" as const,
    bg: null,
    slides: [{ ...slide({ layout, photo }) }] as never,
  });

  it("scene, attached, brand (in turn) and keep", () => {
    expect(
      resolvePhotos(draft("scene"), { attached: null, brand: [B1], scene: S }).slides[0].photo,
    ).toEqual(S);
    expect(
      resolvePhotos(draft("attached"), { attached: A, brand: [B1], scene: null }).slides[0].photo,
    ).toEqual(A);
    expect(
      resolvePhotos(draft("brand"), { attached: null, brand: [B1, B2], scene: null }, 1).slides[0]
        .photo,
    ).toEqual(B2);
    expect(
      resolvePhotos(draft("keep", "cover"), { attached: null, brand: [], scene: null, keep: [A] })
        .slides[0].photo,
    ).toEqual(A);
  });

  it("a scene that didn't come out falls back; a photo layout with nothing becomes the statement", () => {
    expect(
      resolvePhotos(draft("scene"), { attached: null, brand: [B1], scene: null }).slides[0].photo,
    ).toEqual(B1);
    expect(
      resolvePhotos(draft("scene"), { attached: null, brand: [], scene: null }).slides[0],
    ).toMatchObject({
      layout: "cover",
      photo: null,
    });
  });
});

describe("Design with Blip: the brief stays small (~1K tokens a turn)", () => {
  it("system + user prompt under ~4,000 characters for a carousel", () => {
    const open = postFacts({
      size: "4:5",
      style: "dark",
      bg: null,
      slides: [
        {
          layout: "cover",
          headline: "Myth vs fact: GLP-1 is a shortcut",
          small: "Swipe",
          photo: false,
        },
        ...[
          "It’s a medical treatment.",
          "You still build habits.",
          "A clinician guides you.",
          "Ask us anything.",
        ].map((h) => ({ layout: "point" as const, headline: h, photo: false })),
      ],
    });
    const system = turnSystem({
      client: "OBU Health",
      rules: "Never promise weight loss.",
      scenes: true,
    });
    const user = turnUser({
      message: "bigger headline and a purple background",
      brief: "Design DNA:\n" + "x".repeat(900),
      open,
      history: [
        { role: "user", body: "Black Friday post, big 40% off" },
        { role: "blip", body: "Here are 4 directions; I'd go with the first." },
      ],
      attached: false,
      brandPhotos: 5,
      size: "4:5",
      platform: "instagram",
    });
    expect(open).toContain('2. point · headline "It’s a medical treatment."');
    expect(system.length + user.length).toBeLessThan(4600);
  });

  it("chat titles are short", () => {
    expect(chatTitle("Black Friday post, big 40% off")).toBe("Black Friday post, big 40% off");
    expect(chatTitle("A".repeat(10) + " " + "word ".repeat(30)).length).toBeLessThanOrEqual(58);
  });
});

describe("Design with Blip: inspiration images (live test)", () => {
  const raw = {
    layout: "photo",
    hierarchy: 'A big headline "SHOP NOW AT ACME" over a photo, small logo top left.',
    mood: "warm, airy, editorial",
    photo_style: "Soft daylight lifestyle photo of a kitchen.",
    scene: "A sunlit kitchen counter with fresh greens, no people.",
    has_photo: true,
    big_number: false,
  };

  it("keeps the design, drops any quoted words", () => {
    const i = validateInspiration(raw)!;
    expect(i.layout).toBe("photo");
    expect(i.hierarchy).not.toContain("ACME");
    expect(i.hierarchy).toMatch(/A big headline over a photo/);
    expect(inspirationBrief(i)).toContain("never copy its words, logos or brand");
    expect(validateInspiration({ layout: "cover" })).toBeNull();
  });

  it("steers the options: its template first, a scene like its photo", () => {
    const t = validateTurn(
      {
        reply: "Here it is in OBU's colours.",
        chips: [],
        mode: "options",
        words: WORDS({ lead: "cover", number: "", items: [] }),
        posts: [],
        scene: "",
      },
      { hasOpen: false, photos: PHOTOS, scenes: true, inspiration: validateInspiration(raw) },
    )!;
    expect(t.posts[0].slides[0]).toMatchObject({ layout: "photo", photo: "scene" });
    expect(t.scene).toBe("A sunlit kitchen counter with fresh greens, no people.");
    // scenes off: a brand photo instead, no scene
    const off = validateTurn(
      {
        reply: "Here.",
        chips: [],
        mode: "options",
        words: WORDS({ lead: "cover" }),
        posts: [],
        scene: "",
      },
      { hasOpen: false, photos: PHOTOS, scenes: false, inspiration: validateInspiration(raw) },
    )!;
    expect(off.scene).toBeNull();
    expect(off.posts[0].slides[0]).toMatchObject({ layout: "photo", photo: "brand" });
  });

  it("the vision prompt never asks for the image's words", () => {
    expect(inspirationSystem()).toMatch(/Never copy, quote or transcribe/);
  });
});
