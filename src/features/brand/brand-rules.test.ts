import { describe, expect, it } from "vitest";
import {
  type Brand,
  cleanPalette,
  cleanPillars,
  cleanVoice,
  contrastLevel,
  contrastNote,
  contrastRatio,
  fontPair,
  isSetUp,
  lookProblem,
  normalizeHex,
  parseWords,
  pillarId,
  pillarsSummary,
  readableOn,
  applyLabel,
  defaultPhotos,
  readsInstagram,
  askToConfirm,
  type BrandEvent,
  changeTitle,
  changesWaiting,
  historyLine,
  listWords,
  type PendingChange,
  rescanStepsLeft,
  rescanStopped,
  unchangedRows,
  notFreeFont,
  openProblems,
  partsToConfirm,
  problemsHeadline,
  samplePosts,
  scanChecklist,
  scanCostLabel,
  scanFoundLine,
  scanSourcesLine,
  scanStepsLeft,
  studioReady,
  voiceSummary,
} from "./brand-rules";
import { FONT_LIBRARY, fontLabel, fontStack, googleFontsHref, safeFamily } from "./fonts";
import { lookFontsLabel, STARTER_LOOKS } from "./starter-looks";

const brand = (o: Partial<Brand> = {}): Brand => ({
  client_id: "c1",
  status: "to_check",
  source: "starter",
  starter_look: "warm",
  palette: [],
  fonts: {},
  voice: {},
  pillars: [],
  confirmed: {},
  updated_at: "2026-12-01T10:00:00Z",
  ...o,
});

describe("colours", () => {
  it("normalises hex codes", () => {
    expect(normalizeHex("#f2684f")).toBe("#F2684F");
    expect(normalizeHex("abc")).toBe("#AABBCC");
    expect(normalizeHex(" #9db0a0 ")).toBe("#9DB0A0");
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex(null)).toBeNull();
  });

  it("measures WCAG contrast", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    // 18c: ink on cream reads well; coral on cream is large-text only.
    expect(contrastLevel(contrastRatio("#0B0B0C", "#F4F1EA"))).toBe("aa");
    expect(contrastLevel(contrastRatio("#F2684F", "#F4F1EA"))).toBe("low");
    expect(contrastLevel(4.5)).toBe("aa");
    expect(contrastLevel(3)).toBe("large");
    expect(contrastLevel(2.99)).toBe("low");
    expect(contrastNote("#0B0B0C", "#F4F1EA").text).toBe("AA on background ✓");
  });

  it("picks ink or white for labels on a colour", () => {
    expect(readableOn("#0B0B0C")).toBe("#FFFFFF");
    expect(readableOn("#F4F1EA")).toBe("#0B0B0C");
    expect(readableOn("#9DB0A0")).toBe("#0B0B0C");
  });

  it("keeps palette rows in role order, drops empty or bad ones", () => {
    expect(
      cleanPalette([
        { role: "accent", hex: "f2684f" },
        { role: "bg", hex: "#F4F1EA" },
        { role: "primary", hex: "" },
        { role: "text", hex: "#0b0b0c" },
        { role: "extra", hex: "nope" },
      ]),
    ).toEqual([
      { role: "text", hex: "#0B0B0C" },
      { role: "bg", hex: "#F4F1EA" },
      { role: "accent", hex: "#F2684F" },
    ]);
  });

  it("needs text, background and both fonts before a look saves", () => {
    const fonts = {
      heading: { family: "Fraunces", weight: 500 },
      body: { family: "Inter", weight: 400 },
    };
    expect(lookProblem([{ role: "bg", hex: "#FFFFFF" }], fonts)).toMatch(/text colour/);
    expect(lookProblem([{ role: "text", hex: "#000000" }], fonts)).toMatch(/background/);
    const ok = [
      { role: "text" as const, hex: "#000000" },
      { role: "bg" as const, hex: "#FFFFFF" },
    ];
    expect(lookProblem(ok, { heading: fonts.heading })).toMatch(/font/);
    expect(lookProblem(ok, fonts)).toBeNull();
  });
});

