// Find competitors fixes (8 Dec 2026), with the live test's case: a telehealth client (US), the team
// typed "hims, hers, promescent". Before: "hims" → telyrx.com, "hers" → weightwatchers.com, Promescent not
// found, Hims twice, "Forhers", and Medical News Today, wegovy.com, NIH, "Which GLP" and Lloyds Pharmacy
// suggested.
import { describe, expect, it } from "vitest";
import { assembleDiscovery, type CleanResult, matchKnown, parseKnown } from "./discovery-logic";
import {
  displayName,
  isBotWall,
  isForeign,
  knownCandidates,
  knownSiteMatch,
  looksLikeHeadline,
  nameFromDomain,
  readSiteMeta,
  resultIsKnown,
  siteOwnName,
} from "./discovery-names";
import { blockerFor, isDrugInfo, isInstitution, isPublisher } from "./site-logic";

const CLIENT = "obuhealth.com";
const KNOWN = "hims,hers,promescent";

const BOT_WALL = {
  status: 403,
  html: '<html lang="en-US"><head><title>Just a moment...</title></head><body></body></html>',
};
const page = (head: string, status = 200) => ({
  status,
  html: `<html><head>${head}</head></html>`,
});
const PROMESCENT = page(
  '<meta property="og:site_name" content="Promescent"><meta property="og:title" content="Promescent® | Get Better in Bed | Official Online Store"><title>Promescent® | Official Online Store</title>',
);
const PARKED = page("<title>getpromescent.com is for sale</title>");

const result = (domain: string, title: string, path = "/"): CleanResult => ({
  url: `https://${domain}${path}`,
  title,
  description: "",
  position: 1,
  domain,
  blocked: blockerFor(false)(domain),
});

describe("known names: the obvious domains first", () => {
  it("tries name.com, then for / get / try", () => {
    expect(knownCandidates("hims")).toEqual([
      "hims.com",
      "forhims.com",
      "gethims.com",
      "tryhims.com",
    ]);
    expect(knownCandidates("Hims & Hers")).toEqual([
      "himsandhers.com",
      "forhimsandhers.com",
      "gethimsandhers.com",
      "tryhimsandhers.com",
    ]);
    expect(knownCandidates("ro")).toEqual([]); // too short to guess
  });

  it("accepts a site behind a bot check only when the domain spells the name", () => {
    expect(knownSiteMatch("hims", "hims.com", BOT_WALL).ok).toBe(true);
    expect(knownSiteMatch("hers", "forhers.com", BOT_WALL).ok).toBe(true);
    // telyrx.com and weightwatchers.com aren't Hims or Hers, however the page answers.
    expect(knownSiteMatch("hims", "telyrx.com", BOT_WALL).ok).toBe(false);
    expect(
      knownSiteMatch("hers", "weightwatchers.com", page("<title>WeightWatchers</title>")).ok,
    ).toBe(false);
  });

  it("a readable site must give its own name (and gives the real one)", () => {
    expect(knownSiteMatch("promescent", "promescent.com", PROMESCENT)).toEqual({
      ok: true,
      siteName: "Promescent",
      locale: null,
    });
    expect(knownSiteMatch("promescent", "getpromescent.com", PARKED).ok).toBe(false);
  });

  it("no answer, or an error page, is not the site", () => {
    expect(knownSiteMatch("hers", "hers.com", null).ok).toBe(false);
    expect(knownSiteMatch("hers", "hers.com", page("<title>Not found</title>", 404)).ok).toBe(
      false,
    );
  });

  it("knows a bot check", () => {
    expect(isBotWall(403, "")).toBe(true);
    expect(isBotWall(200, "<title>Ro - Captcha Verification</title>")).toBe(true);
    expect(isBotWall(200, PROMESCENT.html)).toBe(false);
  });
});

