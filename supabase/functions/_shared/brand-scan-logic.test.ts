import { describe, expect, it } from "vitest";
import {
  applyColours,
  changeLabel,
  cleanFamily,
  colourChanges,
  fontsChange,
  imageSize,
  looksLikePhoto,
  pixelVariety,
  newPhotos,
  partsOf,
  photoChoice,
  siteImageCandidates,
  sitePhotoOk,
  type PendingChange,
  pendingFiles,
  pillarsChange,
  sha256Hex,
  type Swatch,
  textFingerprint,
  voiceChange,
  googleCssUrl,
  mergeNotes,
  normalizeHex,
  paletteFromBranding,
  photoSources,
  photosProblem,
  pillarId,
  safeFamily,
  sameColour,
  siteFonts,
  standInFor,
  systemStandIn,
  validateVoice,
  voiceSystem,
  withProblems,
} from "./brand-scan-logic";
import type { MappedPost } from "./pull-logic";
import site from "./fixtures/site-all-the-best.json";
import obu from "./fixtures/site-obuhealth.json";

const roles = (p: { role: string }[]) => p.map((s) => s.role);

describe("normalizeHex", () => {
  it("reads hex and opaque rgb()", () => {
    expect(normalizeHex("#abc")).toBe("#AABBCC");
    expect(normalizeHex("c8493f")).toBe("#C8493F");
    expect(normalizeHex("rgb(200, 73, 63)")).toBe("#C8493F");
    expect(normalizeHex("rgba(200,73,63,1)")).toBe("#C8493F");
  });
  it("refuses see-through and junk", () => {
    expect(normalizeHex("rgba(200,73,63,0.4)")).toBeNull();
    expect(normalizeHex("transparent")).toBeNull();
    expect(normalizeHex(12)).toBeNull();
  });
});

describe("paletteFromBranding", () => {
  it("gives text, background and the brand's own colours by role", () => {
    const p = paletteFromBranding(site.data.branding.colors);
    expect(p[0]).toEqual({ role: "text", hex: "#756F66" });
    expect(p[1]).toEqual({ role: "bg", hex: "#F7F5EF" });
    // primary #494238, accent #C8493F; secondary #4A4438 is the same colour as primary
    expect(p.slice(2)).toEqual([
      { role: "primary", hex: "#494238" },
      { role: "accent", hex: "#C8493F" },
    ]);
  });

  it("a black-and-white site is just Text + BG (the team adds colours)", () => {
    const p = paletteFromBranding(obu.data.branding.colors);
    expect(p).toEqual([
      { role: "text", hex: "#0A0A0A" },
      { role: "bg", hex: "#FFFFFF" },
    ]);
  });

  it("swaps unreadable text for ink or white", () => {
    expect(paletteFromBranding({ background: "#111111", textPrimary: "#222222" })[0].hex).toBe(
      "#FFFFFF",
    );
    expect(paletteFromBranding({ background: "#FFFFFF", textPrimary: "#FAFAFA" })[0].hex).toBe(
      "#0B0B0C",
    );
  });

  it("no colours at all → ink on white", () => {
    expect(paletteFromBranding(null)).toEqual([
      { role: "text", hex: "#0B0B0C" },
      { role: "bg", hex: "#FFFFFF" },
    ]);
  });

  it("at most 5 colours, each role once", () => {
    const p = paletteFromBranding({
      background: "#FFFFFF",
      textPrimary: "#000000",
      primary: "#FF0000",
      accent: "#00AA00",
      secondary: "#0000FF",
      link: "#FFAA00",
    });
    expect(roles(p)).toEqual(["text", "bg", "primary", "accent", "extra"]);
    expect(p).toHaveLength(5);
  });

  it("near-identical colours count once", () => {
    expect(sameColour("#0A0A0A", "#111111")).toBe(true);
    expect(sameColour("#494238", "#C8493F")).toBe(false);
  });
});

