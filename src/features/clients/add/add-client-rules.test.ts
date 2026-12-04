import { describe, expect, it } from "vitest";
import { parseHandle } from "../../competitors/competitor-rules";
import {
  checklistRows,
  competitorMeta,
  competitorRowsForCreate,
  type ParseAccount,
  platformRowsForCreate,
  noAccountsFound,
  reviewDefaults,
  scanStep,
  reviewErrors,
  type SiteScan,
  type Suggestion,
  summaryLine,
  welcomeDetail,
} from "./add-client-rules";

const parse: ParseAccount = (p, v) => {
  const r = parseHandle(p, v);
  return r.kind === "ok"
    ? { value: r.handle }
    : { value: null, error: r.kind === "invalid" ? r.message : undefined };
};

const scan: SiteScan = {
  status: "ok",
  credits: 1,
  website: "https://all-the-best.co",
  name: "All The Best Co",
  description: "Luxury gift boxes and fresh flowers from a studio in Pasadena, CA.",
  country: "US",
  language: "en",
  industry: "Luxury gifting / florist",
  audience: "Gift buyers in LA",
  regulated: [],
  audienceIsKids: false,
  healthMonths: false,
  rules: [
    {
      id: "blip-1",
      rule: "Show prices clearly",
      why: "Offers must say what's off.",
      quote: "SHOP THE HOLIDAY COLLECTION NOW!",
    },
  ],
  queries: ["luxury gift boxes Los Angeles"],
  scope: "local",
  color: "#C8493F",
  logoPath: "scans/abc.png",
  logoUrl: "https://signed/abc.png",
  accounts: [
    { platform: "instagram", handle: "shop_allthebest", url: null },
    { platform: "facebook", handle: null, url: "https://www.facebook.com/shop.at.atb" },
  ],
};
const ig = (h: string) => ({ platform: "instagram" as const, handle: h, url: null });
const sug = (name: string, domain: string, accounts: Suggestion["accounts"]): Suggestion => ({
  name,
  website: `https://${domain}`,
  domain,
  about: "gifts",
  accounts,
  sameModel: true,
});
const suggestions = [
  sug("Carnaby & Vine", "carnabyandvine.com", [
    ig("carnabyandvine"),
    { platform: "pinterest", handle: "carnabyandvine", url: null },
  ]),
  sug("Giften Market", "giftenmarket.com", []),
  sug("Baskits", "baskits.com", [ig("baskitsinc")]),
  sug("Gourmet Gift 4U", "gourmetgift4u.com", [ig("gourmetgift4u")]),
  sug("Jacob Maarse Florist", "jacobmaarse.com", [ig("jacobmaarseflorist")]),
  sug("Pasadena Floral Design", "pasadenafloraldesign.com", [ig("pfd")]),
];

describe("scan step line (UI polish 26 Nov)", () => {
  const base = {
    website: scan.website,
    scan,
    suggestions: null,
    accountsRead: 0,
    searching: false,
  };
  it("counts the four steps", () => {
    expect(scanStep({ ...base, scan: null })).toEqual({
      n: 1,
      of: 4,
      label: "Reading the website",
    });
    expect(scanStep(base).n).toBe(2);
    expect(scanStep({ ...base, searching: true })).toEqual({
      n: 3,
      of: 4,
      label: "Finding competitors",
    });
    expect(scanStep({ ...base, suggestions }).label).toBe("Reading their social accounts");
    expect(scanStep({ ...base, suggestions, finished: true }).label).toBe("Opening Review");
  });
});

describe("15c checklist", () => {
  it("before the page is read", () => {
    const rows = checklistRows({
      website: "https://all-the-best.co",
      scan: null,
      suggestions: null,
      accountsRead: 0,
      searching: false,
    });
    expect(rows.map((r) => [r.label, r.meta, r.state])).toEqual([
      ["Reading all-the-best.co", "", "active"],
      ["Content profile", "Next", "next"],
      ["Competitors", "Next", "next"],
      ["Competitors’ social accounts", "Next", "next"],
    ]);
  });
  it("like the frame: found, not on their site, searching, then accounts n of m", () => {
    const searching = checklistRows({
      website: scan.website,
      scan,
      suggestions: null,
      accountsRead: 0,
      searching: true,
    });
    expect(searching.map((r) => [r.label, r.meta, r.state])).toEqual([
      ["Name · All The Best Co", "Found", "done"],
      ["Logo and brand colour", "Found", "done"],
      ["Instagram · @shop_allthebest", "Found", "done"],
      ["Facebook · shop.at.atb", "Found", "done"],
      ["TikTok, LinkedIn, X, YouTube", "Not on their site", "muted"],
      ["Content profile · Luxury gifting / florist, US", "Done", "done"],
      ["Competitors · searching “luxury gift boxes Los Angeles”", "Searching", "active"],
      ["Competitors’ social accounts", "Next", "next"],
    ]);
    const reading = checklistRows(
      { website: scan.website, scan, suggestions, accountsRead: 3, searching: false },
      { short: true },
    );
    expect(reading.slice(-2).map((r) => [r.label, r.meta, r.state])).toEqual([
      ["Competitors", "6 found", "done"],
      ["Their social accounts", "3 of 6", "active"],
    ]);
    expect(reading[4].meta).toBe("Not on site");
  });
});

