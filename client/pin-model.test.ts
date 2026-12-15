import assert from "node:assert/strict";
import { test } from "node:test";
import type { UsagePayload } from "./data";
import {
  balanceCanPin,
  balancePin,
  buildDefaultGroups,
  buildDefaultPins,
  buildPinnedGroups,
  isPinned,
  pinKey,
  setPinEnabled,
  windowCanPin,
  windowPin,
} from "./pin-model";

const host = { serverId: "srv_a", label: "Mac", status: "online" };
const payload: UsagePayload = {
  requestId: "r1",
  fetchedAt: "2026-12-15T00:00:00.000Z",
  providers: [
    {
      providerId: "codex",
      displayName: "Codex (me@example.com)",
      status: "available",
      planLabel: "plus",
      windows: [
        { id: "five_hour", label: "5-hour", shortLabel: "5h", usedPct: 31, tone: "ok" },
        { id: "weekly", label: "Weekly", shortLabel: "wk", usedPct: 86, tone: "warning" },
      ],
      balances: [{ id: "credits", label: "Credits", shortLabel: "cr", remaining: 0, unit: "credits" }],
      details: [],
      error: null,
    },
  ],
};

test("固定项按标识判断，开启时追加，关闭时删除", () => {
  const target = windowPin("srv_a", "codex", payload.providers[0].windows[0]);
  assert.equal(pinKey(target), "srv_a\u0000codex\u0000window\u0000five_hour");
  const enabled = setPinEnabled([], target, true);
  assert.equal(enabled.length, 1);
  assert.equal(isPinned(enabled, target), true);
  assert.equal(setPinEnabled(enabled, target, true).length, 1);
  assert.equal(setPinEnabled(enabled, target, false).length, 0);
});

test("没有可显示数值的读数不能固定", () => {
  assert.equal(windowCanPin({ id: "x", label: "X", usedPct: null, remainingPct: null }), false);
  assert.equal(windowCanPin({ id: "x", label: "X", usedPct: 10 }), true);
  assert.equal(windowCanPin({ id: "x", label: "X", usedPct: undefined }), false);
  assert.equal(balanceCanPin({ id: "b", label: "B", unit: "credits" }), false);
  assert.equal(balanceCanPin(payload.providers[0]!.balances![0]!), true);
});

test("摘要按弹窗里的窗口、余额顺序排列，与 pin 的先后无关", () => {
  const codex = payload.providers[0]!;
  const weekly = windowPin("srv_a", "codex", codex.windows[1]);
  const fiveHour = windowPin("srv_a", "codex", codex.windows[0]);
  const credits = balancePin("srv_a", "codex", codex.balances![0]!);
  // 故意按倒序传入固定项，模拟后来 pin 的读数和先 pin 的混在一起。
  const groups = buildPinnedGroups([{ host, payload }], [credits, weekly, fiveHour]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].hostLabel, "Mac");
  assert.deepEqual(groups[0].values.map((value) => value.valueText), ["31%", "86%", "0"]);
  assert.deepEqual(groups[0].values.map((value) => value.shortLabel), ["5h", "wk", "cr"]);
  assert.equal(groups[0].values[2].meter, null);
});

test("多台主机和多个 provider 的顺序跟弹窗一致：主机列表顺序优先于 pin 顺序", () => {
  const hostB = { serverId: "srv_b", label: "cage", status: "online" };
  const payloadB: UsagePayload = {
    ...payload,
    providers: [
      {
        ...payload.providers[0]!,
        providerId: "claude",
        displayName: "Claude",
        windows: [{ id: "weekly", label: "Weekly", shortLabel: "wk", usedPct: 42 }],
        balances: [],
      },
    ],
  };
  const payloadA: UsagePayload = {
    ...payload,
    providers: [
      payload.providers[0]!,
      {
        providerId: "claude",
        displayName: "Claude",
        status: "available",
        planLabel: null,
        windows: [{ id: "weekly", label: "Weekly", shortLabel: "wk", usedPct: 42 }],
        balances: [],
        details: [],
        error: null,
      },
    ],
  };
  // 先 pin 第二台主机的 provider，再 pin 第一台主机里靠后的 provider，最后 pin 靠前的窗口。
  const pins = [
    windowPin("srv_b", "claude", payloadB.providers[0]!.windows[0]),
    windowPin("srv_a", "claude", payloadA.providers[1]!.windows[0]),
    windowPin("srv_a", "codex", payloadA.providers[0]!.windows[0]),
  ];
  const groups = buildPinnedGroups(
    [
      { host, payload: payloadA },
      { host: hostB, payload: payloadB },
    ],
    pins,
  );
  assert.deepEqual(groups.map((group) => `${group.serverId}/${group.providerId}`), [
    "srv_a/codex",
    "srv_a/claude",
    "srv_b/claude",
  ]);
});

test("缺失的主机、provider 或读数会被跳过", () => {
  const missing = { serverId: "srv_missing", providerId: "codex", kind: "window" as const, readingId: "five_hour" };
  const groups = buildPinnedGroups([{ host, payload }], [missing]);
  assert.equal(groups.length, 0);
});

test("没有自定义固定项时优先用 summary 窗口，未标记则只取第一个可显示的窗口", () => {
  const entries = [{ host, payload }];
  const defaults = buildDefaultPins(entries);
  assert.deepEqual(defaults.map((pin) => pin.readingId), ["five_hour"]);
  const groups = buildDefaultGroups(entries);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].values.map((value) => value.valueText), ["31%"]);

  const markedPayload: UsagePayload = {
    ...payload,
    providers: [
      {
        ...payload.providers[0]!,
        windows: [
          { id: "five_hour", label: "5-hour", shortLabel: "5h", usedPct: 31 },
          { id: "weekly", label: "Weekly", shortLabel: "wk", usedPct: 86, summary: true },
        ],
      },
    ],
  };
  const markedDefaults = buildDefaultPins([{ host, payload: markedPayload }]);
  assert.deepEqual(markedDefaults.map((pin) => pin.readingId), ["weekly"]);
});
