import { describe, expect, it } from "vitest";
import {
  IN_APP_COLUMNS,
  IN_APP_DEFAULTS,
  inAppColumn,
  inAppSettings,
  NOTIFY_TYPES,
  visibleTypes,
} from "./notify-settings";

describe("notification settings", () => {
  it("has one switch per notification type, in the bell's words", () => {
    expect(NOTIFY_TYPES.map((t) => t.type)).toEqual([
      "mention",
      "comment",
      "reply",
      "card_sent",
      "pull_finished",
      "credits_low",
    ]);
    expect(IN_APP_COLUMNS).toContain("inapp_card_sent");
    expect(inAppColumn("pull_finished")).toBe("inapp_pull_finished");
  });

  it("is all on when there's no row yet (mentions and cards sent included)", () => {
    expect(inAppSettings(null)).toEqual(IN_APP_DEFAULTS);
    expect(Object.values(IN_APP_DEFAULTS).every(Boolean)).toBe(true);
  });

  it("reads the row, falling back to the default for missing or odd values", () => {
    const s = inAppSettings({ inapp_comment: false, inapp_reply: null, inapp_mention: "no" });
    expect(s.comment).toBe(false);
    expect(s.reply).toBe(true);
    expect(s.mention).toBe(true);
  });

  it("shows credits low to admins only", () => {
    expect(visibleTypes(true).map((t) => t.type)).toContain("credits_low");
    expect(visibleTypes(false).map((t) => t.type)).not.toContain("credits_low");
    expect(visibleTypes(false)).toHaveLength(5);
  });
});
