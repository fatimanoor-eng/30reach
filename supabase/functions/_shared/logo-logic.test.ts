import { describe, expect, it } from "vitest";
import obu from "./fixtures/site-obuhealth.json";
import carnaby from "./fixtures/site-carnaby.json";
import baskits from "./fixtures/site-baskits.json";
import { fitsSquare, sizedUrl } from "./logo-logic.ts";
import { pageCandidates } from "./logo-pick.ts";

type Page = { branding?: Record<string, unknown>; metadata?: Record<string, unknown> };
const page = (f: unknown) => ((f as { data?: Page }).data ?? (f as Page)) as Page;

describe("logo candidates on the 24 Nov spike sites (logo fix: SVGs are kept now)", () => {
  it("logos first, then icons, then the usual icon paths; no duplicates", () => {
    for (const [f, url] of [
      [obu, "https://www.obuhealth.com/"],
      [carnaby, "https://carnabyandvine.com/"],
      [baskits, "https://www.baskits.com/"],
    ] as const) {
      const c = pageCandidates(page(f), url);
      expect(c.length).toBeGreaterThan(2);
      expect(new Set(c.map((x) => x.url)).size).toBe(c.length);
      const kinds = c.map((x) => x.kind);
      expect([...kinds].sort((a, b) => "lio".indexOf(a[0]) - "lio".indexOf(b[0]))).toEqual(kinds);
      expect(c.some((x) => x.url.endsWith("/apple-touch-icon.png"))).toBe(true);
    }
  });
  it("OBU: its SVG logo is now a candidate (it was skipped before)", () => {
    const c = pageCandidates(page(obu), "https://www.obuhealth.com/");
    expect(c[0].kind).toBe("logo");
    expect(c.some((x) => /\.svg(\?|$)/i.test(x.url) || x.url.startsWith("data:image/svg"))).toBe(
      true,
    );
    expect(c.some((x) => x.url.includes("Frame_450.png"))).toBe(true);
  });
});

describe("logo sizes", () => {
  it("Shopify sizes are raised; other URLs are left alone", () => {
    expect(sizedUrl("https://a.com/cdn/shop/files/x.png?crop=center&height=32&width=32")).toBe(
      "https://a.com/cdn/shop/files/x.png?crop=center&height=256&width=256",
    );
    expect(sizedUrl("https://a.com/favicon.png?width=32")).toBe(
      "https://a.com/favicon.png?width=32",
    );
  });
});

describe("fitsSquare", () => {
  it("wide wordmarks are out; square-ish logos and square icons are in", () => {
    expect(fitsSquare(702, 45, "logo")).toBe(false);
    expect(fitsSquare(200, 160, "logo")).toBe(true);
    expect(fitsSquare(180, 180, "icon")).toBe(true);
    expect(fitsSquare(32, 32, "icon")).toBe(false); // too small to scale up
    expect(fitsSquare(300, 200, "icon")).toBe(false);
  });
});
