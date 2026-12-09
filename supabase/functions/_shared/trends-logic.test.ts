import { describe, expect, it } from "vitest";
import {
  parseTrends,
  parseTrendsInput,
  trendsFresh,
  trendsRequest,
  trendsStaleBefore,
} from "./trends-logic";

const ID = "6f1c7e0a-3b7d-4c55-9a51-1f9b6d2a8e10";
const page = (rising: unknown[], extra: Record<string, unknown> = {}) => ({
  data: {
    alexandria: [{ creditsCost: 5, data: { data_status: "ok", rising, top: [], ...extra } }],
  },
});

describe("Google Trends (19f, opt-in)", () => {
  it("takes one term, cleaned (no #, r/, quotes or commas)", () => {
    expect(parseTrendsInput({ clientId: ID, keyword: ' "#Meal prep, ideas" ' })).toEqual({
      clientId: ID,
      keyword: "meal prep ideas",
    });
    expect(parseTrendsInput({ clientId: ID, keyword: "r/Pageants" })).toMatchObject({
      keyword: "pageants",
    });
    expect(parseTrendsInput({ clientId: ID, keyword: "a" })).toEqual({ error: "bad_keyword" });
    expect(parseTrendsInput({ clientId: "x", keyword: "abc" })).toEqual({
      error: "client_required",
    });
    expect(trendsRequest("abc").options).toEqual({ keyword: "abc", geo: "US", time: "now 7-d" });
  });

  it("shares a check for 7 days (9 Dec: saved per client, not per browser)", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect(trendsFresh("2026-12-03T12:00:00Z", now)).toBe(true); // 6 days
    expect(trendsFresh("2026-12-02T12:00:01Z", now)).toBe(true);
    expect(trendsFresh("2026-12-02T12:00:00Z", now)).toBe(false); // exactly 7 days
    expect(trendsFresh("not a date", now)).toBe(false);
    expect(trendsStaleBefore(now)).toBe("2026-12-02T12:00:00.000Z");
  });

  it("keeps up to 8 rising searches, once each, without stock talk", () => {
    const r = parseTrends(
      page([
        { query: "Mindy Kaling GLP1", formatted_value: "Breakout", breakout: true, value: 10850 },
        { query: "mindy kaling glp1", formatted_value: "+900%", value: 900 },
        { query: "pfizer glp1 stock outlook", formatted_value: "+600%", value: 600 },
        { query: "glp1 and cancer", formatted_value: "+160%", value: 160 },
      ]),
    );
    expect(r).toEqual({
      kind: "ok",
      rising: [
        { query: "Mindy Kaling GLP1", growth: "Breakout", breakout: true },
        { query: "glp1 and cancer", growth: "+160%", breakout: false },
      ],
      lowVolume: false,
      creditsCost: 5,
    });
  });

  it("too few searches, and provider errors", () => {
    expect(parseTrends(page([], { data_status: "insufficient_volume" }))).toMatchObject({
      kind: "ok",
      rising: [],
      lowVolume: true,
    });
    expect(
      parseTrends({
        data: { alexandria: [{ creditsCost: 0, error: { code: "upstream_error" } }] },
      }),
    ).toEqual({ kind: "error", code: "upstream_error", creditsCost: 0 });
    expect(parseTrends({})).toMatchObject({ kind: "error", code: "bad_response" });
  });
});
