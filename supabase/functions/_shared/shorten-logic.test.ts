import { describe, expect, it } from "vitest";
import { parseShortenInput, validateShortened } from "./shorten-logic";

const ID = "00000000-0000-4000-8000-000000000001";

describe("parseShortenInput", () => {
  it("accepts lines with a limit, clamped to the line's length", () => {
    expect(
      parseShortenInput({
        clientId: ID,
        lines: [{ text: "  Myth vs fact:  a shortcut ", max: 99 }],
      }),
    ).toEqual({ clientId: ID, lines: [{ text: "Myth vs fact: a shortcut", max: 24 }] });
  });
  it("refuses a bad client, no lines, too many, empty text or a tiny limit", () => {
    expect(parseShortenInput({ clientId: "x", lines: [{ text: "a", max: 10 }] })).toEqual({
      error: "bad_client",
    });
    expect(parseShortenInput({ clientId: ID, lines: [] })).toEqual({ error: "bad_request" });
    expect(
      parseShortenInput({ clientId: ID, lines: Array(13).fill({ text: "a long line", max: 9 }) }),
    ).toEqual({ error: "bad_request" });
    expect(parseShortenInput({ clientId: ID, lines: [{ text: "  ", max: 10 }] })).toEqual({
      error: "bad_request",
    });
    expect(parseShortenInput({ clientId: ID, lines: [{ text: "a line", max: 3 }] })).toEqual({
      error: "bad_request",
    });
  });
});

describe("validateShortened", () => {
  const lines = [
    { text: "Myth vs fact: GLP-1 is a shortcut to losing weight", max: 30 },
    { text: "Five small habits that add up over a month", max: 25 },
  ];
  it("keeps short, clean answers and strips quotes and emoji", () => {
    expect(
      validateShortened(
        { lines: ["“Myth: GLP-1 is a shortcut”", "Small habits add up 🙂"] },
        lines,
      ),
    ).toEqual(["Myth: GLP-1 is a shortcut", "Small habits add up"]);
  });
  it("drops an answer that is too long, not shorter, or adds a health red flag", () => {
    expect(
      validateShortened(
        { lines: ["Myth vs fact: GLP-1 is a shortcut to losing weight", "Lose 10 lbs in 2 weeks"] },
        lines,
      ),
    ).toBeNull();
    expect(validateShortened({ lines: ["A".repeat(40), "Small habits add up"] }, lines)).toEqual([
      null,
      "Small habits add up",
    ]);
  });
  it("is null for a broken answer", () => {
    expect(validateShortened({ nope: 1 }, lines)).toBeNull();
    expect(validateShortened(null, lines)).toBeNull();
  });
});
