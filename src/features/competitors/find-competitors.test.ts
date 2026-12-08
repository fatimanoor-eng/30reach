import { describe, expect, it } from "vitest";
import {
  addLabel,
  brandKey,
  domainStem,
  hostOf,
  newSuggestions,
  overLimitNote,
  type Candidate,
  type TrackedBrand,
  siteGivenName,
} from "./find-competitors";

const s = (name: string, domain: string, accounts: Candidate["accounts"] = null): Candidate => ({
  name,
  domain,
  accounts,
});

const TRACKED: TrackedBrand[] = [
  {
    name: "Green Leaf Co",
    short_name: "GLC",
    aliases: ["Greenleaf"],
    instagram_handle: "greenleaf",
  },
  { name: "Bloom & Root", tiktok_handle: "bloomroot.official" },
  { name: "Nova", linkedin_url: "https://www.linkedin.com/company/nova-labs/" },
  { name: "Harbor", facebook_url: "https://www.facebook.com/harborgifts" },
];

const names = (list: Candidate[]) => list.map((c) => c.name);

describe("brandKey / hostOf / domainStem", () => {
  it("compares names without case, accents or punctuation", () => {
    expect(brandKey("Bloom & Root")).toBe("bloomandroot");
    expect(brandKey("  Café ZOË ")).toBe("cafezoe");
    expect(brandKey(null)).toBe("");
  });
  it("reads a host from a website", () => {
    expect(hostOf("https://www.Example.co.uk/shop?x=1")).toBe("example.co.uk");
    expect(hostOf("example.com")).toBe("example.com");
    expect(hostOf("")).toBe("");
  });
  it("finds a domain's own name", () => {
    expect(domainStem("example.com")).toBe("example");
    expect(domainStem("shop.example.com")).toBe("example");
    expect(domainStem("example.co.uk")).toBe("example");
    expect(domainStem("example.com.au")).toBe("example");
  });
});

describe("newSuggestions (only brands not added yet)", () => {
  it("keeps brands that aren't tracked", () => {
    const out = newSuggestions([s("Sunny Days", "sunnydays.com")], TRACKED);
    expect(names(out)).toEqual(["Sunny Days"]);
  });

  it("hides a brand tracked under the same name, any case or punctuation", () => {
    const out = newSuggestions(
      [s("GREEN LEAF CO.", "glc-shop.com"), s("Bloom and Root", "bloom-n-root.com")],
      TRACKED,
    );
    expect(out).toEqual([]);
  });

  it("hides a brand tracked under its short name or an alias", () => {
    expect(newSuggestions([s("GLC", "glc.example")], TRACKED)).toEqual([]);
    expect(newSuggestions([s("GreenLeaf", "other.example")], TRACKED)).toEqual([]);
    expect(
      newSuggestions([{ ...s("Green Leaf Company", "x.example"), shortName: "glc" }], TRACKED),
    ).toEqual([]);
  });

  it("hides a brand whose website is named like a tracked brand or handle", () => {
    // greenleaf (Instagram handle and alias) ↔ greenleaf.com; Nova ↔ nova.io
    expect(newSuggestions([s("Green Leaf Gifts", "www.greenleaf.com")], TRACKED)).toEqual([]);
    expect(newSuggestions([s("Nova Health", "nova.io")], TRACKED)).toEqual([]);
  });

  it("hides a brand whose site links an account already tracked (handles and pages)", () => {
    const out = newSuggestions(
      [
        s("BR Official", "br-official.com", [
          { platform: "tiktok", handle: "BloomRoot.Official", url: null },
        ]),
        s("Nova Labs Inc", "novalabs.example", [
          { platform: "linkedin", handle: null, url: "linkedin.com/company/nova-labs" },
        ]),
        s("Harbor Gifts", "harbor-gifts.example", [
          { platform: "facebook", handle: null, url: "https://m.facebook.com/HarborGifts/" },
        ]),
        s("Other", "other.example", [{ platform: "instagram", handle: "someoneelse", url: null }]),
      ],
      TRACKED,
    );
    expect(names(out)).toEqual(["Other"]);
  });

  it("a handle only matches on the same platform", () => {
    const out = newSuggestions(
      [s("Leafy", "leafy.example", [{ platform: "tiktok", handle: "greenleaf_tt", url: null }])],
      TRACKED,
    );
    expect(names(out)).toEqual(["Leafy"]);
  });

  it("never suggests the client itself (name, website or its own accounts)", () => {
    const self = {
      name: "Acme Wellness",
      short_name: "Acme",
      website: "https://www.acmewellness.com",
      accounts: [{ platform: "instagram" as const, handle: "acme.well", url: null }],
    };
    const out = newSuggestions(
      [
        s("ACME", "acme-shop.example"),
        s("Acme Store", "acmewellness.com"),
        s("Insta twin", "twin.example", [
          { platform: "instagram", handle: "acme.well", url: null },
        ]),
        s("Keep me", "keep.example"),
      ],
      [],
      self,
    );
    expect(names(out)).toEqual(["Keep me"]);
  });

  it("very short names and stems don't hide unrelated brands", () => {
    const out = newSuggestions([s("Co", "co.example"), s("Ab", "ab.com")], [{ name: "A" }]);
    expect(names(out)).toEqual(["Co", "Ab"]);
  });

  it("keeps the extra fields of the items it returns", () => {
    const list = [{ ...s("Sunny Days", "sunnydays.com"), ticked: true }];
    expect(newSuggestions(list, TRACKED)[0].ticked).toBe(true);
  });
});

describe("labels", () => {
  it("names the add button by how many are ticked", () => {
    expect(addLabel(0)).toBe("Add competitors");
    expect(addLabel(1)).toBe("Add 1 competitor");
    expect(addLabel(3)).toBe("Add 3 competitors");
  });
  it("notes when the ticked ones go past 8 brands", () => {
    expect(overLimitNote(6, 2)).toBeNull();
    expect(overLimitNote(7, 2)).toBe(
      "That makes 9 brands. Each one adds to every pull’s credit cost.",
    );
    expect(overLimitNote(12, 0)).toBeNull();
  });
});

describe("siteGivenName (fix 8 Dec: the site's own name)", () => {
  it("takes the site's name when the domain spells it", () => {
    expect(siteGivenName("Forhers", "Hers", "forhers.com")).toBe("Hers");
    expect(siteGivenName("hims", "Hims", "hims.com")).toBe("Hims");
    expect(siteGivenName("Promescent", "Promescent®", "promescent.com")).toBe("Promescent");
  });
  it("keeps what we had for a headline, a long title or another brand's name", () => {
    expect(siteGivenName("Glp1guide", "Which GLP-1 Is Right For You?", "glp1guide.com")).toBe(
      "Glp1guide",
    );
    expect(siteGivenName("Hims", "TelyRx", "hims.com")).toBe("Hims");
    expect(siteGivenName("Hims", "", "hims.com")).toBe("Hims");
    expect(siteGivenName("Hims", null, "hims.com")).toBe("Hims");
  });
});