describe("voice and pillars", () => {
  it("splits word lists on commas, semicolons and lines, without repeats", () => {
    expect(parseWords("plan, clinician;real\nsupport, Plan ,,")).toEqual([
      "plan",
      "clinician",
      "real",
      "support",
    ]);
    expect(parseWords("a,b,c", 2)).toEqual(["a", "b"]);
    expect(parseWords("x".repeat(50))[0]).toHaveLength(40);
  });

  it("cleans a voice; a description is required; quotes come off the sample", () => {
    expect(cleanVoice({ description: " ", traits: "", use: "", avoid: "", sample: "" })).toEqual({
      problem: expect.stringMatching(/Describe/),
    });
    const r = cleanVoice({
      description: " Warm and straight-talking. ",
      traits: "Warm, Straight-talking, Medically careful, a, b, c",
      use: "plan, clinician",
      avoid: "miracle",
      sample: "“You need a plan.”",
    });
    expect(r).toEqual({
      voice: {
        description: "Warm and straight-talking.",
        traits: ["Warm", "Straight-talking", "Medically careful", "a", "b"],
        use: ["plan", "clinician"],
        avoid: ["miracle"],
        sample: "You need a plan.",
      },
    });
  });

  it("makes stable, unique pillar ids", () => {
    expect(pillarId("Myth-busting", [])).toBe("myth-busting");
    expect(pillarId("Real stories!", [])).toBe("real-stories");
    expect(pillarId("Myth busting", ["myth-busting"])).toBe("myth-busting-2");
    expect(pillarId("???", [])).toBe("pillar");
    const rows = cleanPillars([
      { id: "myth-busting", name: "Myth-busting", description: "Clearing up myths" },
      { name: " ", description: "dropped" },
      { id: "myth-busting", name: "Myth busting again", description: "" },
      ...Array.from({ length: 8 }, (_, i) => ({ name: `P${i}`, description: "" })),
    ]);
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.id).slice(0, 2)).toEqual(["myth-busting", "myth-busting-again"]);
  });

  it("summarises for the phone rows", () => {
    expect(voiceSummary({ traits: ["Warm", "Straight-talking", "Medically careful"] })).toBe(
      "Warm, straight-talking, medically careful",
    );
    expect(voiceSummary({})).toBe("Not written yet");
    expect(pillarsSummary([])).toBe("None yet");
    expect(
      pillarsSummary(
        ["Myth-busting", "Real stories", "How it works", "Everyday tips"].map((name, i) => ({
          id: String(i),
          name,
          description: "",
        })),
      ),
    ).toBe("4 pillars · Myth-busting, Real stories…");
  });
});

describe("states", () => {
  it("is set up once started; Studio needs Look and Voice confirmed", () => {
    expect(isSetUp(null)).toBe(false);
    expect(isSetUp(brand({ status: "none" }))).toBe(false);
    expect(isSetUp(brand())).toBe(true);
    const at = { by: "u1", at: "2026-12-01T10:00:00Z" };
    expect(studioReady(brand({ confirmed: { look: at } }))).toBe(false);
    expect(studioReady(brand({ confirmed: { look: at, voice: at } }))).toBe(true);
    expect(studioReady(brand({ confirmed: { voice: at, pillars: at, rules: at } }))).toBe(false);
  });
});

describe("starter looks (18f)", () => {
  it("has the six looks from Figma, each readable and with library fonts", () => {
    expect(STARTER_LOOKS.map((l) => l.name)).toEqual([
      "Clean",
      "Bold",
      "Warm",
      "Playful",
      "Editorial",
      "Minimal",
    ]);
    for (const look of STARTER_LOOKS) {
      expect(lookProblem(look.palette, look.fonts)).toBeNull();
      const text = look.palette.find((s) => s.role === "text")!.hex;
      const bg = look.palette.find((s) => s.role === "bg")!.hex;
      expect(contrastLevel(contrastRatio(text, bg))).toBe("aa");
      for (const f of [look.fonts.heading, look.fonts.body]) {
        const lib = FONT_LIBRARY.find((x) => x.family === f.family);
        expect(lib, f.family).toBeDefined();
        expect(lib!.weights).toContain(f.weight);
      }
    }
    expect(lookFontsLabel(STARTER_LOOKS[3])).toBe("Bricolage · DM Sans");
    expect(lookFontsLabel(STARTER_LOOKS[4])).toBe("Playfair · Source Sans");
  });
});

