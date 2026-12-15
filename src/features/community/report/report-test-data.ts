// Shared test data for the week report's unit tests (not shipped: only *.test.ts files import it).
import type { CommunityLog, ReportPost } from "./report-rules";

// Tuesday 15 Dec 2026, 10:00 local. The week starts Monday 14 Dec.
export const NOW = new Date(2026, 11, 15, 10, 0);
export const WEEK = "2026-12-14";
export const at = (y: number, m: number, d: number, h = 12, min = 0) =>
  new Date(y, m - 1, d, h, min).toISOString();

export const post = (over: Partial<ReportPost>): ReportPost => ({
  id: "p",
  platform: "instagram",
  url: "https://example.com/p",
  author: "person_one",
  author_name: "Person One",
  community: null,
  title: "",
  body: "A caption",
  likes: 10,
  comments: 2,
  posted_at: at(2026, 12, 13),
  thumb_path: null,
  found_via: ["#tagone"],
  first_found_at: at(2026, 12, 13),
  status: "commented",
  status_by: "u1",
  status_at: at(2026, 12, 15),
  draft: null,
  comment_text: "Our reply",
  reply_url: null,
  highlight: false,
  outcome: null,
  shot_path: null,
  ...over,
});

export const log = (over: Partial<CommunityLog>): CommunityLog => ({
  id: "l",
  kind: "dm",
  platform: "instagram",
  what: "Answered a DM",
  url: null,
  done_on: "2026-12-15",
  highlight: false,
  shot_path: null,
  outcome: null,
  created_by: "u2",
  created_at: at(2026, 12, 15),
  ...over,
});
