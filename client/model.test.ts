import assert from "node:assert/strict";
import { test } from "node:test";
import {
  balanceShortText,
  balanceUsedPercent,
  clampPercent,
  describeResetClock,
  describeResetCountdown,
  formatBalanceAmount,
  formatPercent,
  formatShortAmount,
  joinDatapoints,
  localCalendarDaysBetween,
  usagePace,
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

test("重置倒计时按原生口径拆成最多两级", () => {
  const now = new Date(2026, 11, 16, 9, 34, 0).getTime();
  const after = (ms: number) => new Date(now + ms).toISOString();

  // 截图里的 4 小时 6 分钟：小时 + 分钟。
  assert.deepEqual(describeResetCountdown(after((4 * 60 + 6) * 60_000), now), {
    kind: "remaining",
    parts: [
      { unit: "hours", value: 4 },
      { unit: "minutes", value: 6 },
    ],
  });
  // 正好 24 小时整显示 24 小时，不写 1 天；24 小时 1 分钟按原生口径同样显示 24 小时（丢弃分钟）。
  assert.deepEqual(describeResetCountdown(after(86_400_000), now), {
    kind: "remaining",
    parts: [{ unit: "hours", value: 24 }],
  });
  assert.deepEqual(describeResetCountdown(after(86_400_000 + 60_000), now), {
    kind: "remaining",
    parts: [{ unit: "hours", value: 24 }],
  });
  // 超过一天显示“天 + 小时”，整小时为 0 时只显示天。
  assert.deepEqual(describeResetCountdown(after(2 * 86_400_000 + 3 * 3_600_000), now), {
    kind: "remaining",
    parts: [
      { unit: "days", value: 2 },
      { unit: "hours", value: 3 },
    ],
  });
  assert.deepEqual(describeResetCountdown(after(2 * 86_400_000), now), {
    kind: "remaining",
    parts: [{ unit: "days", value: 2 }],
  });
  // 不足一小时只显示分钟；整小时为 0 时不带分钟。
  assert.deepEqual(describeResetCountdown(after(12 * 60_000), now), {
    kind: "remaining",
    parts: [{ unit: "minutes", value: 12 }],
  });
  assert.deepEqual(describeResetCountdown(after(3 * 3_600_000), now), {
    kind: "remaining",
    parts: [{ unit: "hours", value: 3 }],
  });
  // 已到点由调用方按数据是否保留决定文案，无效时间不显示。
  assert.deepEqual(describeResetCountdown(after(-1), now), { kind: "now" });
  assert.equal(describeResetCountdown("not-a-date", now), null);
  assert.equal(describeResetCountdown(null, now), null);
});

test("重置时刻按当天、一周内和超过一周分别显示", () => {
  const now = new Date(2026, 11, 16, 9, 34, 0).getTime();

  // 同一天只显示时分。
  const sameDay = new Date(2026, 11, 16, 13, 40, 0).toISOString();
  assert.deepEqual(describeResetClock(sameDay, now, "zh-CN"), { kind: "time", time: "13:40" });
  assert.deepEqual(describeResetClock(sameDay, now, "en-US"), { kind: "time", time: "13:40" });

  // 1–6 个本地日历日：中文“周四 02:00”，英文“Thu 02:00”。
  const withinWeek = new Date(2026, 11, 17, 2, 0, 0).toISOString();
  assert.deepEqual(describeResetClock(withinWeek, now, "zh-CN"), {
    kind: "weekday",
    weekday: "周四",
    time: "02:00",
  });
  assert.deepEqual(describeResetClock(withinWeek, now, "en-US"), {
    kind: "weekday",
    weekday: "Thu",
    time: "02:00",
  });

  // 超过 6 天带日期。
  const farAway = new Date(2026, 11, 25, 2, 0, 0).toISOString();
  assert.deepEqual(describeResetClock(farAway, now, "zh-CN"), {
    kind: "date",
    date: "12月25日周五",
    time: "02:00",
  });
  assert.deepEqual(describeResetClock(farAway, now, "en"), {
    kind: "date",
    date: "Fri, Dec 25",
    time: "02:00",
  });

  // 已经到点（含刚好等于 now）或时间无效时不显示具体时刻。
  assert.equal(describeResetClock(new Date(now).toISOString(), now, "zh-CN"), null);
  assert.equal(describeResetClock(new Date(now - 1).toISOString(), now, "zh-CN"), null);
  assert.equal(describeResetClock("not-a-date", now, "zh-CN"), null);
});

test("localCalendarDaysBetween 按本地日历日计算，不受具体时刻影响", () => {
  const beforeMidnight = new Date(2026, 11, 16, 23, 59, 0).getTime();
  const afterMidnight = new Date(2026, 11, 17, 0, 1, 0).getTime();
  assert.equal(localCalendarDaysBetween(beforeMidnight, afterMidnight), 1);
  assert.equal(localCalendarDaysBetween(afterMidnight, beforeMidnight), -1);
});

test("usagePace 按起点到读数时间的平均消耗速度预测用尽时间", () => {
  // 5 小时窗口，13:40（+08:00）重置；读数在窗口开始 30 分钟后生成，已用 20%。
  // 平均速度 = 20% / 30 分钟，预计在读数时间 2 小时后用尽。
  const resetsAt = "2026-12-16T05:40:00.000Z";
  const window = {
    usedPct: 20,
    remainingPct: 80,
    resetsAt,
    durationSeconds: 5 * 3600,
  };
  const forecastAt = "2026-12-16T01:10:00.000Z";
  const nowMs = Date.parse(forecastAt);

  assert.deepEqual(usagePace(window, forecastAt, nowMs), {
    kind: "runsOut",
    at: "2026-12-16T03:10:00.000Z",
  });
});

test("usagePace 复现截图里的周限额提前用尽判断", () => {
  // 周窗口还剩 16 小时 26 分钟，已用 96%：按平均速度会在重置前用尽。
  const durationSeconds = 7 * 24 * 3600;
  const resetsAtMs = Date.parse("2026-12-16T18:00:00.000Z");
  const forecastAtMs = resetsAtMs - ((16 * 60 + 26) * 60_000);
  const pace = usagePace(
    { usedPct: 96, remainingPct: 4, resetsAt: new Date(resetsAtMs).toISOString(), durationSeconds },
    new Date(forecastAtMs).toISOString(),
    forecastAtMs,
  );
  assert.equal(pace.kind, "runsOut");
  if (pace.kind === "runsOut") {
    const at = Date.parse(pace.at);
    assert.ok(at > forecastAtMs && at < resetsAtMs);
  }
});

test("usagePace 只在 remainingPct 存在时也能预测", () => {
  const resetsAt = "2026-12-16T05:40:00.000Z";
  const forecastAt = "2026-12-16T01:10:00.000Z";
  const window = {
    remainingPct: 80,
    resetsAt,
    durationSeconds: 5 * 3600,
  };
  assert.deepEqual(usagePace(window, forecastAt, Date.parse(forecastAt)), {
    kind: "runsOut",
    at: "2026-12-16T03:10:00.000Z",
  });
});

test("usagePace 优先采用早于重置时间的 runsOutAt，晚于重置时间的忽略", () => {
  const resetsAt = "2026-12-16T05:40:00.000Z";
  const forecastAt = "2026-12-16T01:10:00.000Z";
  const base = { usedPct: 10, remainingPct: 90, resetsAt, durationSeconds: 5 * 3600 };

  // 数据源给的用尽时间早于重置时间：原样采用。
  assert.deepEqual(
    usagePace({ ...base, runsOutAt: "2026-12-16T04:00:00.000Z" }, forecastAt, Date.parse(forecastAt)),
    { kind: "runsOut", at: "2026-12-16T04:00:00.000Z" },
  );

  // 数据源给的用尽时间晚于重置时间：忽略，继续按平均速度算
  // （30 分钟用 10%，按这个速度到重置正好 100%，属于偏紧但不提前用尽）。
  assert.deepEqual(
    usagePace({ ...base, runsOutAt: "2026-12-16T06:00:00.000Z" }, forecastAt, Date.parse(forecastAt)),
    { kind: "tight" },
  );
});

test("usagePace 区分已达到上限、偏紧、正常与无法预测", () => {
  const resetsAtMs = Date.parse("2026-12-16T05:40:00.000Z");
  const durationSeconds = 5 * 3600;
  const windowStartMs = resetsAtMs - durationSeconds * 1000;
  const nowMs = windowStartMs + 60 * 60_000; // 窗口过了 1 小时
  const forecastAt = new Date(nowMs).toISOString();
  const base = { resetsAt: new Date(resetsAtMs).toISOString(), durationSeconds };

  // 已用 100% 直接报达到上限，即使样本时长短也一样。
  assert.deepEqual(
    usagePace({ ...base, usedPct: 100 }, new Date(windowStartMs + 60_000).toISOString(), nowMs),
    { kind: "reached" },
  );

  // 按 1 小时用 18% 推算到重置正好 90%：偏紧；17.9% 推算不到 90%：正常。
  assert.deepEqual(usagePace({ ...base, usedPct: 18 }, forecastAt, nowMs), { kind: "tight" });
  assert.deepEqual(usagePace({ ...base, usedPct: 17.9 }, forecastAt, nowMs), { kind: "onTrack" });
  // 推算正好 100% 仍算偏紧，只有严格超过 100% 才给用尽时间。
  assert.deepEqual(usagePace({ ...base, usedPct: 20 }, forecastAt, nowMs), { kind: "tight" });

  // 没有读数时间（离线、旧缓存）、已过重置时间、没有用量或没有窗口时长都不预测。
  assert.deepEqual(usagePace({ ...base, usedPct: 50 }, null, nowMs), { kind: "unknown" });
  assert.deepEqual(
    usagePace({ ...base, usedPct: 50 }, new Date(resetsAtMs + 1).toISOString(), resetsAtMs + 1),
    { kind: "unknown" },
  );
  assert.deepEqual(usagePace({ ...base }, forecastAt, nowMs), { kind: "unknown" });
  assert.deepEqual(
    usagePace({ resetsAt: base.resetsAt, usedPct: 50 }, forecastAt, nowMs),
    { kind: "unknown" },
  );

  // 样本太短（5 小时窗口至少需要 1% = 3 分钟）不预测；达到 3 分钟即可预测。
  const tooShortNow = windowStartMs + 3 * 60_000 - 1;
  assert.deepEqual(
    usagePace(
      { ...base, usedPct: 1 },
      new Date(tooShortNow).toISOString(),
      tooShortNow,
    ),
    { kind: "unknown" },
  );
  const justEnoughNow = windowStartMs + 3 * 60_000;
  assert.deepEqual(
    usagePace(
      { ...base, usedPct: 1 },
      new Date(justEnoughNow).toISOString(),
      justEnoughNow,
    ),
    { kind: "tight" },
  );
});

test("joinDatapoints 按原生方式拼接非空片段", () => {
  assert.equal(
    joinDatapoints(["将在 4小时6分钟后重置", "13:40", "将在 13:05 用尽"]),
    "将在 4小时6分钟后重置 · 13:40 · 将在 13:05 用尽",
  );
  assert.equal(joinDatapoints(["13:40", null, undefined, ""]), "13:40");
  assert.equal(joinDatapoints([null, undefined, ""]), null);
});

test("侧边栏余额显示为短格式，有总额时用已用/总额", () => {
  assert.equal(formatShortAmount(12.3, "usd"), "$12.3");
  assert.equal(formatShortAmount(12345, "tokens"), "12.3k");
  assert.equal(balanceShortText({ used: 14, limit: 50, unit: "usd" }), "$14/$50");
  assert.equal(balanceShortText({ remaining: 10, limit: 50, unit: "credits" }), "40/50");
  assert.equal(balanceShortText({ remaining: 8.5, unit: "credits" }), "8.5");
  assert.equal(balanceShortText({ unit: "tokens" }), null);
});