describe("fonts", () => {
  it("cleans a CSS font stack to its first real family", () => {
    expect(cleanFamily(`"Gilroy", sans-serif`)).toBe("Gilroy");
    expect(cleanFamily("'Inter Tight',  Arial")).toBe("Inter Tight");
    expect(cleanFamily("inherit, Lora")).toBe("Lora");
    expect(cleanFamily("var(--font-body)")).toBeNull();
    expect(cleanFamily(undefined)).toBeNull();
  });

  it("reads both shapes Firecrawl uses", () => {
    expect(
      siteFonts({
        typography: { fontFamilies: { heading: "Fraunces, serif", primary: "Inter Tight" } },
      }),
    ).toEqual({ heading: "Fraunces", body: "Inter Tight" });
    expect(siteFonts({ fonts: [{ family: "Gilroy" }, { family: "Lora" }] })).toEqual({
      heading: "Gilroy",
      body: "Lora",
    });
    expect(siteFonts({ fonts: ["Poppins"] })).toEqual({ heading: "Poppins", body: "Poppins" });
    expect(siteFonts({})).toEqual({ heading: null, body: null });
  });

  it("system fonts get a free stand-in without a problem", () => {
    expect(systemStandIn("Helvetica Neue")).toBe("Inter");
    expect(systemStandIn("-apple-system")).toBe("Inter");
    expect(systemStandIn("Georgia")).toBe("Source Serif 4");
    expect(systemStandIn("Gilroy")).toBeNull();
  });

  it("a paid font keeps its name so the team can pick a match (18g)", () => {
    expect(standInFor("Gilroy", "heading")).toEqual({
      family: "Inter",
      weight: 500,
      original: "Gilroy",
    });
    expect(standInFor("Tiempos Headline", "heading").family).toBe("Source Serif 4");
    expect(standInFor("Freight Sans Pro", "body")).toEqual({
      family: "Inter",
      weight: 400,
      original: "Freight Sans Pro",
    });
  });

  it("only safe family names go to Google Fonts / save_brand", () => {
    expect(safeFamily("Source Serif 4")).toBe(true);
    expect(safeFamily("Font<script>")).toBe(false);
    expect(googleCssUrl("Inter Tight", 500)).toBe(
      "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500&display=swap",
    );
  });
});

describe("validateVoice", () => {
  const answer = {
    description: "  Warm and straight-talking.   Medically careful. ",
    traits: ["warm", "Straight-talking", "warm", "Medically careful", "Calm"],
    words_we_use: ["plan", "clinician", "Plan", "real"],
    words_we_avoid: ["miracle", "quick fix"],
    sounds_like: "“You don’t need more willpower.”",
    pillars: [
      { name: "Myth-busting", description: "Clearing up myths" },
      { name: "Real stories", description: "" },
      { name: "myth-busting", description: "duplicate" },
      { name: "", description: "no name" },
    ],
  };

  it("tidies Groq's answer to what save_brand accepts", () => {
    const v = validateVoice(answer)!;
    expect(v.voice).toEqual({
      description: "Warm and straight-talking. Medically careful.",
      traits: ["Warm", "Straight-talking", "Medically careful"],
      use: ["plan", "clinician", "real"],
      avoid: ["miracle", "quick fix"],
      sample: "You don’t need more willpower.",
    });
    expect(v.pillars).toEqual([
      { id: "myth-busting", name: "Myth-busting", description: "Clearing up myths" },
      { id: "real-stories", name: "Real stories", description: "" },
    ]);
  });

  it("no description → null (Blip couldn't write the voice)", () => {
    expect(validateVoice({ ...answer, description: "  " })).toBeNull();
    expect(validateVoice(null)).toBeNull();
  });

  it("keeps the limits: 3 traits, 8 words, 5 pillars, 40-character names", () => {
    const v = validateVoice({
      ...answer,
      words_we_use: Array.from({ length: 12 }, (_, i) => `word ${i}`),
      pillars: Array.from({ length: 7 }, (_, i) => ({
        name: `Pillar ${i} ${"x".repeat(50)}`,
        description: "d",
      })),
    })!;
    expect(v.voice.traits).toHaveLength(3);
    expect(v.voice.use).toHaveLength(8);
    expect(v.pillars).toHaveLength(5);
    expect(v.pillars.every((p) => p.name.length <= 40 && /^[a-z0-9-]{1,40}$/.test(p.id))).toBe(
      true,
    );
  });

  it("pillar ids are unique", () => {
    expect(pillarId("Tips", ["tips"])).toBe("tips-2");
    expect(pillarId("!!!", [])).toBe("pillar");
  });

  it("the prompt names no client", () => {
    expect(voiceSystem()).not.toMatch(/obu|glp/i);
  });
});

