import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MIN_USAGE_POLL_DELAY_MS,
  USAGE_POLL_ERROR_INTERVAL_MS,
  USAGE_POLL_INTERVAL_MS,
  nextUsagePollDelayMs,
} from "./polling";

function state(
  overrides: Partial<Parameters<typeof nextUsagePollDelayMs>[0]> = {},
): Parameters<typeof nextUsagePollDelayMs>[0] {
  return {
    data: { providers: [{ status: "available" }] },
    status: "success",
    dataUpdatedAt: 1_000,
    errorUpdatedAt: 0,
    ...overrides,
  };
}

test("正常读数每 5 分钟轮询一次，并从上次完成时间算起", () => {
  assert.equal(USAGE_POLL_INTERVAL_MS, 5 * 60_000);
  assert.equal(nextUsagePollDelayMs(state(), 1_000 + 60_000), 4 * 60_000);
});

test("已经超过计划时间时只等最短间隔再刷新", () => {
  assert.equal(
    nextUsagePollDelayMs(state(), 1_000 + USAGE_POLL_INTERVAL_MS + 50_000),
    MIN_USAGE_POLL_DELAY_MS,
  );
});

test("成功读取里有来源报错或整次请求失败时按 1 分钟重试", () => {
  assert.equal(USAGE_POLL_ERROR_INTERVAL_MS, 60_000);
  assert.equal(
    nextUsagePollDelayMs(
      state({
        data: { providers: [{ status: "available" }, { status: "error" }] },
        dataUpdatedAt: 10_000,
      }),
      30_000,
    ),
    40_000,
  );
  assert.equal(
    nextUsagePollDelayMs(
      state({ status: "error", data: undefined, dataUpdatedAt: 0, errorUpdatedAt: 5_000 }),
      20_000,
    ),
    45_000,
  );
});

test("还没成功读过时按完整间隔等待，而不是立即刷新", () => {
  assert.equal(
    nextUsagePollDelayMs(
      state({ status: "pending", data: undefined, dataUpdatedAt: 0, errorUpdatedAt: 0 }),
      50_000,
    ),
    USAGE_POLL_INTERVAL_MS,
  );
});
