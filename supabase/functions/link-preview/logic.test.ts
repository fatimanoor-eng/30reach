import { describe, expect, it } from "vitest";
import { blockedHost, decodeEntities, parseCard, parseRequest } from "./logic.ts";

describe("which links may be fetched", () => {
  it("takes public http(s) addresses", () => {
    expect("url" in parseRequest({ url: "https://www.obuhealth.com/glp1?x=1" })).toBe(true);
    expect("url" in parseRequest({ url: "http://example.com" })).toBe(true);
  });
  it("refuses everything else", () => {
    for (const url of [
      "",
      "not a url",
      "ftp://example.com",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "http://localhost:3000",
      "http://127.0.0.1",
      "http://10.0.0.5",
      "http://172.20.1.1",
      "http://192.168.1.1",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/",
      "http://[fd00::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://metadata.google.internal",
      "http://printer.local",
      "http://intranet/",
      "https://user:pass@example.com",
      "https://example.com:8443/",
      `https://example.com/${"a".repeat(2100)}`,
    ])
      expect(parseRequest({ url }), url).toEqual({ error: "bad_url" });
    expect(parseRequest({})).toEqual({ error: "bad_url" });
    expect(parseRequest({ url: 42 })).toEqual({ error: "bad_url" });
  });
  it("knows public from private names", () => {
    expect(blockedHost("obuhealth.com")).toBe(false);
    expect(blockedHost("8.8.8.8")).toBe(false);
    expect(blockedHost("100.64.0.1")).toBe(true);
    expect(blockedHost("0.0.0.0")).toBe(true);
  });
});

describe("the card from a page", () => {
  const base = new URL("https://www.obuhealth.com/blog/glp1");
  it("reads og:title and og:image (made absolute)", () => {
    const html = `<html><head><title>Fallback</title>
      <meta property="og:title" content="Hunger was never the problem &amp; here&#39;s why">
      <meta content="/img/card.jpg" property="og:image" /></head><body>…</body></html>`;
    expect(parseCard(html, base)).toEqual({
      title: "Hunger was never the problem & here's why",
      image: "https://www.obuhealth.com/img/card.jpg",
    });
  });
  it("falls back to twitter tags and <title>", () => {
    expect(
      parseCard(
        `<title>
          OBU   Health </title><meta name="twitter:image" content="https://cdn.example.com/a.png">`,
        base,
      ),
    ).toEqual({ title: "OBU Health", image: "https://cdn.example.com/a.png" });
  });
  it("drops images that aren't on the public web", () => {
    expect(
      parseCard(`<meta property="og:image" content="http://127.0.0.1/x.png">`, base).image,
    ).toBe(null);
    expect(
      parseCard(`<meta property="og:image" content="data:image/png;base64,AAA">`, base).image,
    ).toBe(null);
  });
  it("is empty when the page has nothing", () => {
    expect(parseCard("<html><body>hi</body></html>", base)).toEqual({ title: null, image: null });
  });
  it("decodes entities", () => {
    expect(decodeEntities("a &lt;b&gt; &#x1F600; &unknown;")).toBe("a <b> 😀 &unknown;");
  });
});