describe("photos", () => {
  const post = (id: string, at: string, src: string | null) =>
    ({ external_id: id, posted_at: at, thumbnail_source: src }) as MappedPost;

  it("newest first, one image per post, no repeats, at most 12", () => {
    const posts = [
      post("a", "2026-11-01", "https://cdn/a.jpg"),
      post("b", "2026-11-20", "https://cdn/b.jpg"),
      post("c", "2026-11-10", null),
      post("d", "2026-11-05", "https://cdn/b.jpg"),
    ];
    expect(photoSources(posts)).toEqual(["https://cdn/b.jpg", "https://cdn/a.jpg"]);
    const many = Array.from({ length: 20 }, (_, i) =>
      post(String(i), `2026-11-${String(i + 1).padStart(2, "0")}`, `https://cdn/${i}.jpg`),
    );
    expect(photoSources(many)).toHaveLength(12);
  });

  it("explains a missing Instagram in plain reasons", () => {
    expect(photosProblem("not_found")).toBe("not_found");
    expect(photosProblem("provider_error")).toBe("blocked");
  });
});

describe("scan notes", () => {
  it("adds up credits and merges steps and finds", () => {
    const a = mergeNotes(
      { credits: 1, steps: { site: "done" }, found: { logos: 2 } },
      { credits: 2, steps: { photos: "done" }, found: { photos: 12 } },
    );
    expect(a.credits).toBe(3);
    expect(a.steps).toEqual({ site: "done", photos: "done" });
    expect(a.found).toEqual({ logos: 2, photos: 12 });
  });

  it("a retry replaces that part's problems only", () => {
    const notes = {
      problems: [
        { part: "photos" as const, reason: "blocked" as const },
        { part: "font" as const, role: "heading" as const, original: "Gilroy" },
      ],
    };
    expect(withProblems(notes, "photos", [])).toEqual([
      { part: "font", role: "heading", original: "Gilroy" },
    ]);
  });
});

// ───────────────────────────────────────────── B3: Scan again

describe("scan again: what changed", () => {
  const sw = (role: string, hex: string) => ({ role, hex }) as Swatch;

  it("hashes files and fingerprints page text (numbers and case don't count)", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(await textFingerprint("Plans from $99. Book   now!")).toBe(
      await textFingerprint("plans from $129 — book now"),
    );
    expect(await textFingerprint("Plans from $99")).not.toBe(
      await textFingerprint("Pricing from $99"),
    );
  });

  it("colours: only roles that are new or clearly different", () => {
    const now = [sw("text", "#0B0B0C"), sw("bg", "#F4F1EA"), sw("accent", "#F2684F")];
    const next = [
      sw("text", "#0A0A0A"),
      sw("bg", "#F4F1EA"),
      sw("accent", "#E5501E"),
      sw("primary", "#9DB0A0"),
    ];
    expect(colourChanges(now, next)).toEqual([
      { id: "colour:primary", role: "primary", old: null, new: "#9DB0A0" },
      { id: "colour:accent", role: "accent", old: "#F2684F", new: "#E5501E" },
    ]);
    // A colour the new scan doesn't have isn't taken away.
    expect(colourChanges(now, [sw("text", "#0B0B0C"), sw("bg", "#F4F1EA")])).toEqual([]);
  });

  it("applies chosen colours in role order", () => {
    const now = [sw("text", "#0B0B0C"), sw("bg", "#F4F1EA"), sw("accent", "#F2684F")];
    const chosen = colourChanges(now, [sw("primary", "#9DB0A0"), sw("accent", "#E5501E")]);
    expect(applyColours(now, chosen)).toEqual([
      sw("text", "#0B0B0C"),
      sw("bg", "#F4F1EA"),
      sw("primary", "#9DB0A0"),
      sw("accent", "#E5501E"),
    ]);
  });

  it("fonts: a font the team picked isn't 'changed' while the site still uses its own", () => {
    const picked = {
      heading: { family: "Lora", weight: 500 },
      body: { family: "Inter", weight: 400 },
    };
    const scanned = {
      heading: { family: "Inter", weight: 500, original: "Gilroy" },
      body: { family: "Inter", weight: 400 },
    };
    const site = { heading: "Gilroy", body: "Inter" };
    expect(fontsChange(picked, scanned, site, site)).toBeNull();
    expect(fontsChange(picked, scanned, site, { heading: "Gilroy", body: "Lora" })).toMatchObject({
      id: "fonts",
    });
    // No site names from the last scan (B2): compared with the brand's fonts.
    expect(fontsChange(scanned, scanned, undefined, site)).toBeNull();
    expect(fontsChange(picked, scanned, undefined, site)).not.toBeNull();
  });

  it("voice and pillars: only when the words really differ", () => {
    const v = {
      description: "Warm and straight-talking.",
      traits: [],
      use: [],
      avoid: [],
      sample: "",
    };
    expect(voiceChange({ description: "warm and straight talking" }, v)).toBeNull();
    expect(voiceChange({ description: "Calm." }, v)).toMatchObject({ id: "voice", old: "Calm." });
    const p = [
      { id: "a", name: "Real stories", description: "" },
      { id: "b", name: "Myth-busting", description: "" },
    ];
    expect(pillarsChange([{ name: "myth busting" }, { name: "Real stories" }], p)).toBeNull();
    expect(pillarsChange([{ name: "Tips" }], p)).toMatchObject({ id: "pillars", old: ["Tips"] });
    expect(pillarsChange([{ name: "Tips" }], [])).toBeNull();
  });

  it("photos: only files we don't have, no repeats", () => {
    const found = [{ hash: "a" }, { hash: "b" }, { hash: "b" }, { hash: "c" }];
    expect(newPhotos(found, new Set(["a"]))).toEqual([{ hash: "b" }, { hash: "c" }]);
  });

  it("labels, parts and files for history and clean-up", () => {
    const changes = [
      { id: "logo", old: null, path: "c/pending-logo-1.png", hash: "h", bytes: 10 },
      { id: "colour:accent", role: "accent", old: "#F2684F", new: "#E5501E" },
      {
        id: "voice",
        old: "",
        new: { description: "x", traits: [], use: [], avoid: [], sample: "" },
      },
      {
        id: "photos",
        items: [{ path: "c/pending-ig-1.jpg", hash: "p", bytes: 1, type: "image/jpeg" }],
      },
    ] as PendingChange[];
    expect(changes.map(changeLabel)).toEqual(["logo", "accent colour", "voice", "1 photo"]);
    expect(partsOf(changes)).toEqual(["look", "voice"]);
    expect(pendingFiles(changes)).toEqual([
      { bucket: "client-logos", path: "c/pending-logo-1.png" },
      { bucket: "brand-assets", path: "c/pending-ig-1.jpg" },
    ]);
  });
});