describe("fonts", () => {
  it("builds one Google Fonts URL with merged weights, sorted", () => {
    expect(
      googleFontsHref([
        { family: "Inter Tight", weight: 400 },
        { family: "Fraunces", weight: 500 },
        { family: "Inter Tight", weight: 600 },
        { family: "Inter Tight", weight: 400 },
        undefined,
      ]),
    ).toBe(
      "https://fonts.googleapis.com/css2?family=Fraunces:wght@500&family=Inter+Tight:wght@400;600&display=swap",
    );
    expect(googleFontsHref([])).toBeNull();
  });

  it("never puts an odd name into a URL or CSS", () => {
    expect(safeFamily("Source Sans 3")).toBe(true);
    expect(safeFamily('Inter"); x')).toBe(false);
    expect(googleFontsHref([{ family: "a&b=c", weight: 400 }])).toBeNull();
  });

  it("labels and stacks", () => {
    expect(fontLabel({ family: "Fraunces", weight: 500 })).toBe("Fraunces · Medium");
    expect(fontStack("Fraunces")).toBe('"Fraunces", serif');
    expect(fontStack("Inter")).toBe('"Inter", sans-serif');
    expect(
      fontPair({
        heading: { family: "Fraunces", weight: 500 },
        body: { family: "Inter Tight", weight: 400 },
      }),
    ).toBe("Fraunces · Inter Tight");
  });
});

describe("brand in action (18c samples)", () => {
  const look = [
    { role: "text" as const, hex: "#0B0B0C" },
    { role: "bg" as const, hex: "#F4F1EA" },
    { role: "primary" as const, hex: "#9DB0A0" },
    { role: "accent" as const, hex: "#F2684F" },
  ];
  it("uses the brand's own words, with placeholders while they're empty", () => {
    const empty = samplePosts(brand({ palette: look }), 0);
    expect(empty.map((s) => s.headline)).toEqual([
      "Your headline goes right here",
      "Your headline goes right here",
      "Three things to know",
    ]);
    const full = samplePosts(
      brand({
        palette: look,
        voice: { sample: "You need a plan that works with your body." },
        pillars: [
          { id: "a", name: "Myth-busting", description: "Clearing up myths" },
          { id: "b", name: "Real stories", description: "" },
        ],
      }),
      0,
    );
    expect(full[0].headline).toBe("You need a plan that works with your body.");
    expect(full[1]).toMatchObject({
      headline: "Myth-busting",
      small: "Clearing up myths",
      bgRole: "primary",
    });
    expect(full[2].items).toEqual(["Myth-busting", "Real stories"]);
  });

  it("Shuffle rotates the big sample and the brand colour behind the second", () => {
    const b = brand({ palette: look });
    expect(samplePosts(b, 1)[0].kind).toBe("cover");
    expect(samplePosts(b, 1)[0].bgRole).toBe("accent");
    expect(samplePosts(b, 2)[0].kind).toBe("list");
    // No tint colours: everything sits on the background.
    expect(samplePosts(brand({ palette: look.slice(0, 2) }), 0)[1].bgRole).toBe("bg");
  });
});

