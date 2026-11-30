import { describe, expect, it } from "vitest";
import {
  insertMention,
  matchPeople,
  mentionables,
  mentionedIds,
  mentionParts,
  mentionQuery,
} from "./mentions";

const people = [
  { id: "me", full_name: "Fatima Noor", email: "fatima@x.com" },
  { id: "r1", full_name: "Ryan Lee", email: "ryan@x.com" },
  { id: "r2", full_name: "Ryan Park", email: "rpark@x.com" },
  { id: "h", full_name: "Hamza Ali", email: "hamza@x.com" },
  { id: "gone", full_name: "Old Person", email: "old@x.com", disabled_at: "2026-11-01" },
  { id: "s", full_name: null, email: "sherry@x.com" },
];

describe("who can be mentioned", () => {
  const list = mentionables(people, "me");
  it("active people other than you, first names unless two share one", () => {
    expect(list.map((p) => p.label)).toEqual(["Hamza", "Ryan Lee", "Ryan Park", "sherry"]);
  });
  it("matches by first name, any name word or email", () => {
    expect(matchPeople(list, "ry").map((p) => p.id)).toEqual(["r1", "r2"]);
    expect(matchPeople(list, "park").map((p) => p.id)).toEqual(["r2"]);
    expect(matchPeople(list, "she").map((p) => p.id)).toEqual(["s"]);
    expect(matchPeople(list, "").length).toBe(4);
  });
});

describe("typing a mention", () => {
  it("finds the @query at the caret", () => {
    expect(mentionQuery("Looks good @Ry", 14)).toEqual({ start: 11, query: "Ry" });
    expect(mentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionQuery("mail me@x.com", 13)).toBeNull(); // not after a space
    expect(mentionQuery("@Ryan\nok", 8)).toBeNull();
    expect(mentionQuery("hi @Ryan ", 9)).toBeNull(); // after a pick: closed
    expect(mentionQuery("hi @Ryan L", 10)).toEqual({ start: 3, query: "Ryan L" });
  });
  it("inserts the label and moves the caret after it", () => {
    expect(insertMention("Looks good @Ry", 11, 14, "Ryan Lee")).toEqual({
      text: "Looks good @Ryan Lee ",
      caret: 21,
    });
    expect(insertMention("Hi @h there", 3, 5, "Hamza")).toEqual({
      text: "Hi @Hamza there",
      caret: 10,
    });
  });
  it("only picks still in the text are sent", () => {
    const picked = [
      { id: "r1", label: "Ryan Lee" },
      { id: "h", label: "Hamza" },
    ];
    expect(mentionedIds("cc @Ryan Lee and @Hamza.", picked)).toEqual(["r1", "h"]);
    expect(mentionedIds("cc @Ryan Lee", picked)).toEqual(["r1"]);
    expect(mentionedIds("cc @Hamzas", picked)).toEqual([]);
  });
});

describe("showing mentions", () => {
  it("highlights the mentioned labels, longest first", () => {
    expect(mentionParts("Good @Ryan Lee, ask @Hamza", ["Hamza", "Ryan Lee"])).toEqual([
      { text: "Good ", mention: false },
      { text: "@Ryan Lee", mention: true },
      { text: ", ask ", mention: false },
      { text: "@Hamza", mention: true },
    ]);
    expect(mentionParts("plain", [])).toEqual([{ text: "plain", mention: false }]);
  });
});
