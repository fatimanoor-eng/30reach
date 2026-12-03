import { describe, expect, it, vi } from "vitest";
import type { BlipAnswer, BlipInsight, SourcePost } from "../../lib/ai/ai-api";
import { AiError, answerText } from "../../lib/ai/ai-api";
import {
  hesitationReply,
  howReply,
  matchHelpTalk,
  REVEAL_WPS,
  revealSegments,
  typingDelay,
  wordCount,
  BREATHER_CAP_S,
  breatherWait,
  isLightQuestion,
  withBreather,
  clientShort,
  firstNameOf,
  greeting,
  chipsFor,
  composerPlaceholder,
  historyFrom,
  type Message,
  matchSmallTalk,
  normaliseSmallTalk,
  SMALL_TALK_LINES,
  smallTalkEnergy,
  smallTalkReply,
  squashRepeats,
  sourceLabel,
  suggestions,
  topBrand,
  WHAT_CHANGED,
} from "./blip-rules";

const source = (o: Partial<SourcePost> = {}): SourcePost => ({
  id: "p1",
  brand: "Hims",
  platform: "tiktok",
  format: "video",
  postedAt: "2026-11-09T12:00:00Z",
  url: "https://example.com/p1",
  likes: 9800,
  views: 212000,
  ...o,
});
const answer = (lead: string): BlipInsight => ({
  type: "insight",
  lead,
  points: ["a", "b"],
  forClient: "For OBU: try it",
  idea: "Try it",
  inData: true,
  sources: [],
  pull: { id: "pull", startedAt: "2026-11-17T12:00:00Z" },
});