describe("15d review defaults", () => {
  const d = reviewDefaults(scan, suggestions);
  it("site links always on; the rest team rows, off", () => {
    expect(d.platforms.map((p) => [p.platform, p.source, p.on])).toEqual([
      ["instagram", "website", true],
      ["facebook", "website", true],
      ["tiktok", "team", false],
      ["linkedin", "team", false],
      ["x", "team", false],
      ["youtube", "team", false], // Slice 18
    ]);
  });
  it("pre-ticks the top 4 closest rivals that have an account (audit 1 Dec)", () => {
    expect(d.competitors.filter((c) => c.ticked).map((c) => c.name)).toEqual([
      "Carnaby & Vine",
      // Giften Market: no links on its site, so unticked, with "No accounts found · add"
      "Baskits",
      "Gourmet Gift 4U",
      "Jacob Maarse Florist",
    ]);
    expect(d.competitors[1]).toMatchObject({ name: "Giften Market", ticked: false });
    expect(summaryLine(d)).toBe("4 competitors · 2 platforms · first pull is next");
    expect(summaryLine(d, { short: true })).toBe("4 competitors · 2 platforms");
    // Discovery 2.0: "no accounts found · add" is its own part of the row, not the meta line.
    expect(competitorMeta(d.competitors[1])).toBe("giftenmarket.com · gifts");
    expect(noAccountsFound(d.competitors[1])).toBe(true);
    expect(noAccountsFound(d.competitors[0])).toBe(false);
    expect(competitorMeta(d.competitors[0])).toBe("carnabyandvine.com · gifts");
  });
});

describe("relevance: pre-tick only the same business model (26 Nov)", () => {
  // The Krazy Coupon Lady: grocery chains that offer coupons came first and were pre-ticked.
  const row = (name: string, domain: string, sameModel: boolean | undefined): Suggestion => ({
    name,
    website: `https://${domain}`,
    domain,
    about: "",
    accounts: [ig(domain.split(".")[0])],
    ...(sameModel !== undefined ? { sameModel } : {}),
  });
  const d = reviewDefaults(scan, [
    row("Food4Less", "food4less.com", false),
    row("Kroger", "kroger.com", false),
    row("RetailMeNot", "retailmenot.com", true),
    row("Hip2Save", "hip2save.com", true),
    row("Unknown Deals", "unknowndeals.com", undefined),
    row("Coupons.com", "coupons.com", true),
    row("CouponMom", "couponmom.com", true),
    row("Slickdeals", "slickdeals.net", true),
  ]);
  it("ticks up to 4 confident same-model rivals; retailers and unknowns stay suggested, unticked", () => {
    expect(d.competitors.filter((c) => c.ticked).map((c) => c.name)).toEqual([
      "RetailMeNot",
      "Hip2Save",
      "Coupons.com",
      "CouponMom",
    ]);
    expect(d.competitors.find((c) => c.name === "Kroger")).toMatchObject({
      ticked: false,
      sameModel: false,
    });
    expect(d.competitors.find((c) => c.name === "Unknown Deals")?.ticked).toBe(false);
    expect(d.competitors).toHaveLength(8); // nothing dropped
  });
  it("skips same-model rivals with no accounts found, or not read yet (audit 1 Dec)", () => {
    const none = { ...row("Quiet Deals", "quietdeals.com", true), accounts: [] };
    const unread = { ...row("Later Deals", "laterdeals.com", true), accounts: null };
    const unreadable = { ...none, domain: "blocked.com", name: "Blocked", unreadable: true };
    const e = reviewDefaults(scan, [
      none,
      unread,
      unreadable,
      row("RetailMeNot", "retailmenot.com", true),
    ]);
    expect(e.competitors.filter((c) => c.ticked).map((c) => c.name)).toEqual(["RetailMeNot"]);
    expect(noAccountsFound(e.competitors[0])).toBe(true); // shown with "No accounts found · add"
  });
});

