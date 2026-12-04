import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  allCandidates,
  brandingCandidates,
  conventionalCandidates,
  dataUrlBytes,
  type Found,
  htmlCandidates,
  icoLargestPng,
  measure,
  pickBrandLogos,
  pickMark,
  pickWordmark,
  contrastRatio,
  squareBg,
  squareColor,
  squareSvg,
  svgInkColors,
  strongMarks,
  svgOnSquare,
  svgSafe,
  svgSize,
} from "./logo-pick.ts";

const html = readFileSync("supabase/functions/_shared/fixtures/site-inline-svg-logo.html", "utf8");
const PAGE = "https://www.example-brand.com/";

/** A PNG's first 24 bytes: signature + IHDR with width × height. */
function png(w: number, h: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}
/** An .ico holding these images (PNG entries are what modern icons use). */
function ico(entries: Uint8Array[]): Uint8Array {
  const head = 6 + entries.length * 16;
  const total = head + entries.reduce((n, e) => n + e.length, 0);
  const b = new Uint8Array(total);
  const v = new DataView(b.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, entries.length, true);
  let at = head;
  entries.forEach((e, i) => {
    v.setUint32(6 + i * 16 + 8, e.length, true);
    v.setUint32(6 + i * 16 + 12, at, true);
    b.set(e, at);
    at += e.length;
  });
  return b;
}
const enc = (s: string) => new TextEncoder().encode(s);
const found = (over: Partial<Found> & Pick<Found, "type" | "width" | "height">): Found => ({
  url: `https://x.com/${Math.random()}`,
  kind: "icon",
  source: "icon",
  bytes: enc(String(Math.random())),
  ...over,
});

describe("candidates from the page", () => {
  it("reads icons, og:image and the inline SVG logo in the home link", () => {
    const c = htmlCandidates(html, PAGE);
    const urls = c.map((x) => x.url);
    expect(urls).toContain("https://www.example-brand.com/apple-touch-icon.png");
    expect(urls).toContain("https://www.example-brand.com/icon-192.png");
    expect(urls).toContain("https://www.example-brand.com/favicon.ico");
    // preload links aren't icons; another brand's logo in the page body isn't theirs
    expect(urls.some((u) => u.includes("menuMobile"))).toBe(false);
    expect(urls.some((u) => u.includes("other-brand"))).toBe(false);
    const logo = c.find((x) => x.kind === "logo")!;
    expect(logo.url.startsWith("data:image/svg+xml,")).toBe(true);
    const svg = new TextDecoder().decode(dataUrlBytes(logo.url)!);
    expect(svgSize(svg)).toEqual({ width: 612, height: 80 });
    expect(svgSafe(svg)).toBe(true);
  });

  it("keeps Firecrawl's inline SVG and og:image; adds the usual icon paths", () => {
    const c = brandingCandidates(
      {
        logo: "data:image/svg+xml;utf8,%3Csvg%20viewBox%3D%220%200%2010%2010%22%3E%3C%2Fsvg%3E",
        images: { favicon: "/favicon.ico", ogImage: "https://a.com/og.png" },
      },
      { ogImage: "https://a.com/og.png" },
      "https://a.com/",
    );
    expect(c.map((x) => x.kind)).toEqual(["logo", "icon", "og"]);
    expect(c[1].url).toBe("https://a.com/favicon.ico");
    expect(conventionalCandidates("https://a.com/about").map((x) => x.url)).toEqual([
      "https://a.com/apple-touch-icon.png",
      "https://a.com/icon-192.png",
    ]);
    const all = allCandidates(conventionalCandidates("https://a.com"), c);
    expect(all[0].kind).toBe("logo");
    expect(new Set(all.map((x) => x.url)).size).toBe(all.length);
  });

  it("ignores a home link to another site", () => {
    const c = htmlCandidates(
      '<a href="https://other.com/"><img src="https://other.com/x.png"></a>',
      "https://a.com/",
    );
    expect(c).toEqual([]);
  });
});

describe("reading the file", () => {
  it("measures PNG, GIF, JPEG, WebP, ICO and SVG from their bytes", () => {
    expect(measure(png(180, 180))).toEqual({ type: "png", width: 180, height: 180 });
    expect(measure(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 64, 0, 32, 0, 0]))).toEqual({
      type: "gif",
      width: 64,
      height: 32,
    });
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 100, 0, 200, 3, 0, 0, 0,
    ]);
    expect(measure(jpeg)).toEqual({ type: "jpeg", width: 200, height: 100 });
    const webp = new Uint8Array(40);
    webp.set(enc("RIFF"), 0);
    webp.set(enc("WEBPVP8X"), 8);
    webp.set([0xff, 0x00, 0x00, 0x7f, 0x00, 0x00], 24); // 256 × 128
    expect(measure(webp)).toEqual({ type: "webp", width: 256, height: 128 });
    expect(measure(ico([png(16, 16), png(256, 256)]))).toEqual({
      type: "ico",
      width: 256,
      height: 256,
    });
    expect(measure(enc('<?xml version="1.0"?><svg width="40" height="40"></svg>'))).toEqual({
      type: "svg",
      width: 40,
      height: 40,
    });
    expect(measure(enc("<html>not an image</html>"))).toBeNull();
  });

  it("takes the largest PNG out of an .ico; old BMP icons give nothing", () => {
    const big = png(128, 128);
    expect(icoLargestPng(ico([png(32, 32), big, png(48, 48)]))).toEqual(big);
    expect(icoLargestPng(ico([new Uint8Array(40)]))).toBeNull();
  });

  it("only keeps SVGs that can't run or load anything", () => {
    expect(svgSafe('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>')).toBe(true);
    expect(svgSafe('<svg><use href="#a"/></svg>')).toBe(true);
    expect(svgSafe("<svg><script>alert(1)</script></svg>")).toBe(false);
    expect(svgSafe('<svg onload="x()"></svg>')).toBe(false);
    expect(svgSafe('<svg><image href="https://evil.com/x.png"/></svg>')).toBe(false);
    expect(svgSafe('<svg><a xlink:href="javascript:x()"/></svg>')).toBe(false);
    expect(svgSafe("<svg><foreignObject><div/></foreignObject></svg>")).toBe(false);
    expect(svgSafe('<svg style="background:url(//evil.com/x)"></svg>')).toBe(false);
  });
});