describe("find the brand (B2)", () => {
  const at = { by: "u1", at: "2026-12-01T10:00:00Z" };
  const scanned = (o: Partial<Brand> = {}) =>
    brand({ source: "scan", starter_look: null, scan: { problems: [] }, ...o });

  it("a scan that's still running isn't set up (18a stays, with its status)", () => {
    expect(isSetUp(brand({ status: "scanning" }))).toBe(false);
    expect(isSetUp(scanned())).toBe(true);
  });

  it("carries on from where a scan stopped", () => {
    expect(scanStepsLeft(null, true)).toEqual(["site", "voice", "photos", "finish"]);
    expect(scanStepsLeft(null, false)).toEqual(["site", "voice", "finish"]);
    expect(scanStepsLeft({ steps: { site: "done" } }, true)).toEqual(["voice", "photos", "finish"]);
    // A failed voice isn't asked for again: it shows as a problem to fix by hand.
    expect(scanStepsLeft({ steps: { site: "done", voice: "failed" } }, true)).toEqual([
      "photos",
      "finish",
    ]);
    // A site that failed is read again.
    expect(scanStepsLeft({ steps: { site: "failed" } }, false)[0]).toBe("site");
  });

  it("18b checklist: done, current, next", () => {
    const running = scanChecklist({}, {}, "site", true);
    expect(running.map((r) => r.state)).toEqual(["current", "next", "next", "next", "next"]);
    expect(running[0].note).toBe("Reading…");
    const later = scanChecklist(
      { logos: 3, colours: 5, fonts: ["Fraunces", "Inter Tight"] },
      { site: "done" },
      "voice",
      true,
    );
    expect(later.map((r) => [r.state, r.note])).toEqual([
      ["done", "3 versions"],
      ["done", "5 colours"],
      ["done", "Fraunces, Inter Tight"],
      ["current", "Writing…"],
      ["next", "Next"],
    ]);
  });

  it("18b checklist: problems in place", () => {
    const rows = scanChecklist(
      { logos: 0, colours: 2, fonts: ["Inter", "Inter"], photos: 0 },
      { site: "done", voice: "failed", photos: "failed" },
      null,
      true,
    );
    expect(rows.map((r) => [r.id, r.state, r.note])).toEqual([
      ["logo", "problem", "None found"],
      ["colours", "done", "2 colours"],
      ["fonts", "done", "Inter"],
      ["voice", "problem", "Write it after"],
      ["photos", "problem", "Couldn’t get them"],
    ]);
    expect(scanChecklist({}, { site: "done" }, "voice", false)[4]).toMatchObject({
      state: "problem",
      note: "No Instagram",
    });
  });

  it("says where it reads and what it costs", () => {
    expect(scanSourcesLine("https://www.abc.com/", "abc")).toBe("abc.com and @abc on Instagram");
    expect(scanSourcesLine("abc.com", null)).toBe("abc.com");
    expect(scanCostLabel(true)).toBe("about 3 credits");
    expect(scanCostLabel(false)).toBe("about 1 credit");
    expect(
      scanFoundLine({ sources: { website: "abc.com" }, steps: { photos: "done" } }, "26 Nov"),
    ).toBe("Found on abc.com and Instagram, 26 Nov.");
    expect(
      scanFoundLine({ sources: { website: "abc.com" }, steps: { photos: "failed" } }, null),
    ).toBe("Found on abc.com.");
  });

  it("18d: what's left to confirm, only for a scanned brand", () => {
    const b = scanned({ confirmed: { look: at } });
    expect(partsToConfirm(b)).toEqual(["voice", "pillars", "rules"]);
    expect(askToConfirm(b, "look")).toBe(false);
    expect(askToConfirm(b, "voice")).toBe(true);
    expect(askToConfirm(brand(), "voice")).toBe(false); // starter look: plain Edit
  });

  it("18g: problems come from the brand as it is now", () => {
    const b = scanned({
      palette: [
        { role: "text", hex: "#000000" },
        { role: "bg", hex: "#FFFFFF" },
      ],
      fonts: {
        heading: { family: "Inter", weight: 500, original: "Gilroy" },
        body: { family: "Inter", weight: 400 },
      },
      voice: { description: "Calm." },
      scan: {
        problems: [
          { part: "photos", reason: "blocked" },
          { part: "font", role: "heading", original: "Gilroy" },
          { part: "colours", reason: "few" },
        ],
      },
    });
    const p = openProblems(b, { photos: 0, logos: 1 });
    expect(p.map((x) => x.part)).toEqual(["photos", "font", "colours"]);
    expect(p[0]).toMatchObject({
      text: "Instagram blocked the visit, so there are no photos yet.",
      note: "No photos yet. Instagram blocked the visit.",
    });
    expect(problemsHeadline(2)).toBe("Blip found most of it. 2 things need you.");
    expect(problemsHeadline(1)).toBe("Blip found most of it. 1 thing needs you.");
    expect(notFreeFont(b.fonts)).toBe("Gilroy");
    // Fixed: a photo uploaded, the font picked, colours added → nothing left.
    const fixed = {
      ...b,
      palette: [...b.palette, { role: "accent" as const, hex: "#E07A5F" }],
      fonts: { heading: { family: "Lora", weight: 500 }, body: { family: "Inter", weight: 400 } },
    };
    expect(openProblems(fixed, { photos: 1, logos: 1 })).toEqual([]);
    // Not a scan: no problems bar.
    expect(openProblems(brand(), { photos: 0, logos: 0 })).toEqual([]);
  });

  it("18g: no voice is a problem until it's written", () => {
    expect(openProblems(scanned(), { photos: 0, logos: 0 }).map((p) => p.part)).toEqual(["voice"]);
  });
});

