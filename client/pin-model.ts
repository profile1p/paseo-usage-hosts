import type { UsagePin } from "../shared/settings";
import type { HostView, UsageBalance, UsagePayload, UsageWindow } from "./data";
import {
  balanceShortText,
  formatPercent,
  windowDisplayUsedPercent,
  windowUsedPercent,
} from "./model";

export interface PinnedValueView {
  readonly key: string;
  /** 无障碍描述里使用的完整读数名称。 */
  readonly readingLabel: string;
  /** 侧边栏里紧凑显示的值，例如 “31%” 或 “$14/$50”。 */
  readonly valueText: string;
  /** 值后面的短标签，例如 “5h”“wk”。 */
  readonly shortLabel: string;
  /** 只有配额窗口画进度条，余额沿用原生摘要的纯文字样式。 */
  readonly meter: { readonly percent: number; readonly tone?: string } | null;
}

export interface PinnedGroupView {
  readonly key: string;
  readonly serverId: string;
  readonly hostLabel: string;
  readonly providerId: string;
  readonly providerLabel: string;
  readonly values: readonly PinnedValueView[];
}

export interface HostUsageEntry {
  readonly host: HostView;
  readonly payload: UsagePayload | undefined;
}

export function pinKey(pin: UsagePin): string {
  return `${pin.serverId}\u0000${pin.providerId}\u0000${pin.kind}\u0000${pin.readingId}`;
}

export function samePin(left: UsagePin, right: UsagePin): boolean {
  return pinKey(left) === pinKey(right);
}

export function windowPin(
  serverId: string,
  providerId: string,
  quotaWindow: UsageWindow,
): UsagePin {
  return {
    serverId,
    providerId,
    kind: "window",
    readingId: quotaWindow.id,
  };
}

export function balancePin(
  serverId: string,
  providerId: string,
  balance: UsageBalance,
): UsagePin {
  return {
    serverId,
    providerId,
    kind: "balance",
    readingId: balance.id,
  };
}

export function isPinned(pins: readonly UsagePin[], target: UsagePin): boolean {
  return pins.some((pin) => samePin(pin, target));
}

/**
 * 按传给开关的目标状态增删固定项。数组只记录选了哪些读数；左下角展示时会按
 * 弹窗里的主机、provider 和读数顺序重新排列，所以这里的新增顺序不影响排版。
 */
export function setPinEnabled(
  pins: readonly UsagePin[],
  target: UsagePin,
  enabled: boolean,
): UsagePin[] {
  const exists = isPinned(pins, target);
  if (enabled) {
    return exists ? [...pins] : [...pins, target];
  }
  return exists ? pins.filter((pin) => !samePin(pin, target)) : [...pins];
}

export function windowCanPin(quotaWindow: UsageWindow): boolean {
  return windowUsedPercent(quotaWindow.usedPct, quotaWindow.remainingPct) !== null;
}

export function balanceCanPin(balance: UsageBalance): boolean {
  return balanceShortText(balance) !== null;
}

function pinnedWindowValue(pin: UsagePin, quotaWindow: UsageWindow): PinnedValueView | null {
  const percent = windowUsedPercent(quotaWindow.usedPct, quotaWindow.remainingPct);
  const display = windowDisplayUsedPercent(quotaWindow.usedPct, quotaWindow.remainingPct);
  if (percent === null || display === null) return null;
  const shortLabel = quotaWindow.shortLabel ?? quotaWindow.label;
  return {
    key: pinKey(pin),
    readingLabel: quotaWindow.label,
    valueText: formatPercent(display),
    shortLabel,
    meter: { percent, tone: quotaWindow.tone },
  };
}

function pinnedBalanceValue(pin: UsagePin, balance: UsageBalance): PinnedValueView | null {
  const valueText = balanceShortText(balance);
  if (valueText === null) return null;
  // 余额沿用原生摘要：只显示紧凑金额，不画进度条。
  return {
    key: pinKey(pin),
    readingLabel: balance.label,
    valueText,
    shortLabel: balance.shortLabel ?? balance.label,
    meter: null,
  };
}

/**
 * 组装侧边栏摘要里的固定读数，顺序始终跟「全部主机用量」弹窗一致：
 * 主机按列表顺序 → 每台主机内 provider 按接口返回顺序 → 每个 provider 内先配额窗口
 * （按 windows 顺序）后余额（按 balances 顺序）。pins 只决定选哪些读数，
 * 不决定先后，所以后来 pin 的项也会落在弹窗里应在的位置。
 */
export function buildPinnedGroups(
  entries: readonly HostUsageEntry[],
  pins: readonly UsagePin[],
): PinnedGroupView[] {
  const groups: PinnedGroupView[] = [];

  for (const entry of entries) {
    const serverId = entry.host.serverId;
    for (const provider of entry.payload?.providers ?? []) {
      const values: PinnedValueView[] = [];
      for (const quotaWindow of provider.windows) {
        const pin = windowPin(serverId, provider.providerId, quotaWindow);
        if (!isPinned(pins, pin)) continue;
        const value = pinnedWindowValue(pin, quotaWindow);
        if (value) values.push(value);
      }
      for (const balance of provider.balances ?? []) {
        const pin = balancePin(serverId, provider.providerId, balance);
        if (!isPinned(pins, pin)) continue;
        const value = pinnedBalanceValue(pin, balance);
        if (value) values.push(value);
      }
      if (values.length === 0) continue;
      groups.push({
        key: `${serverId}\u0000${provider.providerId}`,
        serverId,
        hostLabel: entry.host.label,
        providerId: provider.providerId,
        providerLabel: provider.displayName,
        values,
      });
    }
  }
  return groups;
}


/**
 * Paseo 的默认摘要规则：每个 provider 选 summary=true 的窗口；没有标记时取第一个
 * 有百分比的窗口。只有用户没自定义过固定项（pins === null）时才用这套默认值。
 */
export function buildDefaultPins(entries: readonly HostUsageEntry[]): UsagePin[] {
  const pins: UsagePin[] = [];
  for (const entry of entries) {
    for (const provider of entry.payload?.providers ?? []) {
      const pinnable = provider.windows.filter(windowCanPin);
      const marked = pinnable.filter((quotaWindow) => quotaWindow.summary === true);
      const chosen = marked.length > 0 ? marked : pinnable.slice(0, 1);
      for (const quotaWindow of chosen) {
        pins.push(windowPin(entry.host.serverId, provider.providerId, quotaWindow));
      }
    }
  }
  return pins;
}

export function buildDefaultGroups(entries: readonly HostUsageEntry[]): PinnedGroupView[] {
  return buildPinnedGroups(entries, buildDefaultPins(entries));
}