describe("Ask Blip rules", () => {
  it("shortens the client name like Figma ('OBU')", () => {
    expect(clientShort("OBU Health")).toBe("OBU");
  });
  it("keeps the rest of a multi-word name (not just the first word)", () => {
    expect(clientShort("All The Best Co")).toBe("All The Best");
    expect(clientShort("Demo Wellness Co.")).toBe("Demo Wellness");
    expect(clientShort("Hims & Hers")).toBe("Hims & Hers");
    expect(clientShort("Acme Health Inc")).toBe("Acme");
    expect(clientShort("Health")).toBe("Health");
    expect(clientShort("  Ro  ")).toBe("Ro");
  });

  it("chips: what changed first, the top brand, then post ideas", () => {
    expect(suggestions("OBU Health", "Hers")).toEqual([
      WHAT_CHANGED,
      "What’s working for Hers?",
      "Give me 3 post ideas for OBU",
    ]);
    expect(suggestions("OBU Health", null)).toHaveLength(2);
  });

  it("top brand = the All leaderboard's #1 (typical post vs its platform), ignoring hidden counts", () => {
    const brands = [
      { id: "a", name: "Hims" },
      { id: "b", name: "Hers" },
    ];
    const posts = [
      { competitor_id: "a", likes: 100, comments: 5, counts_hidden: false },
      { competitor_id: "b", likes: 90, comments: 10, counts_hidden: false },
      { competitor_id: "b", likes: 9999, comments: 0, counts_hidden: true },
      { competitor_id: "b", likes: 20, comments: null, counts_hidden: false },
    ];
    expect(topBrand(posts, brands)).toBe("Hims"); // 105 vs Hers' typical (100 + 20) / 2 = 60
    expect(topBrand([], brands)).toBeNull();
    // Big TikTok numbers don't win by themselves; a viral post doesn't either.
    const mixed = [
      ...[10_000, 10_000, 10_000].map((likes) => ({
        competitor_id: "a",
        platform: "tiktok",
        likes,
        comments: 0,
        counts_hidden: false,
      })),
      ...[20_000, 20_000, 20_000].map((likes) => ({
        competitor_id: "b",
        platform: "tiktok",
        likes,
        comments: 0,
        counts_hidden: false,
      })),
      ...[100, 120, 90_000].map((likes) => ({
        competitor_id: "a",
        platform: "instagram",
        likes,
        comments: 0,
        counts_hidden: false,
      })),
    ];
    expect(topBrand(mixed, brands)).toBe("Hers");
  });

  it("greets like the voice guide, by first name when known", () => {
    expect(
      greeting({
        firstName: "Fatima",
        pullStartedAt: "2026-11-17T12:00:00Z",
        posts: 169,
        brands: 6,
      }),
    ).toBe(
      "Hey Fatima! 👋 I’ve read the 17 Nov pull, 169 posts from 6 brands. What should we dig into?",
    );
    expect(
      greeting({ firstName: null, pullStartedAt: "2026-11-17T12:00:00Z", posts: 1, brands: 1 }),
    ).toMatch(/^Hey! 👋 .*1 post from 1 brand\./);
  });

  it("source line: views when there are any, else likes", () => {
    expect(sourceLabel(source())).toBe("Hims · TikTok · 9 Nov · 212K views");
    expect(sourceLabel(source({ platform: "instagram", views: null, likes: 3400 }))).toBe(
      "Hims · Instagram · 9 Nov · 3.4K likes",
    );
    expect(sourceLabel(source({ views: null, likes: null, postedAt: null }))).toBe("Hims · TikTok");
    // Slice 15c: LinkedIn likes are reactions.
    expect(sourceLabel(source({ platform: "linkedin", views: null, likes: 700 }))).toBe(
      "Hims · LinkedIn · 9 Nov · 700 reactions",
    );
    // Slice 16c: Facebook likes are reactions too; reels / videos show views.
    expect(sourceLabel(source({ platform: "facebook", views: null, likes: 59 }))).toBe(
      "Hims · Facebook · 9 Nov · 59 reactions",
    );
    expect(sourceLabel(source({ platform: "facebook", views: 2771, likes: 12 }))).toBe(
      "Hims · Facebook · 9 Nov · 2.8K views",
    );
  });

  it("history = the last 6 answered turns, as short text (Smart Blip round 1)", () => {
    const messages: Message[] = [
      ...[1, 3, 4, 5, 6, 7, 8].map((n): Message => ({
        id: n,
        question: `q${n}`,
        status: "done",
        answer: answer(`a${n}`),
      })),
      { id: 2, question: "q2", status: "error", kind: "failed" },
      { id: 9, question: "q9", status: "pending" },
    ];
    const h = historyFrom(messages);
    expect(h.map((t) => t.q)).toEqual(["q3", "q4", "q5", "q6", "q7", "q8"]);
    expect(h[0].a).toBe("a3\n1. a\n2. b\nFor OBU: try it");
  });

  it("chips: the latest answer's follow-ups, else the starters", () => {
    const starters = ["What changed?"];
    const withFollowUps: Message = {
      id: 1,
      question: "q",
      status: "done",
      answer: {
        ...answer("x"),
        followUps: ["Who grew fastest?", "What about TikTok?"],
      } as BlipAnswer,
    };
    expect(chipsFor([withFollowUps], starters)).toEqual([
      "Who grew fastest?",
      "What about TikTok?",
    ]);
    expect(chipsFor([], starters)).toEqual(starters);
    const chat: Message = {
      id: 2,
      question: "hi",
      status: "done",
      answer: { type: "chat", message: "hey" },
    };
    expect(chipsFor([withFollowUps, chat], starters)).toEqual(starters);
  });

  it("history leaves out small talk answered in code, keeps chat replies from Groq", () => {
    const chat: BlipAnswer = { type: "chat", message: "Let’s gooo! 🚀 Want the top post?" };
    const messages: Message[] = [
      { id: 1, question: "q1", status: "done", answer: answer("one") },
      { id: 2, question: "lets gooo", status: "done", answer: chat },
      { id: 3, question: "thanks!", status: "done", answer: chat, local: "thanks" },
    ];
    expect(historyFrom(messages)).toEqual([
      { q: "q1", a: "one\n1. a\n2. b\nFor OBU: try it" },
      { q: "lets gooo", a: "Let’s gooo! 🚀 Want the top post?" },
    ]);
  });

  it("copy text numbers the points; a chat reply copies as it is", () => {
    expect(answerText({ ...answer("L"), points: ["x"], forClient: "" })).toBe("L\n1. x");
    expect(answerText({ type: "chat", message: "Hey! 👋" })).toBe("Hey! 👋");
  });

  it("first name from the profile's full name", () => {
    expect(firstNameOf("Fatima Noor")).toBe("Fatima");
    expect(firstNameOf("  ")).toBeNull();
    expect(firstNameOf(null)).toBeNull();
  });
});

