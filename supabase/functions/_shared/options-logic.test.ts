import { describe, expect, it } from "vitest";
import { optionsSystem, optionsUser, validateOptions } from "./options-logic.ts";

const o = { pillars: ["Myth-busting", "Everyday habits"], wantPoints: true, avoid: ["miracle"] };
const good = {
  headlines: [
    "Myth vs fact: sleep",
    "Is sleep a shortcut?",
    "“Sleep, explained”",
    "Myth vs fact: sleep",
  ],
  small: "Swipe",
  label: "Myth",
  number_value: "12+",
  number_label: "weeks before most people see steady results",
  points: ["It’s a habit", "It takes time", "Ask a clinician"],
  pillar: "myth-busting",
};

describe("validateOptions", () => {
  it("cleans Groq's answer", () => {
    const t = validateOptions(good, o)!;
    expect(t.headlines).toEqual([
      "Myth vs fact: sleep",
      "Is sleep a shortcut?",
      "Sleep, explained",
    ]);
    expect(t.pillar).toBe("Myth-busting");
    expect(t.number).toEqual({
      value: "12+",
      label: "weeks before most people see steady results",
    });
    expect(t.points).toHaveLength(3);
  });

  it("drops headlines with a red flag or a word to avoid, while 2 remain", () => {
    const t = validateOptions(
      { ...good, headlines: ["A miracle for sleep", "Sleep, explained", "Is sleep a shortcut?"] },
      o,
    )!;
    expect(t.headlines).toEqual(["Sleep, explained", "Is sleep a shortcut?"]);
  });

  it("needs at least 2 headlines, and 2 points for a carousel", () => {
    expect(validateOptions({ ...good, headlines: ["Only one"] }, o)).toBeNull();
    expect(validateOptions({ ...good, points: ["One"] }, o)).toBeNull();
    expect(validateOptions({ ...good, points: [] }, { ...o, wantPoints: false })?.points).toEqual(
      [],
    );
    expect(validateOptions(null, o)).toBeNull();
  });

  it("keeps a number only when it has digits and a label; pillars only from the list", () => {
    const t = validateOptions({ ...good, number_value: "many", pillar: "Other" }, o)!;
    expect(t.number).toBeNull();
    expect(t.pillar).toBe("");
  });
});

describe("prompts", () => {
  it("puts the card, voice and pillars in the user message", () => {
    const u = optionsUser({
      client: "Acme",
      title: "Sleep myths",
      hook: "",
      caption: "Three myths",
      platform: "instagram",
      format: "carousel",
      voice: "Warm and plain",
      traits: ["warm"],
      use: [],
      avoid: ["miracle"],
      pillars: ["Myth-busting"],
    });
    expect(u).toContain('<card platform="instagram" format="carousel">');
    expect(u).toContain("Caption: Three myths");
    expect(u).not.toContain("Hook:");
    expect(u).toContain("Words to avoid: miracle");
    expect(u).toContain("<pillars>Myth-busting</pillars>");
    expect(optionsSystem({ client: "Acme", rules: "", today: "Today is 2 Dec 2026." })).toContain(
      "exactly 4 different headlines",
    );
  });
});
