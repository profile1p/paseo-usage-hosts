import type { ProviderUsage } from "./data";

/** 没有保存过顺序时使用的空偏好；单独导出常量，避免每次渲染生成新数组。 */
export const EMPTY_HOST_ORDER: string[] = [];
export const EMPTY_PROVIDER_ORDERS: Record<string, string[]> = {};

/**
 * 按用户保存的顺序稳定排序：列在 order 里的项按列表顺序排在前面，没列出来的项
 * 保持原有相对顺序跟在后面。这样新连接的主机或新增的模型模块会自然落到末尾。
 */
export function sortByPreferredOrder<T>(
  items: readonly T[],
  getId: (item: T) => string,
  order: readonly string[] | undefined,
): T[] {
  if (!order || order.length === 0) return [...items];
  const rank = new Map<string, number>();
  order.forEach((id, index) => {
    if (!rank.has(id)) rank.set(id, index);
  });
  if (rank.size === 0) return [...items];
  return items
    .map((item, index) => ({ item, index, rank: rank.get(getId(item)) }))
    .sort((left, right) => {
      const leftRank = left.rank ?? Number.MAX_SAFE_INTEGER;
      const rightRank = right.rank ?? Number.MAX_SAFE_INTEGER;
      return leftRank === rightRank ? left.index - right.index : leftRank - rightRank;
    })
    .map((entry) => entry.item);
}

/** 把某个 id 移到目标下标；目标越界时夹到列表两端。 */
export function moveIdToIndex(
  ids: readonly string[],
  id: string,
  targetIndex: number,
): string[] {
  const fromIndex = ids.indexOf(id);
  if (fromIndex < 0) return [...ids];
  const next = [...ids];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return [...ids];
  const clamped = Math.max(0, Math.min(next.length, targetIndex));
  next.splice(clamped, 0, moved);
  return next;
}

/** 按用户为这台主机保存的 provider 顺序整理模块卡片。 */
export function orderProvidersForHost(
  providers: readonly ProviderUsage[],
  providerOrders: Readonly<Record<string, readonly string[]>>,
  serverId: string,
): ProviderUsage[] {
  return sortByPreferredOrder(
    providers,
    (provider) => provider.providerId,
    providerOrders[serverId],
  );
}

/**
 * 拖动排序时判断应插入到第几个槽位：统计当前布局里有多少其他卡片的中心点位于
 * 拖动卡片中心点上方。tops 与 order 一一对应，单位与 onLayout 的高度一致。
 */
export function findDragTargetIndex(input: {
  order: readonly string[];
  tops: readonly number[];
  heights: ReadonlyMap<string, number>;
  draggedId: string;
  draggedCenter: number;
}): number {
  const { order, tops, heights, draggedId, draggedCenter } = input;
  let targetIndex = 0;
  for (let index = 0; index < order.length; index += 1) {
    const itemId = order[index]!;
    if (itemId === draggedId) continue;
    const center = (tops[index] ?? 0) + (heights.get(itemId) ?? 0) / 2;
    if (draggedCenter > center) targetIndex += 1;
  }
  return Math.max(0, Math.min(order.length - 1, targetIndex));
}
