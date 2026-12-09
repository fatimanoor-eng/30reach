import { describe, expect, it, vi } from "vitest";
import type { FnResult } from "../../lib/pulls/api";
import {
  findCostLine,
  type FindFinishResponse,
  FindInterrupted,
  findResultToast,
  type FindTaskResponse,
  problemLine,
  RATE_LIMIT_BACKOFF_MS,
  runFind,
} from "./community-find";

const ok = (taskId: number, newPosts = 2, credits = 1): FnResult<FindTaskResponse> => ({
  ok: true,
  status: 200,
  data: { taskId, status: "done", found: newPosts, newPosts, credits, errorCode: null },
});
const fail = (status: number, data: Record<string, unknown>): FnResult<FindTaskResponse> => ({
  ok: false,
  status,
  data,
});
const finished: FindFinishResponse = {
  status: "done",
  found: 4,
  newPosts: 4,
  creditsUsed: 2,
  credits: null,
  problems: [],
  finishedAt: "2026-12-08T14:20:00Z",
};
const finish = vi.fn(async () => ({ ok: true as const, status: 200, data: finished }));

describe("runFind", () => {
  it("runs every task once, in order, then finishes", async () => {
    const task = vi.fn(async (id: number) => ok(id));
    const seen: number[] = [];
    const r = await runFind("run", [1, 2], { task, finish }, (p) => seen.push(p.done));
    expect(task.mock.calls.map((c) => c[0])).toEqual([1, 2]);
    expect(seen).toEqual([0, 1, 2]);
    expect(r).toBe(finished);
  });

  it("waits on 429 (Retry-After first, then the back-off) and gives up after 3", async () => {
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
    const task = vi
      .fn()
      .mockResolvedValueOnce(fail(429, { error: "rate_limited", retryAfter: 7 }))
      .mockResolvedValueOnce(fail(429, { error: "rate_limited" }))
      .mockResolvedValueOnce(ok(1));
    await runFind("run", [1], { task, finish, sleep });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([7000, RATE_LIMIT_BACKOFF_MS[1]]);

    const always = vi.fn(async () => fail(429, { error: "rate_limited" }));
    await expect(runFind("run", [1], { task: always, finish, sleep })).rejects.toEqual(
      new FindInterrupted("rate_limited"),
    );
  });

  it("waits for another tab, retries retryable errors, stops on the rest", async () => {
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
    const task = vi
      .fn()
      .mockResolvedValueOnce(fail(409, { error: "busy" }))
      .mockResolvedValueOnce(fail(502, { error: "firecrawl_unavailable", retryable: true }))
      .mockResolvedValueOnce(ok(1));
    await runFind("run", [1], { task, finish, sleep });
    expect(task).toHaveBeenCalledTimes(3);

    const stop = vi.fn(async () => fail(409, { error: "run_not_running" }));
    await expect(runFind("run", [1], { task: stop, finish, sleep })).rejects.toMatchObject({
      reason: "run_not_running",
    });
  });
});

describe("words", () => {
  it("cost and problems", () => {
    expect(findCostLine(8)).toBe("About 8 credits");
    expect(findCostLine(1)).toBe("About 1 credit");
    expect(problemLine([{ term: "r/Nope", platform: "reddit", code: "not_found" }])).toBe(
      "r/Nope doesn’t exist.",
    );
    expect(
      problemLine([
        { term: "#a", platform: "instagram", code: "provider_error" },
        { term: "#b", platform: "tiktok", code: "provider_error" },
      ]),
    ).toBe("2 terms didn’t load.");
  });

  it("the result toast", () => {
    expect(findResultToast(finished)).toEqual({
      title: "Found 4 new posts",
      detail: "2 credits used",
      pose: "success",
      celebrate: true,
    });
    expect(findResultToast({ ...finished, newPosts: 0 }).title).toBe("No new posts this time");
    expect(
      findResultToast({
        ...finished,
        status: "partial",
        problems: [{ term: "r/Nope", platform: "reddit", code: "not_found" }],
      }),
    ).toEqual({
      title: "Found 4 new posts",
      detail: "2 credits used · r/Nope doesn’t exist.",
      pose: "error",
      celebrate: false,
    });
    expect(findResultToast({ ...finished, status: "failed", problems: [] }).title).toBe(
      "Couldn’t find posts. Nothing changed.",
    );
  });

  it("0–2 posts found: suggests more terms", () => {
    expect(findResultToast({ ...finished, found: 1, newPosts: 1, creditsUsed: 1 })).toEqual({
      title: "Found 1 new post",
      detail: "1 credit used · Add more terms or a subreddit to find more.",
      pose: "success",
      celebrate: true,
    });
    expect(findResultToast({ ...finished, found: 0, newPosts: 0 }).detail).toBe(
      "2 credits used · Add more terms or a subreddit to find more.",
    );
    expect(findResultToast({ ...finished, found: 3 }).detail).toBe("2 credits used");
  });
});
