import { describe, expect, it } from "vitest";
import {
  assembleDiscovery,
  corpusOf,
  genericWordsFor,
  hopDomains,
  listPageCandidates,
  namedInResults,
  proposalChecks,
  resultsForLog,
} from "./discovery-logic.ts";
import {
  baseDomain,
  blockerFor,
  cleanResults,
  isClientDomain,
  isNotCompetitor,
  isRetailClient,
  listicleBrands,
  type SearchResult,
} from "./site-logic.ts";

/*
 * Audit 1 Dec 2026 (Batch 2): the Duolingo run that found nothing, and the noise seen in simulated runs
 * for an app, a drink brand and a local dentist. Search results are shaped like the real ones; Groq's
 * answers are fixed here.
 */
const r = (url: string, title: string, description = ""): SearchResult => ({
  url,
  title,
  description,
  position: 0,
});

describe("the client's own sites are never a rival", () => {
  it("subdomains and the same name on another country ending", () => {
    expect(baseDomain("schools.duolingo.com")).toBe("duolingo.com");
    expect(baseDomain("shop.oatly.co.uk")).toBe("oatly.co.uk");
    expect(isClientDomain("blog.duolingo.com", "duolingo.com")).toBe(true);
    expect(isClientDomain("duolingo.cn", "duolingo.com")).toBe(true);
    expect(isClientDomain("oatly.co.uk", "us.oatly.com")).toBe(true);
    expect(isClientDomain("babbel.com", "duolingo.com")).toBe(false);
    expect(isClientDomain("oatside.com", "oatly.com")).toBe(false);
    // Short stems don't count as the same brand on another ending.
    expect(isClientDomain("ro.com", "ro.co")).toBe(false);
    expect(isClientDomain("anything.com", null)).toBe(false);
  });
  it("cleanResults, list pages and the hop all skip them", () => {
    const clean = cleanResults(
      [r("https://blog.duolingo.com/x", "Duolingo blog"), r("https://www.babbel.com/", "Babbel")],
      "duolingo.com",
    );
    expect(clean.map((c) => c.domain)).toEqual(["babbel.com"]);
    expect(
      listicleBrands(
        { brands: [{ name: "Duolingo ABC", website: "abc.duolingo.com", about: "" }] },
        new Set(),
        "duolingo.com",
      ),
    ).toEqual([]);
    const hop = cleanResults(
      [
        r(
          "https://www.semrush.com/website/babbel.com/competitors/",
          "x",
          "schools.duolingo.com, busuu.com",
        ),
      ],
      null,
    );
    expect(hopDomains(hop, new Set(), isNotCompetitor, "duolingo.com")).toEqual(["busuu.com"]);
  });
});

describe("noise sites are never a rival", () => {
  it("review / comparison sites, app stores and download sites (an app client)", () => {
    for (const d of [
      "g2.com",
      "capterra.com",
      "alternativeto.net",
      "producthunt.com",
      "apkpure.com",
      "en.softonic.com",
      "apps.apple.com",
      "play.google.com",
      "semrush.com",
    ])
      expect(isNotCompetitor(d), d).toBe(true);
  });
  it("local directories (a dentist)", () => {
    for (const d of ["nhs.uk", "yell.com", "doctify.com", "threebestrated.co.uk", "zocdoc.com"])
      expect(isNotCompetitor(d), d).toBe(true);
    expect(isNotCompetitor("leedsdentalcare.co.uk")).toBe(false);
  });
  it("grocers sell a drink brand; they're only rivals of a shop", () => {
    const drinks = blockerFor(isRetailClient("Plant-based drinks"));
    for (const d of ["instacart.com", "wholefoodsmarket.com", "tesco.com", "sainsburys.co.uk"])
      expect(drinks(d), d).toBe(true);
    expect(drinks("oatside.com")).toBe(false);
    const grocer = blockerFor(isRetailClient("Online grocery delivery"));
    expect(grocer("ocado.com")).toBe(false);
    expect(grocer("g2.com")).toBe(true);
    // The old blocklist alone (smart add by hand) still lets a person add a grocer by name.
    expect(isNotCompetitor("tesco.com")).toBe(false);
  });
});

describe("stricter name matching", () => {
  const generic = genericWordsFor(["Dental clinic", "Family dentist in Leeds", "dentist Leeds"]);
  const corpus = corpusOf([
    r(
      "https://www.bupa.co.uk/dental/leeds",
      "Bupa Dental Care Leeds",
      "Book at Bupa Dental Care Leeds",
    ),
    r("https://www.smileleeds.co.uk", "Smile Leeds", "Smile Leeds dental practice"),
  ]);
  it("a name made only of category and place words needs its domain", () => {
    expect(
      namedInResults(
        { name: "Dental Care Leeds", domain: "dentalcareleeds.co.uk" },
        corpus,
        generic,
      ),
    ).toBe(false);
    expect(
      namedInResults({ name: "Smile Leeds", domain: "smileleeds.co.uk" }, corpus, generic),
    ).toBe(true); // by its domain
  });
  it("a distinctive name still passes on its own", () => {
    const apps = genericWordsFor(["Language learning app"]);
    const text = corpusOf([
      r("https://example.org/best", "Best apps", "Babbel and Busuu compared"),
    ]);
    expect(namedInResults({ name: "Babbel", domain: "babbel.com" }, text, apps)).toBe(true);
    expect(namedInResults({ name: "Busuu", domain: null }, text, apps)).toBe(true);
  });
});

