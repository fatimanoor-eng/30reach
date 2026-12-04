import { describe, expect, it } from "vitest";
import { siteHost } from "./client-rules";
import { isSiteTaken, nameKey, namesMatch, similarClient, siteOwner } from "./site-match";

const c = (id: string, name: string, website: string | null, extra: object = {}) => ({
  id,
  name,
  website,
  is_demo: false,
  archived_at: null as string | null,
  ...extra,
});

describe("siteHost (the same cases as public.site_host in the migration's test)", () => {
  it.each([
    ["https://www.ObuHealth.com/about?x=1", "obuhealth.com"],
    ["obuhealth.com", "obuhealth.com"],
    ["  WWW.obuhealth.com/  ", "obuhealth.com"],
    ["http://shop.obuhealth.com:8080/a#b", "shop.obuhealth.com"],
    ["https://user:pw@obuhealth.com", "obuhealth.com"],
    ["obuhealth.com.", "obuhealth.com"],
    ["mailto:hi@obuhealth.com", "obuhealth.com"],
    ["ftp://obuhealth.com", null],
    ["localhost", null],
    ["not a site", null],
    ["", null],
    [null, null],
  ])("%s → %s", (input, host) => {
    expect(siteHost(input)).toBe(host);
  });
});

describe("siteOwner", () => {
  const clients = [
    c("a", "Acme Health", "https://acme.com"),
    c("o", "Old Co", "https://old.com", { archived_at: "2026-11-01" }),
    c("d", "Demo Wellness Co", "https://example.com", { is_demo: true }),
  ];
  it("finds an active client by host, however the site is typed", () => {
    expect(siteOwner(clients, "http://WWW.acme.com/shop")?.id).toBe("a");
  });
  it("finds an archived one (Restore it instead)", () => {
    expect(siteOwner(clients, "old.com")?.id).toBe("o");
  });
  it("ignores the Demo client, the client itself and bad input", () => {
    expect(siteOwner(clients, "example.com")).toBeNull();
    expect(siteOwner(clients, "acme.com", "a")).toBeNull();
    expect(siteOwner(clients, "nope")).toBeNull();
  });
  it("prefers the active client if two ever share a site", () => {
    const two = [c("x", "Old", "acme.com", { archived_at: "2026-11-01" }), ...clients];
    expect(siteOwner(two, "acme.com")?.id).toBe("a");
  });
});

describe("names", () => {
  it("tidies names", () => {
    expect(nameKey("The Acme & Sons, Inc.")).toBe("acme and sons");
    expect(nameKey("Café Ltd")).toBe("cafe");
    expect(nameKey("The Co")).toBe("co");
  });
  it.each([
    ["OBU Health", "obu-health, inc.", true],
    ["OBU Health", "OBUHealth", true],
    ["Acme & Co", "Acme and co", true],
    ["Weight Watchers", "WeightWatcher", true],
    ["Lifemd", "LifeMD", true],
    ["Hims", "Hers", false],
    ["Ro", "Roo", false],
    ["Acme Health", "Acme Wealth Partners", false],
  ])("%s ~ %s: %s", (a, b, same) => {
    expect(namesMatch(a, b)).toBe(same);
  });
});

describe("similarClient", () => {
  const clients = [
    c("a", "OBU Health", "https://obuhealth.com", { short_name: "OBU", aliases: ["Obu Clinic"] }),
    c("o", "Brightside", "https://brightside.com", { archived_at: "2026-11-01" }),
    c("d", "Demo Wellness Co", "https://example.com", { is_demo: true }),
  ];
  it("warns on the same name with a different site", () => {
    expect(similarClient("Obu Health Inc", "obu.health", clients)?.id).toBe("a");
  });
  it("matches short names and aliases, and archived clients", () => {
    expect(similarClient("OBU", "x.com", clients)?.id).toBe("a");
    expect(similarClient("OBU clinic", "x.com", clients)?.id).toBe("a");
    expect(similarClient("Bright Side", "x.com", clients)?.id).toBe("o");
  });
  it("stays quiet for the same site (already refused), the Demo client, itself or a new name", () => {
    expect(similarClient("OBU Health", "www.obuhealth.com", clients)).toBeNull();
    expect(similarClient("Demo Wellness", "x.com", clients)).toBeNull();
    expect(similarClient("OBU Health", "x.com", clients, "a")).toBeNull();
    expect(similarClient("Northwind", "x.com", clients)).toBeNull();
    expect(similarClient("  ", "x.com", clients)).toBeNull();
  });
});

describe("isSiteTaken", () => {
  it("knows the site rule from a slug clash", () => {
    expect(
      isSiteTaken({
        code: "23505",
        message: 'duplicate key value violates unique constraint "clients_site_host_key"',
      }),
    ).toBe(true);
    expect(
      isSiteTaken({
        code: "23505",
        message: 'duplicate key value violates unique constraint "clients_slug_key"',
      }),
    ).toBe(false);
    expect(isSiteTaken(null)).toBe(false);
  });
});