describe("squareSvg", () => {
  it("pads a wide SVG to a square around its drawing", () => {
    const out = squareSvg('<svg viewBox="0 0 612 80" class="h-6" fill="none"><path/></svg>');
    expect(out).toBe(
      '<svg viewBox="0 -266 612 612" width="612" height="612" fill="none"><path/></svg>',
    );
    expect(svgSize(out)).toEqual({ width: 612, height: 612 });
  });
});

describe("ranking", () => {
  const wordmark = found({ kind: "logo", source: "header", type: "svg", width: 612, height: 80 });
  const touch = found({ type: "png", width: 180, height: 180 });
  const tiny = found({ type: "png", width: 32, height: 32 });
  const icoBig = found({ type: "ico", width: 256, height: 256 });
  const banner = found({ kind: "og", type: "jpeg", width: 1200, height: 630 });

  it("the mark: square and large first; a wordmark or a banner never", () => {
    expect(pickMark([wordmark, tiny, touch, banner])).toBe(touch);
    expect(pickMark([touch, icoBig])).toBe(icoBig);
    const squareSvg = found({ type: "svg", width: 24, height: 24 });
    expect(pickMark([touch, squareSvg])).toBe(squareSvg);
    expect(pickMark([wordmark, tiny, banner])).toBeNull();
  });

  it("brand logos: the site's own logo first (SVG), then the mark, no repeats", () => {
    const pngLogo = found({ kind: "logo", source: "header", type: "png", width: 400, height: 100 });
    expect(pickBrandLogos([touch, pngLogo, wordmark, banner], 3)).toEqual([
      wordmark,
      touch,
      pngLogo,
    ]);
    expect(pickBrandLogos([touch, wordmark], 1)).toEqual([wordmark]);
    expect(pickBrandLogos([touch], 3)).toEqual([touch]);
    expect(pickBrandLogos([tiny, banner], 3)).toEqual([]);
  });
});

describe("the client's avatar (4 Dec): a big square icon, else Instagram, else the wordmark on a square", () => {
  it("a 32 px favicon is never enough on its own; 128 px squares and SVGs are", () => {
    const tiny = found({ type: "png", width: 32, height: 32 });
    const small = found({ type: "png", width: 96, height: 96 });
    const big = found({ type: "png", width: 180, height: 180 });
    const svg = found({ type: "svg", width: 24, height: 24 });
    const wide = found({ type: "png", width: 300, height: 200, kind: "logo" });
    expect(strongMarks([tiny, small, wide])).toEqual([]);
    expect(strongMarks([tiny, big, svg]).map((f) => f.width)).toEqual([24, 180]);
  });
  it("the wordmark: the site's own wide logo, SVG first", () => {
    const pngLogo = found({ type: "png", width: 400, height: 80, kind: "logo" });
    const svgLogo = found({ type: "svg", width: 200, height: 40, kind: "logo" });
    const icon = found({ type: "png", width: 400, height: 80 });
    expect(pickWordmark([pngLogo, svgLogo, icon])).toBe(svgLogo);
    expect(pickWordmark([icon])).toBeNull();
  });
  it("an SVG wordmark on a padded square of the brand's background", () => {
    const out = svgOnSquare(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 40"><path d="M0 0"/></svg>',
      "#f4f1ea",
    );
    expect(out).toContain('viewBox="-32 -112 264 264"');
    expect(out).toContain('<rect x="-32" y="-112" width="264" height="264" fill="#F4F1EA"/>');
    expect(out).toContain("<path");
    expect(squareBg("red")).toBe("#FFFFFF");
  });
});

describe("the wordmark square's colour (4 Dec): never white on white", () => {
  it("reads the colours an SVG draws with", () => {
    expect(svgInkColors('<svg><path fill="#fff"/><path style="fill: #2B2420"/></svg>')).toEqual([
      "#FFFFFF",
      "#2B2420",
    ]);
    expect(svgInkColors("<svg><path d='M0 0'/></svg>")).toEqual(["#000000"]);
  });
  it("keeps the brand background when the wordmark shows; else text colour, white or ink", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 0);
    // A dark wordmark on cream: the cream stays.
    expect(squareColor(["#2B2420"], "#F4F1EA", "#2B2420")).toBe("#F4F1EA");
    // A white wordmark on white: the brand's text colour instead.
    expect(squareColor(["#FFFFFF"], "#FFFFFF", "#1A3C34")).toBe("#1A3C34");
    // No text colour: ink.
    expect(squareColor(["#FFFFFF"], "#FFFFFF", null)).toBe("#0B0B0C");
    // A dark wordmark on a dark brand background with a dark text colour: white.
    expect(squareColor(["#111111"], "#222222", "#000000")).toBe("#FFFFFF");
  });
});