describe("scan again and history (B3)", () => {
  it("carries on a stopped re-scan; 'same' voice counts as done", () => {
    expect(rescanStepsLeft(null, true)).toEqual(["site", "voice", "photos", "finish"]);
    expect(rescanStepsLeft({ steps: { site: "done", voice: "same" } }, true)).toEqual([
      "photos",
      "finish",
    ]);
    expect(rescanStepsLeft({ steps: { site: "done" } }, false)).toEqual(["voice", "finish"]);
  });

  it("waiting vs stopped", () => {
    const changes = [
      { id: "colour:accent", role: "accent", old: "#F2684F", new: "#E5501E" },
    ] as PendingChange[];
    expect(changesWaiting(brand({ pending: { changes, finished_at: "2026-12-01" } }))).toHaveLength(
      1,
    );
    expect(changesWaiting(brand({ pending: { changes } }))).toEqual([]);
    expect(rescanStopped(brand({ pending: { changes } }))).toBe(true);
    expect(rescanStopped(brand({ pending: null }))).toBe(false);
  });

  it("18h titles and the quiet rows below the changes", () => {
    const changes = [
      { id: "logo", old: null, path: "c/x.png", hash: "h", bytes: 1 },
      { id: "colour:accent", role: "accent", old: "#F2684F", new: "#E5501E" },
      { id: "photos", items: [] },
    ] as PendingChange[];
    expect(changes.map(changeTitle)).toEqual(["Logo", "Accent colour", "Photos"]);
    expect(
      unchangedRows({ changes, steps: { site: "done", voice: "same", photos: "done" } }),
    ).toEqual([
      { id: "fonts", title: "Fonts", note: "No change" },
      { id: "voice", title: "Voice", note: "No change" },
    ]);
    expect(
      unchangedRows({
        changes: [],
        steps: { site: "done", voice: "failed", photos: "skipped" },
      }).map((r) => r.note),
    ).toEqual([
      "No change",
      "No change",
      "No change",
      "Couldn’t check this time",
      "No Instagram account",
    ]);
    expect(applyLabel(3)).toBe("Apply 3 changes");
    expect(applyLabel(1)).toBe("Apply 1 change");
    expect(listWords(["logo", "accent colour", "voice"])).toBe("logo, accent colour and voice");
  });

  it("history lines say who did what", () => {
    const e = (o: Partial<BrandEvent>): BrandEvent => ({
      id: 1,
      kind: "edit",
      parts: [],
      detail: null,
      created_at: "2026-12-01T10:00:00Z",
      actor: { full_name: "Fatima Noor" },
      ...o,
    });
    expect(historyLine(e({ kind: "edit", parts: ["look", "voice"] })).text).toBe(
      "Fatima edited the look and voice",
    );
    expect(historyLine(e({ kind: "confirm", parts: ["rules"] })).text).toBe(
      "Fatima confirmed the rules",
    );
    expect(historyLine(e({ kind: "scan", detail: { credits: 3 } }))).toEqual({
      text: "Fatima found the brand with a scan",
      more: "3 credits",
    });
    expect(
      historyLine(e({ kind: "scan", detail: { again: true, changes: 0, credits: 1 } })).text,
    ).toBe("Fatima scanned again: nothing had changed");
    expect(
      historyLine(
        e({
          kind: "apply_changes",
          detail: { applied: ["logo", "accent colour"], kept: ["4 photos"] },
        }),
      ),
    ).toEqual({ text: "Fatima used the new logo and accent colour", more: "Kept: 4 photos" });
    expect(
      historyLine(e({ kind: "apply_changes", detail: { applied: [], kept: ["logo"] } })).text,
    ).toBe("Fatima kept everything from the new scan");
    expect(historyLine(e({ kind: "starter", actor: null })).text).toBe(
      "Someone started from a starter look",
    );
  });
});

describe("photos from the website, Instagram or both (B5)", () => {
  it("Instagram only when there's a handle and the team chose it", () => {
    expect(readsInstagram("obu", ["website", "instagram"])).toBe(true);
    expect(readsInstagram("obu", ["website"])).toBe(false);
    expect(readsInstagram(null, ["instagram"])).toBe(false);
    expect(readsInstagram("obu", undefined)).toBe(true); // older scans: both
    expect(defaultPhotos("obu")).toEqual(["website", "instagram"]);
    expect(defaultPhotos(null)).toEqual(["website"]);
  });

  it("website photos only: the photos row finishes with the website read", () => {
    const waiting = scanChecklist({}, {}, "site", false, false, true);
    expect(waiting[4]).toMatchObject({ state: "next" });
    const done = scanChecklist(
      { photos: 6, logos: 1 },
      { site: "done" },
      "voice",
      false,
      false,
      true,
    );
    expect(done[4]).toMatchObject({ state: "done", note: "6 photos" });
    const none = scanChecklist(
      { photos: 0, logos: 1 },
      { site: "done" },
      "voice",
      false,
      false,
      true,
    );
    expect(none[4]).toMatchObject({ state: "problem", note: "None on their site" });
  });

  it("18g says when the website had nothing usable", () => {
    const b = brand({
      source: "scan",
      voice: { description: "Calm." },
      scan: { problems: [{ part: "photos", reason: "none_on_site" }] },
    });
    expect(openProblems(b, { photos: 0, logos: 1 })[0]).toMatchObject({
      note: "No photos yet. Their website had no photos Blip could use.",
    });
  });
});