describe("Ask Blip small talk (answered in code, no Groq call)", () => {
  it("squashes repeated letters", () => {
    expect(squashRepeats("hiiiii")).toBe("hi");
    expect(squashRepeats("heyyyy")).toBe("hey");
    expect(squashRepeats("thanksss")).toBe("thanks");
    expect(squashRepeats("hello")).toBe("helo");
  });

  it.each([
    ["Hiiiii!!!", "hi"],
    ["HEYYYY 👋👋", "hey"],
    ["  hello.  ", "helo"],
    ["THANK   YOUUU 🙏🏽", "thank you"],
    ["thanks!! 👩‍💻", "thanks"],
    ["yo :)", "yo"],
    ["…ty…", "ty"],
    ["hi blip", "hi blip"],
  ])("normalises %j → %j", (text, out) => {
    expect(normaliseSmallTalk(text)).toBe(out);
  });

  it.each([
    ["hi", "greeting"],
    ["Hey!", "greeting"],
    ["HELLO", "greeting"],
    ["hellooooo", "greeting"],
    ["yo", "greeting"],
    ["yoooo!!", "greeting"],
    ["hiya", "greeting"],
    ["Hiyaaa 👋", "greeting"],
    ["👋 hi", "greeting"],
    ["hey?", "greeting"],
    ["thanks", "thanks"],
    ["thanksss!", "thanks"],
    ["Thank you", "thanks"],
    ["thank  youuu 🙏", "thanks"],
    ["ty", "thanks"],
    ["TYYY", "thanks"],
    ["thx", "thanks"],
    ["thx 🙌", "thanks"],
  ])("matches %j as %s", (text, kind) => {
    expect(matchSmallTalk(text)?.kind).toBe(kind);
  });

  it.each([
    "",
    "hi blip",
    "hey, what changed?",
    "hello there",
    "thanks, now give me 3 ideas",
    "thank you so much",
    "thankyou",
    "thnx",
    "hwy",
    "high",
    "this",
    "they",
    "hi 2",
    "lets gooo",
    "What’s working for Hims?",
    "hey thanks",
    "👋",
  ])("goes to Groq: %j", (text) => {
    expect(matchSmallTalk(text)).toBeNull();
  });

  it("counts stretch beyond the plain word (double letters in hello don't count)", () => {
    expect(matchSmallTalk("hiiii")?.stretch).toBe(3);
    expect(matchSmallTalk("hello")?.stretch).toBe(0);
    expect(matchSmallTalk("hellooo")?.stretch).toBe(2);
    expect(matchSmallTalk("thank youu")?.stretch).toBe(1);
  });

  it.each([
    ["hi", "calm"],
    ["hello", "calm"],
    ["thanks", "calm"],
    ["thank you.", "calm"],
    ["hi!", "warm"],
    ["hii", "warm"],
    ["hey 👋", "warm"],
    ["thanks! 🙏", "warm"],
    ["HI", "hype"],
    ["THANK YOU", "hype"],
    ["hiiii", "hype"],
    ["hey!!", "hype"],
    ["thanks 🙌🎉", "hype"],
    ["hii! 👋", "hype"],
  ])("energy of %j is %s", (text, energy) => {
    expect(matchSmallTalk(text)?.energy).toBe(energy);
  });

  it("energy ignores a single capital (Hi) and needs real letters for CAPS", () => {
    expect(smallTalkEnergy("Hi", 0)).toBe("calm");
    expect(smallTalkEnergy("Thanks", 0)).toBe("calm");
    expect(smallTalkEnergy("TY", 0)).toBe("hype");
  });

  it("rotates lines and wraps around", () => {
    const m = matchSmallTalk("hey!")!;
    const n = SMALL_TALK_LINES.greeting.warm.length;
    const first = smallTalkReply(m, "Fatima", 0);
    expect(first).toBe(
      "Hey Fatima! 👋 Ready when you are. Want to see what changed since the last pull?",
    );
    expect(smallTalkReply(m, "Fatima", 1)).not.toBe(first);
    expect(smallTalkReply(m, "Fatima", n)).toBe(first);
  });

  it("hype mirrors the stretch (2–5 extra letters)", () => {
    expect(smallTalkReply(matchSmallTalk("hiiii")!, "Fatima", 0)).toMatch(/^Hiiii Fatima! /);
    expect(smallTalkReply(matchSmallTalk("HI")!, "Fatima", 0)).toMatch(/^Hiii Fatima! /);
    expect(smallTalkReply(matchSmallTalk("hiiiiiiiiiiii")!, "Fatima", 0)).toMatch(
      /^Hiiiiii Fatima! /,
    );
    expect(smallTalkReply(matchSmallTalk("yoooo!!")!, "Fatima", 1)).toMatch(/^Yoooo Fatima! /);
    expect(smallTalkReply(matchSmallTalk("HELLO")!, "Fatima", 2)).toMatch(/^Hellooo Fatima! /);
    expect(smallTalkReply(matchSmallTalk("THANKS")!, "Fatima", 0)).toMatch(/^Yesss, Fatima! /);
  });

  it("every line: 3–4 per energy, first name, 1–2 emoji, fine without a name", () => {
    const emoji = /\p{Extended_Pictographic}/gu;
    for (const kind of ["greeting", "thanks"] as const) {
      for (const energy of ["calm", "warm", "hype"] as const) {
        const lines = SMALL_TALK_LINES[kind][energy];
        expect(lines.length).toBeGreaterThanOrEqual(3);
        expect(lines.length).toBeLessThanOrEqual(4);
        lines.forEach((_, i) => {
          const m = { kind, energy, stretch: 3, word: kind === "greeting" ? "hey" : "thanks" };
          const withName = smallTalkReply(m, "Fatima", i);
          expect(withName).toContain("Fatima");
          const count = withName.match(emoji)?.length ?? 0;
          expect(count).toBeGreaterThanOrEqual(1);
          expect(count).toBeLessThanOrEqual(2);
          expect(smallTalkReply(m, null, i)).not.toMatch(/null|undefined|\s[!.]|,\s*[!.]/);
        });
      }
    }
  });
});

