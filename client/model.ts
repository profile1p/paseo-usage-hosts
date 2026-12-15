/**
 * 把“已用百分比”统一成 0–100 的数字。Paseo 的用量报告不同来源可能只给
 * usedPct 或只给 remainingPct，UI 需要同一种口径才能比较和画进度条。
 */
export function windowDisplayUsedPercent(
  usedPct: number | null | undefined,
  remainingPct: number | null | undefined,
): number | null {
  if (typeof usedPct === "number" && Number.isFinite(usedPct)) {
    return usedPct;
  }
  if (typeof remainingPct === "number" && Number.isFinite(remainingPct)) {
    return 100 - remainingPct;
  }
  return null;
}

export function windowUsedPercent(
  usedPct: number | null | undefined,
  remainingPct: number | null | undefined,
): number | null {
  const value = windowDisplayUsedPercent(usedPct, remainingPct);
  return value === null ? null : clampPercent(value);
}

/** 进度条只接受 0–100，超过额度的读数在条上封顶，但文字仍保留真实值。 */
export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** 余额的百分比只在存在总额且能反推出已用量时才有意义，否则返回 null。 */
export function balanceUsedPercent(balance: {
  used?: number | null;
  remaining?: number | null;
  limit?: number | null;
}): number | null {
  const { used, remaining, limit } = balance;
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit <= 0) {
    return null;
  }
  if (typeof used === "number" && Number.isFinite(used)) {
    return clampPercent((used / limit) * 100);
  }
  if (typeof remaining === "number" && Number.isFinite(remaining)) {
    return clampPercent(100 - (remaining / limit) * 100);
  }
  return null;
}

/** 百分比显示成整数或一位小数，避免把 33.33333% 这类噪声带给用户。 */
export function formatPercent(value: number): string {
  if (Number.isInteger(value)) {
    return `${value}%`;
  }
  return `${value.toFixed(1).replace(/\.0$/, "")}%`;
}

/**
 * 数值金额保留合理精度：美元统一两位小数；tokens、credits、requests
 * 去掉无意义的尾随 0，同时保证很大的数仍可读。
 */
export function formatBalanceAmount(value: number, unit: string): string {
  if (!Number.isFinite(value)) {
    return "—";
  }
  if (unit === "usd") {
    return `$${value.toFixed(2)}`;
  }
  const rounded = Number(value.toFixed(2));
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** 统一余额单位文案。未知单位原样显示，避免把新单位的含义猜错。 */
export function balanceUnitLabel(unit: string): string {
  switch (unit) {
    case "usd":
      return "USD";
    case "credits":
      return "credits";
    case "requests":
      return "requests";
    case "tokens":
      return "tokens";
    default:
      return unit;
  }
}

/** 侧边栏宽度很窄，余额只保留能一眼读出的短格式。 */
export function formatShortAmount(value: number, unit: string): string {
  if (!Number.isFinite(value)) return "—";
  if (unit === "usd") {
    return `$${Number(value.toFixed(2))}`;
  }
  const abs = Math.abs(value);
  if (abs >= 10_000) {
    return `${Number((value / 1000).toFixed(1))}k`;
  }
  return String(Number(value.toFixed(2)));
}

/**
 * 和 Paseo 原生用量摘要保持同一口径：有总额时显示“已用/总额”，只有余额时显示余额。
 * 没有任何可展示的数值就返回 null，调用方据此不提供固定入口。
 */
export function balanceShortText(balance: {
  used?: number | null;
  remaining?: number | null;
  limit?: number | null;
  unit: string;
}): string | null {
  const { used, remaining, limit, unit } = balance;
  if (typeof limit === "number" && Number.isFinite(limit) && limit > 0) {
    const usedValue =
      typeof used === "number" && Number.isFinite(used)
        ? used
        : typeof remaining === "number" && Number.isFinite(remaining)
          ? limit - remaining
          : null;
    if (usedValue !== null) {
      return `${formatShortAmount(usedValue, unit)}/${formatShortAmount(limit, unit)}`;
    }
  }
  if (typeof remaining === "number" && Number.isFinite(remaining)) {
    return formatShortAmount(remaining, unit);
  }
  if (typeof used === "number" && Number.isFinite(used)) {
    return formatShortAmount(used, unit);
  }
  return null;
}

/**
 * 重置时间用本地时间显示成“月/日 时:分”；同一天则只显示“时:分”。
 * 不依赖 Intl 的 locale 数据，移动端和 Web 上结果一致。
 */
export function formatResetTime(iso: string | null | undefined, now = new Date()): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}

/**
 * 报告读取失败时只展示错误消息，不把空对象或 undefined 露给用户；
 * 没有可用消息时用调用方传入的已翻译兜底文案。
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}