// ───────────────────────────────────────────── B5: website photos

describe("website photos", () => {
  it("the team's choice: website, Instagram or both (both if nothing valid)", () => {
    expect(photoChoice(["website"])).toEqual(["website"]);
    expect(photoChoice(["instagram", "website", "x"])).toEqual(["website", "instagram"]);
    expect(photoChoice(undefined)).toEqual(["website", "instagram"]);
    expect(photoChoice([])).toEqual(["website", "instagram"]);
  });

  it("finds the page's real pictures; drops logos, icons, payment marks and decoration", () => {
    const md = [
      "![All the Best,](https://www.all-the-best.co/cdn/shop/files/ATB-STAMP.png?v=1&width=600)",
      "![](https://www.all-the-best.co/cdn/shop/files/Holiday_Boxes.jpg?v=1&width=3840)",
      "![](https://www.all-the-best.co/cdn/shop/files/Holiday_Boxes_300x.jpg?v=1)", // same picture, smaller
      "![Payment](https://www.all-the-best.co/cdn/shop/files/payment_card_large.png?v=1)",
      "![Instagram](https://www.all-the-best.co/cdn/shop/files/Frame_349_96x.svg?v=1)",
      "![](/assets/bg-glow-wide.webp)",
      "![](/assets/meal-card.webp)",
      "![](https://www.all-the-best.co/cdn/shop/files/tiny.png?width=120)",
      '![Gift box "deluxe"](https://cdn.example.com/box.jpg "Box")',
      "![](data:image/png;base64,AAAA)",
    ].join("\n");
    expect(
      siteImageCandidates(md, "https://www.all-the-best.co", [
        "https://www.all-the-best.co/cdn/shop/files/ATB-STAMP.png?v=2",
      ]),
    ).toEqual([
      "https://www.all-the-best.co/cdn/shop/files/Holiday_Boxes.jpg?v=1&width=1000",
      "https://www.all-the-best.co/assets/meal-card.webp",
      "https://cdn.example.com/box.jpg",
    ]);
  });

  it("works on a real home page (fixture): product and gift photos, not the logo", () => {
    const md = site.data.markdown as string;
    const found = siteImageCandidates(md, "https://www.all-the-best.co", [site.data.branding.logo]);
    expect(found.length).toBeGreaterThanOrEqual(6);
    expect(found.some((u) => u.includes("STAMP"))).toBe(false);
    expect(found.every((u) => !/\.svg|icon/i.test(u))).toBe(true);
  });

  it("reads sizes from JPEG, PNG and WebP headers", () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47], 0);
    new DataView(png.buffer).setUint32(16, 1200);
    new DataView(png.buffer).setUint32(20, 800);
    expect(imageSize(png)).toEqual({ width: 1200, height: 800 });

    // JPEG: SOI, an APP0 segment, then SOF0 with height 750 and width 1000
    const jpg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0xee,
      0x03, 0xe8, 0x03,
    ]);
    expect(imageSize(jpg)).toEqual({ width: 1000, height: 750 });

    // WebP VP8X: canvas width-1 and height-1 as 24-bit little-endian at 24 and 27
    const webp = new Uint8Array(30);
    webp.set(
      [..."RIFF"].map((c) => c.charCodeAt(0)),
      0,
    );
    webp.set(
      [..."WEBPVP8X"].map((c) => c.charCodeAt(0)),
      8,
    );
    webp.set([0xe7, 0x03, 0x00, 0xdf, 0x02, 0x00], 24); // 999+1 × 735+1
    expect(imageSize(webp)).toEqual({ width: 1000, height: 736 });

    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("keeps real photos, not thumbnails or thin banner strips", () => {
    expect(sitePhotoOk({ width: 1000, height: 750 })).toBe(true);
    expect(sitePhotoOk({ width: 911, height: 188 })).toBe(false); // a strip
    expect(sitePhotoOk({ width: 200, height: 200 })).toBe(false); // too small
    expect(sitePhotoOk(null)).toBe(false);
  });
});