describe("Ask Blip light mode (no data summary)", () => {
  const names = ["Hims", "WeightWatchers", "LifeMD", "Found", "Noom Med", "OBU Health", "OBU"];

  it.each([
    "hehehe",
    "huh?",
    "what?",
    "lol",
    "do you love me?",
    "I'm so tired today",
    "are you a robot?",
    "you're funny 😄",
    "what's the weather tomorrow?",
    "ok cool",
  ])("light: %j", (text) => {
    expect(isLightQuestion(text, names)).toBe(true);
  });

  it.each([
    ["names a brand", "how's Hims doing?"],
    ["brand in any case", "what about lifemd"],
    ["first word of a brand", "and noom?"],
    ["names the client", "is OBU behind?"],
    ["platform", "any good tiktoks?"],
    ["platform (15c)", "and linkedin?"],
    ["LinkedIn word (15c)", "most reposts?"],
    ["platform (16c)", "what about facebook"],
    ["platform short (16c)", "and fb?"],
    ["Facebook word (16c)", "do albums work?"],
    ["format", "reels or carousels?"],
    ["metric", "who gets more likes"],
    ["data word", "what's the best day?"],
    ["data word", "what's trending"],
    ["data word", "give me ideas"],
    ["data word", "compare them"],
    ["data word", "what changed?"],
    ["digits", "and 9am?"],
    ["too long (41+)", "can you tell me a little bit about yourself please"],
    ["empty", "   "],
  ])("full (%s): %j", (_why, text) => {
    expect(isLightQuestion(text, names)).toBe(false);
  });

  it("whole words only: 'like' stops it, 'likely' / 'topic' don't", () => {
    expect(isLightQuestion("I like you", names)).toBe(false);
    expect(isLightQuestion("likely story", names)).toBe(false); // "story" is a format word
    expect(isLightQuestion("off topic, sorry", names)).toBe(true);
  });
});