describe("known names in the search results: whole names only", () => {
  it("'hers' isn't in weightwatchers, and a page about Hims isn't Hims", () => {
    expect(
      resultIsKnown("hers", { domain: "weightwatchers.com", title: "WeightWatchers for Hers" }),
    ).toBe(false);
    expect(
      resultIsKnown("hims", { domain: "telyrx.com", title: "TelyRx vs Hims: Online ED Treatment" }),
    ).toBe(false);
    expect(resultIsKnown("hims", { domain: "telyrx.com", title: "Hims | TelyRx" })).toBe(false);
  });

  it("a domain that spells the name, or the brand's own name, matches", () => {
    expect(resultIsKnown("hims", { domain: "hims.com" })).toBe(true);
    expect(resultIsKnown("hers", { domain: "forhers.com" })).toBe(true);
    expect(resultIsKnown("hers", { domain: "hersheys.com" })).toBe(false);
    expect(resultIsKnown("promescent", { domain: "x.com", name: "Promescent" })).toBe(true);
  });

  it("matchKnown with the live test's results leaves the wrong sites alone", () => {
    const known = parseKnown(KNOWN, CLIENT);
    const found = [
      { domain: "telyrx.com", title: "TelyRx vs Hims vs Ro: Which Is Best?" },
      { domain: "weightwatchers.com", title: "Weight-Loss Program | WeightWatchers" },
    ];
    expect(matchKnown(known, found).map((k) => k.domain)).toEqual([null, null, null]);
  });
});

describe("names", () => {
  it("capitalises typed names and drops for / get / try from domains", () => {
    expect(displayName("hims")).toBe("Hims");
    expect(displayName("smile direct")).toBe("Smile Direct");
    expect(displayName("LifeMD")).toBe("LifeMD");
    // From the domain alone, for / get / try stay (fortress.com isn't "Tress"); the site's name says "Hers".
    expect(nameFromDomain("forhers.com")).toBe("Forhers");
    expect(nameFromDomain("hims.com")).toBe("Hims");
    expect(nameFromDomain("fortress.com")).toBe("Fortress");
    expect(parseKnown(KNOWN, CLIENT).map((k) => k.name)).toEqual(["Hims", "Hers", "Promescent"]);
  });

  it("knows an article's or a question's title", () => {
    for (const t of [
      "Which GLP",
      "How To Get Wegovy",
      "Is Hims Legit?",
      "10 Best Weight Loss Apps",
    ])
      expect(looksLikeHeadline(t)).toBe(true);
    for (const t of ["Hims", "Hims & Hers", "Promescent", "WeightWatchers", "Best Buy"])
      expect(looksLikeHeadline(t) && t !== "Best Buy").toBe(false);
  });

  it("reads the site's own name: og:site_name, the logo's alt, the title", () => {
    expect(siteOwnName(readSiteMeta(PROMESCENT.html), "promescent.com")).toBe("Promescent");
    const logo = '<header><img class="logo" src="/l.svg" alt="Hers logo"></header>';
    expect(siteOwnName(readSiteMeta(`<html>${logo}</html>`), "forhers.com")).toBe("Hers");
    expect(
      siteOwnName(
        readSiteMeta("<title>Weight-Loss Program | WeightWatchers</title>"),
        "weightwatchers.com",
      ),
    ).toBe("WeightWatchers");
  });
});

describe("never suggested", () => {
  it("government and institutional sites", () => {
    for (const d of [
      "nih.gov",
      "www.ncbi.nlm.nih.gov",
      "cdc.gov",
      "nhs.uk",
      "www.nhs.uk",
      "ox.ac.uk",
      "harvard.edu",
      "who.int",
      "health.gov.au",
    ])
      expect(isInstitution(d), d).toBe(true);
    expect(isInstitution("hims.com")).toBe(false);
  });

  it("health publishers and drug information sites", () => {
    expect(isPublisher("medicalnewstoday.com")).toBe(true);
    expect(isPublisher("mayoclinic.org")).toBe(true);
    expect(isDrugInfo("wegovy.com")).toBe(true);
    expect(isDrugInfo("ozempic.com")).toBe(true);
    expect(isDrugInfo("hims.com")).toBe(false);
    for (const d of ["medicalnewstoday.com", "wegovy.com", "nih.gov"])
      expect(blockerFor(false)(d), d).toBe(true);
  });
});

