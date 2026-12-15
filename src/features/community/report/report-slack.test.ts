import { describe, expect, it } from "vitest";
import { buildFrozen, type FrozenReport } from "./report-data";
import { slackText } from "./report-slack";
import { at, log, NOW, post, WEEK } from "./report-test-data";

const report: FrozenReport = buildFrozen({
  client: "Debbie & Carol",
  week: WEEK,
  posts: [
    post({
      id: "p1",
      platform: "reddit",
      community: "Pageants",
      title: "Any tips for <first> pageant?",
      status_at: at(2026, 12, 14),
      highlight: true,
      reply_url: "https://reddit.com/r/Pageants/c/1",
      outcome: "They asked for the guide",
    }),
    post({ id: "p2", platform: "instagram", status_at: at(2026, 12, 15) }),
  ],
  logs: [log({ id: "l1", highlight: true, what: "Answered a DM about sizes" })],
  draft: {
    themes: [{ title: "Nerves before the first pageant", text: "…", count: 3 }],
    ideas: ["A first-pageant checklist"],
    next: "• Keep replying on Reddit\n- Try TikTok\n\n",
  },
  rising: [{ query: "pageant interview", growth: "Breakout" }],
  personName: () => "Sam Rivers",
  frozenBy: "Sam Rivers",
  now: NOW,
});

describe("Copy for Slack", () => {
  it("writes the full report", () => {
    expect(slackText(report, "full")).toBe(
      [
        "*Community · Debbie &amp; Carol · 14–20 Dec*",
        "3 replies · 2 platforms · 2 highlights · 1 replied to us",
        "Instagram 2 · Reddit 1",
        "",
        "*This week’s highlights*",
        "• r/Pageants: Any tips for &lt;first&gt; pageant? · A caption. They asked for the guide <https://reddit.com/r/Pageants/c/1|link>",
        "• Instagram DM: Answered a DM about sizes",
        "",
        "*What people asked about*",
        "• Nerves before the first pageant",
        "",
        "*Ideas for next posts*",
        "• Searches on the rise: pageant interview (Breakout)",
        "• Post idea: A first-pageant checklist",
        "",
        "*Next week’s focus*",
        "• Keep replying on Reddit",
        "• Try TikTok",
      ].join("\n"),
    );
  });

  it("writes only the numbers", () => {
    expect(slackText(report, "numbers")).toBe(
      [
        "*Community · Debbie &amp; Carol · 14–20 Dec*",
        "3 replies · 2 platforms · 2 highlights · 1 replied to us",
        "Instagram 2 · Reddit 1",
      ].join("\n"),
    );
  });

  it("says one of each in the singular and leaves empty sections out", () => {
    const one = buildFrozen({
      client: "Client",
      week: WEEK,
      posts: [post({})],
      logs: [],
      draft: {},
      rising: [],
      personName: () => "Sam Rivers",
      frozenBy: "Sam Rivers",
      now: NOW,
    });
    expect(slackText(one)).toBe(
      [
        "*Community · Client · 14–20 Dec*",
        "1 reply · 1 platform · 0 highlights",
        "Instagram 1",
      ].join("\n"),
    );
  });

  it("keeps a link's markup safe and cuts long quotes", () => {
    const r: FrozenReport = {
      ...report,
      highlights: [
        { ...report.highlights[0], quote: "x".repeat(200), url: "https://a.com/?q=a|b>c" },
      ],
    };
    const line = slackText(r).split("\n")[5];
    expect(line).toContain(`${"x".repeat(89)}…`);
    expect(line).toContain("<https://a.com/?q=a%7Cb%3Ec|link>");
  });
});