describe("the Duolingo run: list pages and the client's alternatives", () => {
  const CLIENT = "duolingo.com";
  // Mostly the client itself, app stores and list articles whose snippets name no brands.
  const raw = [
    r("https://www.duolingo.com/", "Duolingo - The world's best way to learn a language"),
    r("https://blog.duolingo.com/how-we-teach", "How Duolingo teaches"),
    r("https://apps.apple.com/us/app/duolingo/id570060128", "Duolingo on the App Store"),
    r(
      "https://play.google.com/store/apps/details?id=com.duolingo",
      "Duolingo - Apps on Google Play",
    ),
    r(
      "https://www.pcmag.com/picks/the-best-language-learning-software",
      "The Best Language Learning Apps for 2026",
      "We tested the top apps.",
    ),
    r(
      "https://www.nytimes.com/wirecutter/reviews/best-language-app/",
      "The Best Language-Learning Apps",
      "After 80 hours of testing…",
    ),
    r("https://www.reddit.com/r/languagelearning/", "Best app? : r/languagelearning"),
  ];
  const results = cleanResults(raw, CLIENT);
  const sort = {
    results: results.map((x, i) => ({
      i,
      kind: /pcmag|nytimes/.test(x.domain)
        ? "listicle"
        : x.domain === "reddit.com"
          ? "forum"
          : "other",
    })),
    brands: [
      {
        name: "Babbel",
        website: "babbel.com",
        about: "Language courses",
        why: "",
        group: "rival",
        same_model: true,
      },
      {
        name: "Busuu",
        website: "busuu.com",
        about: "Language app",
        why: "",
        group: "rival",
        same_model: true,
      },
      {
        name: "Memrise",
        website: "memrise.com",
        about: "Language app",
        why: "",
        group: "rival",
        same_model: true,
      },
    ],
  };
  const generic = genericWordsFor(["Language learning app", "Learn languages for free"]);
  const assemble = (extra: string[] = []) =>
    assembleDiscovery({
      results,
      sort,
      hop: null,
      proposals: sort,
      clientDomain: CLIENT,
      corpus: corpusOf(raw, extra),
      isBlocked: blockerFor(false),
      generic,
    });

  it("before: nothing (the client's pages are out, the lists name no brands)", () => {
    expect(results.map((x) => x.domain)).not.toContain("blog.duolingo.com");
    expect(assemble().rivals).toEqual([]);
    expect(proposalChecks(sort, corpusOf(raw), generic).map((p) => p.kept)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("the “Duolingo alternatives” snippets confirm Groq's proposals", () => {
    const hopRaw = [
      r(
        "https://alternativeto.net/software/duolingo/",
        "Duolingo Alternatives: Top 10",
        "Babbel, Busuu and Memrise are the most popular alternatives",
      ),
    ];
    const rivals = assemble([corpusOf(hopRaw)]).rivals.map((x) => x.name);
    expect(rivals).toEqual(["Babbel", "Busuu", "Memrise"]);
  });

  it("list pages: Groq's listicles first, then the hop's list-like results; never forums or the client", () => {
    const hopResults = cleanResults(
      [
        r("https://alternativeto.net/software/duolingo/", "Duolingo Alternatives: Top 10"),
        r("https://www.babbel.com/", "Babbel"),
      ],
      CLIENT,
    );
    const pages = listPageCandidates({ results, sort, hopResults, clientDomain: CLIENT });
    expect(pages.map((p) => p.domain)).toEqual(["pcmag.com", "nytimes.com", "alternativeto.net"]);
  });

  it("a page that was read confirms a proposal even when Groq's list of it fails", () => {
    const page = "our picks: babbel, busuu (best for speaking) and memrise.";
    expect(assemble([page]).rivals.map((x) => x.domain)).toEqual([
      "babbel.com",
      "busuu.com",
      "memrise.com",
    ]);
  });

  it("the run record keeps results small, with Groq's kinds", () => {
    const log = resultsForLog(results, sort);
    expect(log[0]).toMatchObject({ domain: "apps.apple.com", kind: "other", blocked: true });
    expect(log.find((x) => x.domain === "pcmag.com")?.kind).toBe("listicle");
  });
});
