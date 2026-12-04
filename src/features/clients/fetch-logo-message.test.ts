import { describe, expect, it } from "vitest";
import { fetchLogoMessage } from "./clients-api";

describe("fetchLogoMessage (logo fix 2)", () => {
  it("names a mark taken from the kept Instagram picture", () => {
    expect(
      fetchLogoMessage({ status: "ok", mark: true, from: "instagram", logos: 0, credits: 0 }),
    ).toEqual({ title: "Found their logo", detail: "Mark from their Instagram picture" });
  });
  it("shows the credit a Firecrawl try used", () => {
    expect(
      fetchLogoMessage({ status: "ok", mark: true, from: "firecrawl", logos: 2, credits: 1 }),
    ).toEqual({
      title: "Found their logo",
      detail: "Mark updated · 2 logos added · 1 credit used",
    });
  });
  it("offers Firecrawl with its cost when nothing free worked", () => {
    const m = fetchLogoMessage({
      status: "not_found",
      mark: false,
      logos: 0,
      canScrape: true,
      scrapeCredits: 1,
    });
    expect(m.title).toBe("Couldn’t find a logo for free");
    expect(m.detail).toContain("~1 credit");
  });
  it("after a paid try that found nothing: upload instead", () => {
    expect(fetchLogoMessage({ status: "not_found", mark: false, logos: 0, credits: 1 })).toEqual({
      title: "Couldn’t find a logo on their website",
      detail: "Upload one instead. · 1 credit used",
    });
  });
  it("no big icon and no Instagram picture: their wordmark on a square (4 Dec)", () => {
    expect(
      fetchLogoMessage({ status: "ok", mark: true, from: "wordmark", logos: 0, credits: 0 }),
    ).toEqual({ title: "Found their logo", detail: "Mark: their wordmark on a square" });
  });
});