describe("Discovery 2.0 review groups", () => {
  const big: Suggestion[] = [
    {
      name: "RetailMeNot",
      website: "https://retailmenot.com",
      domain: "retailmenot.com",
      about: "Coupons",
      why: "Biggest coupon brand",
      accounts: null,
      followers: { platform: "instagram", handle: "retailmenot", count: 81_000 },
    },
  ];
  const unread: Suggestion = {
    ...suggestions[0],
    domain: "late.com",
    website: "https://late.com",
    accounts: null,
  };
  const d = reviewDefaults(scan, [...suggestions, unread], big);
  it("Big in your space comes after the rivals, unticked and not read yet", () => {
    const b = d.competitors.find((c) => c.domain === "retailmenot.com")!;
    expect(b).toMatchObject({
      group: "big",
      ticked: false,
      scanned: false,
      why: "Biggest coupon brand",
    });
    expect(d.competitors.at(-1)?.domain).toBe("retailmenot.com");
    expect(noAccountsFound(b)).toBe(false); // not read yet: no "no accounts found"
  });
  it("a rival the scan didn't read waits for a tick", () => {
    expect(d.competitors.find((c) => c.domain === "late.com")?.scanned).toBe(false);
  });
  it("ticked big brand without a site read: its Instagram from the follower snippet", () => {
    const ticked = {
      ...d,
      competitors: d.competitors.map((c) => ({ ...c, ticked: c.group === "big" })),
    };
    const rows = competitorRowsForCreate(ticked, () => ({ value: null }));
    expect(rows).toEqual([
      expect.objectContaining({
        name: "RetailMeNot",
        instagram_handle: "retailmenot",
        logo_path: null,
      }),
    ]);
  });
});

describe("Create rows", () => {
  it("platforms: website on; a team platform switched on keeps its typed account; others off", () => {
    const d = reviewDefaults(scan, suggestions);
    d.platforms = d.platforms.map((p) =>
      p.platform === "tiktok" ? { ...p, on: true, input: "@AllTheBest" } : p,
    );
    expect(platformRowsForCreate(d, parse)).toEqual([
      {
        platform: "instagram",
        state: "on",
        source: "website",
        account_handle: "shop_allthebest",
        account_url: null,
      },
      {
        platform: "facebook",
        state: "on",
        source: "website",
        account_handle: null,
        account_url: "https://www.facebook.com/shop.at.atb",
      },
      {
        platform: "tiktok",
        state: "on",
        source: "team",
        account_handle: "allthebest",
        account_url: null,
      },
      {
        platform: "linkedin",
        state: "off",
        source: "team",
        account_handle: null,
        account_url: null,
      },
      // Slice 17g: X is supported, so a site without an X link gets an off team row like the others.
      { platform: "x", state: "off", source: "team", account_handle: null, account_url: null },
      {
        platform: "youtube",
        state: "off",
        source: "team",
        account_handle: null,
        account_url: null,
      },
    ]);
  });
  it("competitors: ticked ones, found or typed accounts, no duplicate names", () => {
    const d = reviewDefaults(scan, suggestions);
    d.competitors[1] = {
      ...d.competitors[1],
      ticked: true,
      inputs: { instagram: "@giftenmarket" },
    };
    d.competitors[4] = { ...d.competitors[4], ticked: true }; // the 5th rival, ticked by hand
    d.competitors.push({ ...d.competitors[0], key: "dup" });
    const rows = competitorRowsForCreate(d, parse);
    expect(rows.map((r) => [r.name, r.initials, r.instagram_handle])).toEqual([
      ["Carnaby & Vine", "CV", "carnabyandvine"],
      ["Giften Market", "GM", "giftenmarket"],
      ["Baskits", "Ba", "baskitsinc"],
      ["Gourmet Gift 4U", "GG", "gourmetgift4u"],
      ["Jacob Maarse Florist", "JM", "jacobmaarseflorist"],
    ]);
  });
  it("blocks Create on a missing name, a bad colour or a bad typed handle", () => {
    const d = reviewDefaults(scan, suggestions);
    expect(reviewErrors(d, parse)).toEqual([]);
    d.name = " ";
    d.color = "#12";
    d.competitors[1] = {
      ...d.competitors[1],
      ticked: true,
      inputs: { instagram: "not a handle!" },
    };
    expect(reviewErrors(d, parse)).toEqual([
      "name",
      "color",
      "competitor-giftenmarket.com-instagram",
    ]);
  });
});

describe("15g welcome", () => {
  it("after Later / after Pull now", () => {
    expect(welcomeDetail(4, ["instagram", "facebook"], false)).toBe(
      "4 competitors · Instagram, Facebook. Press Refresh when you’re ready.",
    );
    expect(welcomeDetail(1, ["instagram"], true)).toBe(
      "1 competitor · Instagram. First pull is running.",
    );
  });
});
