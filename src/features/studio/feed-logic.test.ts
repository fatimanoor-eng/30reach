import { describe, expect, it } from "vitest";
import { snapshotBrand } from "./visual-spec";
import { feedKind, feedLine } from "./feed-logic";

const brand = snapshotBrand({
  name: "Acme",
  palette: [
    { role: "text", hex: "#111111" },
    { role: "bg", hex: "#FFFFFF" },
    { role: "primary", hex: "#2F6FDE" },
  ],
  fonts: { heading: { family: "Inter", weight: 600 }, body: { family: "Inter", weight: 400 } },
});
const look = (key: string, name: string, palette: string[]) => ({
  key,
  name,
  palette,
  colours: "",
  style: "",
});

describe("feedLine", () => {
  const brands = [
    look("client", "Acme", ["#111111"]),
    look("c1", "Hims", ["#F4F1EA", "#E0533D"]),
    look("c2", "Ro", ["#FFFFFF", "#C9D6E8"]),
    look("c3", "Found", ["#2F6FDE"]),
  ];
  it("a dark post next to light competitors stands out", () => {
    expect(feedLine({ brand, style: "dark" }, brands.slice(0, 3))).toBe(
      "Next to Hims and Ro in the same feed: stands out (black)",
    );
  });
  it("names who it blends in with", () => {
    expect(feedLine({ brand, style: "light" }, brands)).toBe(
      "Next to Hims and Ro in the same feed: blends in with Ro (white)",
    );
  });
  it("is left out without a competitor look", () => {
    expect(feedLine({ brand, style: "dark" }, null)).toBeNull();
    expect(feedLine({ brand, style: "dark" }, [brands[0]])).toBeNull();
  });
});

describe("feedKind", () => {
  it("picks the feed from the format, then the platform", () => {
    expect(feedKind("instagram", "story")).toBe("story");
    expect(feedKind("instagram", "carousel")).toBe("instagram");
    expect(feedKind("tiktok", "cover")).toBe("tiktok");
    expect(feedKind("linkedin", "document")).toBe("text-first");
    expect(feedKind("x", "post")).toBe("text-first");
    expect(feedKind(null, "post")).toBe("instagram");
  });
});
