import { describe, expect, it } from "vitest";
import {
  CAROUSEL_OPTIONS,
  DEFAULT_CTA,
  type Draft,
  openDraft,
  slideRef,
  TURN_SCHEMA,
  turnSystem,
  validateTurn,
  wantsCarousel,
  wantsOneMore,
} from "./design-chat-logic.ts";

const noPhotos = { attached: false, brand: false };

/** What the model sent in the live test: the tips as items, no slide lines. */
const listAnswer = {
  reply: "Here are some directions.",
  chips: ["Use this one", "Warmer"],
  mode: "options",
  words: {
    lead: "list",
    headlines: ["3 tips for learning Spanish", "Learn Spanish, one habit at a time"],
    small: "",
    label: "",
    number: "",
    items: ["Listen every day", "Speak from day one", "Learn words in phrases"],
    fact: "",
    slides: [],
    cta: "",
    photo: "none",
    bg: "",
  },
  posts: [],
  scene: "",
};

describe("carousel requests (live test, 3 Dec)", () => {
  it("is decided in code from the words", () => {
    expect(wantsCarousel("A carousel with 3 tips for learning Spanish")).toBe(true);
    expect(wantsCarousel("3 tips for learning Spanish")).toBe(true);
    expect(wantsCarousel("tips for learning Spanish")).toBe(true);
    expect(wantsCarousel("five easy steps to start running")).toBe(true);
    expect(wantsCarousel("Something people can swipe through")).toBe(true);
    expect(wantsCarousel("Black Friday post, big 40% off")).toBe(false);
    expect(wantsCarousel("A single post with my 3 tips")).toBe(false);
    expect(wantsCarousel("Holiday post", "carousel")).toBe(true);
    expect(wantsOneMore("Another option")).toBe(true);
    expect(wantsOneMore("Warmer")).toBe(false);
  });

  it("makes 2 real carousels: cover, one slide per point, an end slide", () => {
    const turn = validateTurn(listAnswer, {
      hasOpen: false,
      photos: noPhotos,
      scenes: false,
      carousel: true,
    })!;
    expect(turn.posts).toHaveLength(CAROUSEL_OPTIONS);
    for (const p of turn.posts) {
      expect(p.slides.map((s) => s.layout)).toEqual(["cover", "point", "point", "point", "cover"]);
      expect(p.slides.slice(1, 4).map((s) => s.headline)).toEqual(listAnswer.words.items);
      expect(p.slides[0].small).toBe("Swipe");
      expect(p.slides[4].headline).toBe(DEFAULT_CTA);
    }
    // Different headlines and styles.
    expect(turn.posts[0].slides[0].headline).not.toBe(turn.posts[1].slides[0].headline);
    expect(turn.posts[0].style).not.toBe(turn.posts[1].style);
    expect(turn.chips[0]).toBe("Another option");
  });

  it("uses Blip's slide lines and end line when it sends them; 'another option' makes one", () => {
    const answer = {
      ...listAnswer,
      words: {
        ...listAnswer.words,
        slides: ["One", "Two", "Three", "Four"],
        cta: "Follow for more",
      },
    };
    const turn = validateTurn(answer, {
      hasOpen: false,
      photos: noPhotos,
      scenes: false,
      carousel: true,
      one: true,
    })!;
    expect(turn.posts).toHaveLength(1);
    expect(turn.posts[0].slides).toHaveLength(6);
    expect(turn.posts[0].slides.at(-1)?.headline).toBe("Follow for more");
  });

  it("without 2 points it's the usual 4 single options; single posts stay at 4", () => {
    const thin = { ...listAnswer, words: { ...listAnswer.words, items: ["Only one"] } };
    expect(
      validateTurn(thin, { hasOpen: false, photos: noPhotos, scenes: false, carousel: true })!
        .posts,
    ).toHaveLength(4);
    expect(
      validateTurn(listAnswer, { hasOpen: false, photos: noPhotos, scenes: false })!.posts,
    ).toHaveLength(4);
  });

  it("asks the model for one point per slide and an end line", () => {
    expect(turnSystem({ client: "OBU", rules: "", scenes: false, carousel: true })).toMatch(
      /CAROUSEL: slides = one point per slide/,
    );
    expect(turnSystem({ client: "OBU", rules: "", scenes: false })).not.toMatch(/CAROUSEL/);
    expect(TURN_SCHEMA.schema.properties.words.required).toContain("cta");
  });
});

describe("edits name a slide: only that slide changes", () => {
  it("finds the slide", () => {
    expect(slideRef("make slide 2 shorter", 5)).toBe(1);
    expect(slideRef("the third slide is too long", 5)).toBe(2);
    expect(slideRef("change the last slide", 5)).toBe(4);
    expect(slideRef("a warmer cover", 5)).toBe(0);
    expect(slideRef("slide 9", 5)).toBeNull();
    expect(slideRef("make it warmer", 5)).toBeNull();
  });

  it("keeps every other slide as it was, whatever the model sent", () => {
    const open = openDraft({
      style: "dark",
      bg: null,
      slides: [
        { layout: "cover", headline: "3 tips", small: "Swipe", photo: { bucket: "b", path: "p" } },
        { layout: "point", headline: "Listen every day, even for ten minutes on the bus" },
        { layout: "point", headline: "Speak from day one" },
        { layout: "cover", headline: "Save this" },
      ],
    })!;
    expect(open.slides[0].photo).toBe("keep");
    const sent = (headlines: string[]) => ({
      reply: "Shorter now.",
      chips: [],
      mode: "edit",
      words: { ...listAnswer.words, lead: "", headlines: [] },
      posts: [
        {
          style: "light",
          bg: "",
          slides: headlines.map((h, i) => ({
            layout: i === 0 || i === headlines.length - 1 ? "cover" : "point",
            headline: h,
            small: "",
            number: "",
            items: [],
            fact: "",
            big: false,
            photo: "none",
          })),
        },
      ],
      scene: "",
    });
    const check = (raw: unknown) => {
      const turn = validateTurn(raw, {
        hasOpen: true,
        photos: noPhotos,
        scenes: false,
        open,
        target: 1,
      })!;
      const post: Draft = turn.posts[0];
      expect(post.style).toBe("dark");
      expect(post.slides.map((s) => s.headline)).toEqual([
        "3 tips",
        "Listen every day",
        "Speak from day one",
        "Save this",
      ]);
      expect(post.slides[0].photo).toBe("keep");
      expect(post.slides[1].layout).toBe("point");
    };
    // The whole post back, with other slides changed too: only slide 2 is taken.
    check(sent(["NEW COVER", "Listen every day", "Changed too", "Changed end"]));
    // Just the one slide back.
    check(sent(["Listen every day"]));
  });
});