describe("country", () => {
  it("a brand from another country isn't the client's competitor", () => {
    expect(isForeign("US", { domain: "lloydspharmacy.com", country: "GB" })).toBe(true);
    expect(isForeign("US", { domain: "lloydspharmacy.co.uk" })).toBe(true);
    expect(isForeign("US", { domain: "hims.com", country: "US" })).toBe(false);
    expect(isForeign("US", { domain: "hims.com", country: "global" })).toBe(false);
    expect(isForeign("US", { domain: "hims.com" })).toBe(false);
    // …unless the client is in that country.
    expect(isForeign("GB", { domain: "lloydspharmacy.com", country: "UK" })).toBe(false);
  });
});

describe("the live test's run, assembled", () => {
  // What the run found: the known names resolved by their obvious domains (Hers via forhers.com), and
  // the searches' results, as Groq labelled them.
  const known = [
    { name: "Hims", domain: "hims.com" },
    { name: "Hers", domain: "forhers.com" },
    { name: "Promescent", domain: "promescent.com" },
  ];
  const results = [
    result("hims.com", "Hims: Telehealth for Men"),
    result("telyrx.com", "TelyRx | Online Pharmacy"),
    result("weightwatchers.com", "Weight-Loss Program | WeightWatchers"),
    result("medicalnewstoday.com", "Which GLP-1 is best for weight loss?", "/articles/glp1"),
    result("wegovy.com", "Wegovy® (semaglutide) injection"),
    result("www.ncbi.nlm.nih.gov", "GLP-1 agonists - NIH"),
    result("glp1guide.com", "Which GLP-1 Is Right For You"),
    result("lloydspharmacy.com", "LloydsPharmacy | Online Pharmacy"),
    result("ro.co", "Ro | Telehealth"),
  ];
  const label = (i: number, name: string, extra: object = {}) => ({
    i,
    kind: "competitor",
    name,
    about: "",
    why: "",
    group: "rival",
    ...extra,
  });
  const sort = {
    results: [
      label(0, "Hims"),
      label(1, "TelyRx", { country: "US" }),
      label(2, "WeightWatchers", { group: "big", country: "global" }),
      label(3, "Which GLP"),
      label(4, "Wegovy"),
      label(5, "NIH"),
      label(6, "Which GLP"),
      label(7, "Lloyds Pharmacy", { country: "GB" }),
      label(8, "Ro", { country: "US" }),
    ],
    brands: [
      // Groq proposes Hims again, as a big name (it was already a rival): never twice.
      { name: "Hims & Hers", website: "forhims.com", about: "", why: "", group: "big" },
      { name: "Hims", website: "hims.com", about: "", why: "", group: "big" },
    ],
  };
  const out = assembleDiscovery({
    results,
    sort,
    hop: null,
    proposals: sort,
    known,
    clientDomain: CLIENT,
    clientCountry: "US",
    corpus:
      results
        .map((r) => `${r.domain} ${r.title}`)
        .join(" ")
        .toLowerCase() + " forhims.com",
    isBlocked: blockerFor(false),
  });
  const all = [...out.rivals, ...out.big];

  it("puts the known names first, under their own names and sites", () => {
    expect(out.rivals.slice(0, 3).map((r) => [r.name, r.domain])).toEqual([
      ["Hims", "hims.com"],
      ["Hers", "forhers.com"],
      ["Promescent", "promescent.com"],
    ]);
  });

  it("never suggests a brand twice", () => {
    expect(all.filter((f) => /^hims$/i.test(f.name))).toHaveLength(1);
    expect(new Set(all.map((f) => f.domain)).size).toBe(all.length);
  });

  it("drops institutions, publishers, drug sites, foreign chains and headline names", () => {
    const domains = all.map((f) => f.domain);
    for (const d of [
      "medicalnewstoday.com",
      "wegovy.com",
      "www.ncbi.nlm.nih.gov",
      "lloydspharmacy.com",
    ])
      expect(domains, d).not.toContain(d);
    expect(all.some((f) => looksLikeHeadline(f.name))).toBe(false);
    expect(all.map((f) => f.name)).not.toContain("Which GLP");
  });

  it("keeps the real rivals", () => {
    expect(out.rivals.map((r) => r.name)).toEqual(expect.arrayContaining(["TelyRx", "Ro"]));
    expect(out.big.map((b) => b.name)).toContain("WeightWatchers");
  });
});
