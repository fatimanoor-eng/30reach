import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../brand/brand-rules";
import { STARTER_LOOKS } from "../../brand/starter-looks";
import { fontFaceCss, parseFontFaces } from "./export";
import { GOOGLE_FONTS_CSS as googleCss } from "./fixtures/google-fonts";
import { drawingText, layoutVisual, type Op } from "./layout";
import { LAYOUTS, SIZES, STYLES, styleColours, type Visual } from "./spec";
import { esc, toSvg } from "./svg";
import { fitText, type Measure, wrap } from "./text-fit";

/** A stand-in for canvas: every character 0.55 em wide. */
const measure: Measure = (t, f) => [...t].length * f.size * 0.55;
const font = { family: "Inter", weight: 400, size: 20 };

describe("wrapping and fitting text", () => {
  it("wraps at words, keeps line breaks, breaks a too-long word", () => {
    // 11 px a character: 10 characters per line (111 px: a hair of room for float rounding)
    expect(wrap("Myth vs fact: GLP-1 is a shortcut", 111, font, measure)).toEqual([
      "Myth vs",
      "fact:",
      "GLP-1 is a",
      "shortcut",
    ]);
    expect(wrap("One\nTwo", 500, font, measure)).toEqual(["One", "Two"]);
    expect(wrap("Supercalifragilistic", 111, font, measure)).toEqual(["Supercalif", "ragilistic"]);
    expect(wrap("", 111, font, measure)).toEqual([""]);
  });

  it("shrinks until it fits, biggest size first", () => {
    const box = {
      width: 400,
      height: 200,
      family: "Inter",
      weight: 500,
      max: 100,
      min: 20,
      lineHeight: 1.1,
    };
    const short = fitText("Hi", box, measure);
    expect(short).toMatchObject({ size: 100, lines: ["Hi"], fits: true });
    const long = fitText("Three things nobody tells you about starting a plan", box, measure);
    expect(long.fits).toBe(true);
    expect(long.size).toBeLessThan(100);
    expect(long.height).toBeLessThanOrEqual(200);
    expect(long.lines.every((l) => measure(l, { ...font, size: long.size }) <= 400)).toBe(true);
  });

  it("too much text: cut at the smallest size, ending in …", () => {
    const f = fitText(
      "word ".repeat(200),
      { width: 200, height: 60, family: "Inter", weight: 400, max: 40, min: 20, lineHeight: 1.2 },
      measure,
    );
    expect(f.fits).toBe(false);
    expect(f.size).toBe(20);
    expect(f.lines).toHaveLength(2);
    expect(f.lines.at(-1)).toMatch(/…$/);
  });
});