describe("photo or not (pixel variety, 2 Dec)", () => {
  const image = (w: number, h: number, px: (x: number, y: number) => [number, number, number]) => {
    const out: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(...px(x, y), 255);
    return out;
  };
  // A deterministic "photo": noisy colour with detail everywhere.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 255;

  it("measures blank, gradient, icon and photo the way they look", () => {
    const blank = pixelVariety(
      image(48, 48, () => [244, 241, 234]),
      48,
      48,
    );
    expect(blank).toMatchObject({ detail: 0, colours: 1, topShare: 1 });
    expect(blank.lumaStd).toBeCloseTo(0, 3);
    const gradient = pixelVariety(
      image(48, 48, (x) => [200 - x, 210 - x, 255]),
      48,
      48,
    );
    expect(gradient.detail).toBeLessThan(3);
    const icon = pixelVariety(
      image(48, 48, (x, y) => (Math.hypot(x - 24, y - 24) < 10 ? [52, 87, 186] : [255, 255, 255])),
      48,
      48,
    );
    expect(icon.topShare).toBeGreaterThan(0.75);
    const photo = pixelVariety(
      image(48, 48, () => [rnd(), rnd(), rnd()]),
      48,
      48,
    );
    expect(photo.colours).toBeGreaterThan(500);
    expect([blank, gradient, icon, photo].map(looksLikePhoto)).toEqual([false, false, false, true]);
  });

  it("keeps black-and-white and small product photos; drops flat text cards (values measured 2 Dec)", () => {
    // Instagram B&W portrait: few colours, lots of detail
    expect(looksLikePhoto({ lumaStd: 46.7, detail: 14.4, colours: 15, topShare: 0.28 })).toBe(true);
    // a small product shot: little detail at 48 px, but many colours
    expect(looksLikePhoto({ lumaStd: 29, detail: 6.6, colours: 65, topShare: 0.27 })).toBe(true);
    // a person on a white background (a magazine cover)
    expect(looksLikePhoto({ lumaStd: 67.3, detail: 23.2, colours: 164, topShare: 0.69 })).toBe(
      true,
    );
    // a text card ("That's cardio")
    expect(looksLikePhoto({ lumaStd: 25.8, detail: 8.6, colours: 55, topShare: 0.46 })).toBe(false);
    // a stamp logo on white
    expect(looksLikePhoto({ lumaStd: 21.4, detail: 5.8, colours: 11, topShare: 0.96 })).toBe(false);
  });

  it("transparent pixels count as white", () => {
    const v = pixelVariety([0, 0, 0, 0, 0, 0, 0, 0], 2, 1);
    expect(v.colours).toBe(1);
    expect(v.lumaStd).toBeCloseTo(0, 3);
  });
});
