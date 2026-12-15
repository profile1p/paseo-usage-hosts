import assert from "node:assert/strict";
import { test } from "node:test";
import {
  balanceShortText,
  balanceUsedPercent,
  clampPercent,
  formatBalanceAmount,
  formatPercent,
  formatResetTime,
  formatShortAmount,
  windowDisplayUsedPercent,
  windowUsedPercent,
} from "./model";

test("windowUsedPercent 优先使用 usedPct，并能从 remainingPct 推导", () => {
  assert.equal(windowUsedPercent(84, 16), 84);
  assert.equal(windowUsedPercent(null, 16), 84);
  assert.equal(windowUsedPercent(undefined, undefined), null);
});

test("windowUsedPercent 会把不满 0 或超过 100 的值夹到进度条范围", () => {
  assert.equal(windowUsedPercent(120, undefined), 100);
  assert.equal(windowDisplayUsedPercent(120, undefined), 120);
  assert.equal(windowUsedPercent(-3, undefined), 0);
  assert.equal(clampPercent(42), 42);
});

test("balanceUsedPercent 用 limit 和已用或剩余金额计算进度", () => {
  assert.equal(balanceUsedPercent({ used: 25, limit: 100 }), 25);
  assert.equal(balanceUsedPercent({ remaining: 20, limit: 100 }), 80);
  assert.equal(balanceUsedPercent({ remaining: 20 }), null);
  assert.equal(balanceUsedPercent({ remaining: 20, limit: 0 }), null);
});

test("金额按单位格式化并去掉无意义小数", () => {
  assert.equal(formatBalanceAmount(12.3, "usd"), "$12.30");
  assert.equal(formatBalanceAmount(1234.5, "tokens"), "1,234.5");
  assert.equal(formatPercent(33.333), "33.3%");
  assert.equal(formatPercent(50), "50%");
});

test("重置时间同一天只显示时分，跨天带月日", () => {
  const now = new Date(2026, 11, 15, 12, 0);
  const sameDay = new Date(2026, 11, 15, 20, 30).toISOString();
  const nextDay = new Date(2026, 11, 16, 8, 5).toISOString();
  assert.equal(formatResetTime(sameDay, now), "20:30");
  assert.equal(formatResetTime(nextDay, now), "12/16 08:05");
  assert.equal(formatResetTime("not-a-date", now), null);
});

test("侧边栏余额显示为短格式，有总额时用已用/总额", () => {
  assert.equal(formatShortAmount(12.3, "usd"), "$12.3");
  assert.equal(formatShortAmount(12345, "tokens"), "12.3k");
  assert.equal(balanceShortText({ used: 14, limit: 50, unit: "usd" }), "$14/$50");
  assert.equal(balanceShortText({ remaining: 10, limit: 50, unit: "credits" }), "40/50");
  assert.equal(balanceShortText({ remaining: 8.5, unit: "credits" }), "8.5");
  assert.equal(balanceShortText({ unit: "tokens" }), null);
});
