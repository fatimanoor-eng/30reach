import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isFontFile, PdfExportError, svgSize } from "./pdf-assets";

const file = (...p: string[]) =>
  new Uint8Array(readFileSync([__dirname, "..", "..", "..", "..", ...p].join("/")));

describe("PDF fonts", () => {
  it("knows a font from the page the host sends for a missing file", () => {
    expect(isFontFile(file("public", "fonts", "pdf", "BDOGrotesk-Regular.ttf"))).toBe(true);
    expect(isFontFile(file("public", "fonts", "pdf", "DepartureMono-Regular.ttf"))).toBe(true);
    expect(isFontFile(new TextEncoder().encode("<!doctype html><html>"))).toBe(false);
    expect(isFontFile(new Uint8Array())).toBe(false);
  });
});

describe("SVG logo size", () => {
  it("reads width and height, else the viewBox", () => {
    expect(svgSize('<svg width="120" height="40px">')).toEqual({ w: 120, h: 40 });
    expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 48">')).toEqual({
      w: 240,
      h: 48,
    });
    expect(svgSize('<svg width="480" viewBox="0,0,240,48">')).toEqual({ w: 480, h: 96 });
    expect(svgSize('<svg width="100%" height="100%" viewBox="0 0 30 10">')).toEqual({
      w: 30,
      h: 10,
    });
  });

  it("gives up on an SVG with no size at all", () => {
    expect(svgSize("<svg><path d='M0 0'/></svg>")).toBeNull();
    expect(svgSize("not an svg")).toBeNull();
  });
});

describe("PDF errors", () => {
  it("name the step and keep the real error", () => {
    const cause = new TypeError("Failed to fetch dynamically imported module");
    const err = new PdfExportError("code", cause);
    expect(err.step).toBe("code");
    expect(err.cause).toBe(cause);
    expect(err.message).toContain("Failed to fetch dynamically imported module");
  });
});