describe("styles", () => {
  it("text always reads (AA) on every starter look × style", () => {
    for (const look of STARTER_LOOKS)
      for (const style of STYLES) {
        const c = styleColours(look.palette, style);
        expect(contrastRatio(c.fg, c.bg), `${look.id} ${style}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(c.accent, c.bg), `${look.id} ${style} accent`).toBeGreaterThanOrEqual(
          3,
        );
      }
  });

  it("light = the brand background, dark = dark, brand = the primary colour", () => {
    const warm = STARTER_LOOKS.find((l) => l.id === "warm")!;
    expect(styleColours(warm.palette, "light").bg).toBe("#F4F1EA");
    expect(styleColours(warm.palette, "dark").bg).toBe("#2B2420");
    expect(styleColours(warm.palette, "brand").bg).toBe("#E07A5F"); // no primary: the accent
    // The bar under a light cover is the coral accent (decoration), though coral words wouldn't read.
    expect(styleColours(warm.palette, "light")).toMatchObject({
      accent: "#2B2420",
      mark: "#E07A5F",
    });
  });
});

const warm = STARTER_LOOKS.find((l) => l.id === "warm")!;
const visual = (
  o: Partial<Visual["slide"]> = {},
  size: Visual["size"] = "4:5",
  style: Visual["style"] = "light",
): Visual => ({
  size,
  style,
  brand: { name: "ABCU", palette: warm.palette, fonts: warm.fonts },
  slide: {
    layout: "cover",
    headline: "Myth vs fact: GLP-1 is a shortcut",
    small: "Swipe",
    items: ["Hunger changes first", "Protein matters more", "Results take time"],
    number: "12+",
    index: 2,
    total: 5,
    ...o,
  },
});

describe("templates", () => {
  it("every layout × style × size stays inside the canvas, and fits", () => {
    for (const layout of LAYOUTS)
      for (const style of STYLES)
        for (const size of Object.keys(SIZES) as Visual["size"][]) {
          const d = layoutVisual(visual({ layout }, size, style), measure);
          const { w, h } = SIZES[size];
          expect(d.width).toBe(w);
          for (const op of d.ops) {
            const name = `${layout} ${style} ${size} ${op.t}`;
            if (op.t === "text") {
              const width = Math.max(
                ...op.lines.map((l) => measure(l, { ...font, size: op.size })),
              );
              const x0 = op.anchor === "end" ? op.x - width : op.x;
              expect(x0, name).toBeGreaterThanOrEqual(0);
              expect(x0 + width, name).toBeLessThanOrEqual(w + 0.5);
              expect(op.y + op.lines.length * op.size * op.lineHeight, name).toBeLessThanOrEqual(h);
            } else {
              expect(op.x + op.w, name).toBeLessThanOrEqual(w);
              expect(op.y + op.h, name).toBeLessThanOrEqual(h);
            }
          }
          expect(d.fits, `${layout} ${style} ${size}`).toBe(true);
          // Readable on a phone: nothing under 20 px at 1080 wide.
          expect(d.smallestText, `${layout} ${size}`).toBeGreaterThanOrEqual(20);
        }
  });

  it("the cover reads like 19b: logo (name), headline, the small line with an arrow in a carousel", () => {
    const d = layoutVisual(visual(), measure);
    expect(drawingText(d)).toBe("ABCU. Myth vs fact: GLP-1 is a shortcut. SWIPE →");
    // Light style: an accent bar under the headline; dark: none.
    expect(d.ops.filter((o) => o.t === "rect")).toHaveLength(2);
    expect(
      layoutVisual(visual({}, "4:5", "dark"), measure).ops.filter((o) => o.t === "rect"),
    ).toHaveLength(1);
  });

  it("quote, number, list, photo and point say what they should", () => {
    const say = (o: Partial<Visual["slide"]>) => drawingText(layoutVisual(visual(o), measure));
    expect(say({ layout: "quote", small: "Myth" })).toBe(
      "MYTH. “Myth vs fact: GLP-1 is a shortcut”. ABCU",
    );
    expect(say({ layout: "number", small: "" })).toMatch(/^ABCU\. 12\+\. Myth vs fact/);
    expect(say({ layout: "list" })).toContain("01. Hunger changes first. 02. Protein matters more");
    expect(say({ layout: "point", small: "", number: undefined })).toBe(
      "02. Myth vs fact: GLP-1 is a shortcut. ABCU",
    );
    // the page number is in the corner, not in the words
    const point = layoutVisual(visual({ layout: "point" }), measure);
    expect(point.ops.some((o) => o.t === "text" && o.role === "page" && o.lines[0] === "2/5")).toBe(
      true,
    );
  });

  it("myth / fact: both blocks fit, in order, at every size and style", () => {
    for (const size of ["4:5", "1:1", "9:16"] as const)
      for (const style of ["light", "dark", "brand"] as const) {
        const d = layoutVisual(
          visual(
            {
              layout: "quote",
              small: "Myth",
              headline: "GLP-1 is a shortcut",
              fact: "It works with a plan: food, movement and your doctor, week after week.",
            },
            size,
            style,
          ),
          measure,
        );
        expect(d.fits).toBe(true);
        expect(d.smallestText).toBeGreaterThanOrEqual(20);
        const words = drawingText(d);
        expect(words.indexOf("GLP-1")).toBeLessThan(words.indexOf("FACT"));
        expect(words).toContain("It works with a plan");
      }
    // no fact: the quote is drawn as before (one big block)
    const plain = layoutVisual(visual({ layout: "quote", small: "Myth" }), measure);
    expect(plain.ops.some((o) => o.t === "text" && o.role === "fact")).toBe(false);
  });

  it("a background picture behind any template but photo, under a scrim; big headlines grow", () => {
    const d = layoutVisual(
      visual({ layout: "cover", photo: "data:image/jpeg;base64,AA" }),
      measure,
    );
    expect(d.ops[1]).toMatchObject({ t: "image", x: 0, y: 0, fit: "cover" });
    expect(d.ops[2]).toMatchObject({ t: "rect", opacity: 0.62 });
    const size = (big: boolean) =>
      layoutVisual(visual({ layout: "cover", headline: "40% off", big }), measure).ops.find(
        (o): o is Extract<Op, { t: "text" }> => o.t === "text" && o.role === "headline",
      )!.size;
    expect(size(true)).toBeGreaterThan(size(false));
    // an off-palette background: the words still read (AA)
    const purple = layoutVisual({ ...visual({}), bg: "#3D2A6B" }, measure);
    expect(purple.colours.bg).toBe("#3D2A6B");
    expect(purple.colours.fg).not.toBe("#0B0B0C");
  });

  it("photo: a picture when there is one, a soft block when not; logo as an image", () => {
    const withPhoto = layoutVisual(
      visual({ layout: "photo", photo: "data:image/jpeg;base64,AA" }),
      measure,
    );
    expect(
      withPhoto.ops.find((o): o is Extract<Op, { t: "image" }> => o.t === "image"),
    ).toMatchObject({
      fit: "cover",
    });
    const none = layoutVisual(visual({ layout: "photo", photo: null }), measure);
    expect(none.ops.filter((o) => o.t === "image")).toHaveLength(0);
    const logo = layoutVisual(
      { ...visual(), brand: { ...visual().brand, logo: "data:image/png;base64,AA" } },
      measure,
    );
    expect(logo.ops.find((o) => o.t === "image")).toMatchObject({ fit: "contain", align: "start" });
  });

  it("bold brands set headlines in capitals", () => {
    const v = visual();
    const d = layoutVisual({ ...v, brand: { ...v.brand, upper: true } }, measure);
    expect(drawingText(d)).toContain("MYTH VS FACT");
  });
});

describe("SVG", () => {
  it("escapes people's words and lays out lines as tspans", () => {
    expect(esc(`<b>"Tom & Jerry"</b>`)).toBe("&lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;");
    const d = layoutVisual(visual({ headline: "Fish & <chips>" }), measure);
    const svg = toSvg(d, { title: "A post" });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1080 1350"/);
    expect(svg).toContain("Fish &amp; &lt;chips&gt;");
    expect(svg).not.toContain("<chips>");
    expect(svg).toContain("<title>A post</title>");
    expect(svg).toContain("font-family=\"'Fraunces', sans-serif\"");
  });

  it("reads Google's real stylesheet (Fraunces 500 + Inter Tight 400, fetched 2 Dec): the latin faces", () => {
    const faces = parseFontFaces(googleCss);
    expect(faces.map((f) => `${f.family} ${f.weight}`)).toEqual([
      "Fraunces 500",
      "Inter Tight 400",
    ]);
    expect(faces.every((f) => /^https:\/\/fonts\.gstatic\.com\/.+\.woff2$/.test(f.url))).toBe(true);
  });

  it("inlines fonts from Google's CSS, latin only", () => {
    const css = `/* latin-ext */
@font-face { font-family: 'Fraunces'; font-style: normal; font-weight: 500; src: url(https://fonts.gstatic.com/x-ext.woff2) format('woff2'); unicode-range: U+0100-02BA; }
/* latin */
@font-face { font-family: 'Fraunces'; font-style: normal; font-weight: 500; src: url(https://fonts.gstatic.com/x.woff2) format('woff2'); unicode-range: U+0000-00FF, U+0131; }`;
    const faces = parseFontFaces(css);
    expect(faces).toEqual([
      {
        family: "Fraunces",
        weight: "500",
        style: "normal",
        url: "https://fonts.gstatic.com/x.woff2",
        unicodeRange: "U+0000-00FF, U+0131",
      },
    ]);
    expect(fontFaceCss([{ ...faces[0], data: "data:font/woff2;base64,AAAA" }])).toBe(
      "@font-face{font-family:'Fraunces';font-style:normal;font-weight:500;src:url(data:font/woff2;base64,AAAA) format('woff2');unicode-range:U+0000-00FF, U+0131;}",
    );
  });
});
