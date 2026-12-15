import assert from "node:assert/strict";
import { test } from "node:test";
import { findDragTargetIndex, moveIdToIndex, sortByPreferredOrder } from "./order";

test("按保存的顺序排序，未知项保持相对顺序排在后面", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  const sorted = sortByPreferredOrder(items, (item) => item.id, ["c", "missing", "a"]);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ["c", "a", "b", "d"],
  );
});

test("没有保存顺序时保持原顺序", () => {
  const items = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(
    sortByPreferredOrder(items, (item) => item.id, []).map((item) => item.id),
    ["a", "b"],
  );
  assert.deepEqual(
    sortByPreferredOrder(items, (item) => item.id, undefined).map((item) => item.id),
    ["a", "b"],
  );
});

test("moveIdToIndex 支持上下移动并把越界目标夹到两端", () => {
  const ids = ["a", "b", "c", "d"];
  assert.deepEqual(moveIdToIndex(ids, "b", 3), ["a", "c", "d", "b"]);
  assert.deepEqual(moveIdToIndex(ids, "c", 0), ["c", "a", "b", "d"]);
  assert.deepEqual(moveIdToIndex(ids, "d", 99), ["a", "b", "c", "d"]);
  assert.deepEqual(moveIdToIndex(ids, "a", -5), ["a", "b", "c", "d"]);
  assert.deepEqual(moveIdToIndex(ids, "missing", 1), ["a", "b", "c", "d"]);
});

test("拖动目标下标按其他卡片的中心点计算，并随当前顺序变化", () => {
  const heights = new Map([
    ["a", 100],
    ["b", 100],
    ["c", 100],
  ]);
  const order = ["a", "b", "c"];
  const tops = [0, 112, 224];
  assert.equal(findDragTargetIndex({ order, tops, heights, draggedId: "a", draggedCenter: 120 }), 0);
  assert.equal(findDragTargetIndex({ order, tops, heights, draggedId: "a", draggedCenter: 170 }), 1);
  assert.equal(findDragTargetIndex({ order, tops, heights, draggedId: "a", draggedCenter: 300 }), 2);
  // 已经换到中间后向上拖，越过 b 的中心就会回到第一格。
  const movedOrder = ["b", "a", "c"];
  assert.equal(
    findDragTargetIndex({ order: movedOrder, tops, heights, draggedId: "a", draggedCenter: 150 }),
    1,
  );
  assert.equal(
    findDragTargetIndex({ order: movedOrder, tops, heights, draggedId: "a", draggedCenter: 20 }),
    0,
  );
});