describe("Ask Blip breather (one automatic retry after a 429)", () => {
  it("waits Groq's Retry-After, 1–30 s, 30 when unknown", () => {
    expect(breatherWait(12)).toBe(12);
    expect(breatherWait(0)).toBe(1);
    expect(breatherWait(2.2)).toBe(3);
    expect(breatherWait(60)).toBe(BREATHER_CAP_S);
    expect(breatherWait(null)).toBe(30);
  });

  it("no wait when the first try works", async () => {
    const onWait = vi.fn();
    const sleep = vi.fn(async () => {});
    await expect(withBreather(async () => "ok", { onWait, sleep })).resolves.toBe("ok");
    expect(onWait).not.toHaveBeenCalled();
    expect(sleep).not.toHaveBeenCalled();
  });

  it("rate limited → shows the breather, waits, retries once and answers", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new AiError("rate_limited", 12))
      .mockResolvedValueOnce("answer");
    const onWait = vi.fn();
    const sleep = vi.fn(async () => {});
    await expect(withBreather(run, { onWait, sleep })).resolves.toBe("answer");
    expect(onWait).toHaveBeenCalledWith(12);
    expect(sleep).toHaveBeenCalledWith(12_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("rate limited twice → the second error is thrown (breather message), no third try", async () => {
    const run = vi.fn(async () => {
      throw new AiError("rate_limited", 90);
    });
    const sleep = vi.fn(async () => {});
    await expect(withBreather(run, { onWait: () => {}, sleep })).rejects.toMatchObject({
      kind: "rate_limited",
    });
    expect(sleep).toHaveBeenCalledWith(30_000); // capped
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("other errors are not retried", async () => {
    const run = vi.fn(async () => {
      throw new AiError("failed");
    });
    const onWait = vi.fn();
    await expect(withBreather(run, { onWait, sleep: async () => {} })).rejects.toMatchObject({
      kind: "failed",
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(onWait).not.toHaveBeenCalled();
  });
});

describe("Ask Blip typing and reveal", () => {
  it("reveals at 35–45 words per second", () => {
    expect(REVEAL_WPS).toBeGreaterThanOrEqual(35);
    expect(REVEAL_WPS).toBeLessThanOrEqual(45);
  });

  it("counts words, emoji included, ignoring extra spaces", () => {
    expect(wordCount("Hims is winning 🎯")).toBe(4);
    expect(wordCount("  two   words ")).toBe(2);
    expect(wordCount("")).toBe(0);
  });

  it("reveals across segments in order: lead, points, For {client}", () => {
    const segs = ["Hims wins big", "Q&A videos", "For OBU: try it"];
    expect(revealSegments(segs, 0)).toEqual(["", "", ""]);
    expect(revealSegments(segs, 2)).toEqual(["Hims wins", "", ""]);
    expect(revealSegments(segs, 3)).toEqual(["Hims wins big", "", ""]);
    expect(revealSegments(segs, 4)).toEqual(["Hims wins big", "Q&A", ""]);
    expect(revealSegments(segs, 6)).toEqual(["Hims wins big", "Q&A videos", "For"]);
    expect(revealSegments(segs, 99)).toEqual(segs);
  });

  it("keeps the text exactly as written once complete (spacing, emoji, punctuation)", () => {
    const text = "LETS GOOO 🚀 Hims just had a big week, want the top post?";
    expect(revealSegments([text], wordCount(text))).toEqual([text]);
    expect(revealSegments(["", "a b"], 1)).toEqual(["", "a"]);
  });

  it("code replies type for 400–700 ms", () => {
    expect(typingDelay(() => 0)).toBe(400);
    expect(typingDelay(() => 0.5)).toBe(550);
    expect(typingDelay(() => 0.9999)).toBe(700);
    for (let i = 0; i < 50; i++) {
      const d = typingDelay();
      expect(d).toBeGreaterThanOrEqual(400);
      expect(d).toBeLessThanOrEqual(700);
    }
  });
});

describe("Ask Blip: hesitation and “how do you work?” (code, no Groq)", () => {
  it.each([
    "ummm",
    "Hmm…",
    "idk",
    "IDK!!",
    "I don't know",
    "not sure",
    "no idea 🤷",
    "dunno",
    "uhh",
  ])("hesitation: %j", (t) => expect(matchHelpTalk(t)).toBe("hesitation"));
  it.each([
    "how do you work?",
    "How does this work",
    "what can you do?",
    "Where does your data come from?",
    "can you browse the web?",
    "how does 30reach work?",
  ])("how: %j", (t) => expect(matchHelpTalk(t)).toBe("how"));
  it.each([
    "hmm, what changed?",
    "how do you work out engagement?",
    "what's working for Hims?",
    "huh?",
    "hi",
  ])("not these: %j", (t) => expect(matchHelpTalk(t)).toBeNull());

  it("hesitation: a short line (1 emoji max) and two starting points, rotating", () => {
    const chips = [
      "What changed since the last pull?",
      "What’s working for Hims?",
      "Give me 3 post ideas for OBU",
    ];
    const a = hesitationReply(chips, 0);
    expect(a.suggestions).toEqual(chips.slice(0, 2));
    expect(hesitationReply(chips, 1).message).not.toBe(a.message);
    for (let i = 0; i < 3; i++)
      expect(
        hesitationReply(chips, i).message.match(/\p{Extended_Pictographic}/gu)?.length ?? 0,
      ).toBeLessThanOrEqual(1);
  });

  it("how: one line about the saved pull, no live internet", () => {
    expect(howReply({ date: "16 Nov", posts: 169, brands: 6 })).toBe(
      "I read the saved pull from 16 Nov: 169 posts from 6 brands. No live internet, so press Refresh on the Overview for newer posts.",
    );
    expect(howReply(null)).toMatch(/there isn’t one yet\. Press Refresh/);
    // Polish #23: still loading isn't "no pull"; no competitors → add them first.
    expect(howReply("loading")).not.toMatch(/there isn’t one/);
    expect(howReply({ date: "16 Nov", posts: null, brands: null })).toBe(
      "I read the saved pull from 16 Nov. No live internet, so press Refresh on the Overview for newer posts.",
    );
    expect(howReply(null, { noCompetitors: true })).toMatch(/Add competitors on Competitors first/);
  });
});

describe("composer placeholder (27 Nov)", () => {
  it("names the client when the short name fits on one line", () => {
    expect(composerPlaceholder("OBU")).toBe("Ask Blip about OBU…");
    expect(composerPlaceholder("Faculty of Computing & Information Technology")).toBe("Ask Blip…");
    expect(composerPlaceholder("")).toBe("Ask Blip…");
  });
});

describe("self-audit starter (2 Dec)", () => {
  it("asks how we're doing vs the top brand once the client's own accounts are pulled", () => {
    expect(suggestions("OBU Health", "Hims", true, true)).toContain("How are we doing vs Hims?");
    expect(suggestions("OBU Health", "Hims", true)).toContain("What’s working for Hims?");
  });
});
