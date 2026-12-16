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

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** 倒计时最多显示两级，单位直接对应 i18n 里的 reading.duration.*。 */
export type DurationUnit = "days" | "hours" | "minutes";

export interface DurationPart {
  readonly unit: DurationUnit;
  readonly value: number;
}

export type ResetCountdown =
  | { readonly kind: "now" }
  | { readonly kind: "remaining"; readonly parts: readonly DurationPart[] };

/**
 * 把重置时间到现在的剩余时长拆成和 Paseo 原生一样的显示片段：
 * - 只剩不到一天时显示“小时 + 分钟”，不足一小时只显示分钟；
 * - 超过一天显示“天 + 小时”，整小时为 0 时只显示天；
 * - 正好 24 小时整单独显示“24 小时”，不写“1 天”；
 * - 已经到点返回 kind: "now"，由调用方根据数据是否保留决定文案；
 * - 无效时间返回 null，调用方不显示倒计时。
 */
export function describeResetCountdown(
  iso: string | null | undefined,
  nowMs: number = Date.now(),
): ResetCountdown | null {
  if (!iso) return null;
  const resetsAtMs = Date.parse(iso);
  if (!Number.isFinite(resetsAtMs)) return null;
  const remainingMs = resetsAtMs - nowMs;
  if (remainingMs <= 0) return { kind: "now" };
  const days = Math.floor(remainingMs / DAY_MS);
  const hours = Math.floor((remainingMs % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((remainingMs % HOUR_MS) / MINUTE_MS);
  if (days === 1 && hours === 0) {
    return { kind: "remaining", parts: [{ unit: "hours", value: 24 }] };
  }
  if (days > 0) {
    return {
      kind: "remaining",
      parts:
        hours > 0
          ? [
              { unit: "days", value: days },
              { unit: "hours", value: hours },
            ]
          : [{ unit: "days", value: days }],
    };
  }
  if (hours > 0) {
    return {
      kind: "remaining",
      parts:
        minutes > 0
          ? [
              { unit: "hours", value: hours },
              { unit: "minutes", value: minutes },
            ]
          : [{ unit: "hours", value: hours }],
    };
  }
  // 不到一分钟时和原生一样显示“0 分钟”，不额外写秒。
  return { kind: "remaining", parts: [{ unit: "minutes", value: minutes }] };
}

/** 重置时刻的三种展示形态：当天只给时分，一周内带星期，更远带日期。 */
export type ResetClock =
  | { readonly kind: "time"; readonly time: string }
  | { readonly kind: "weekday"; readonly weekday: string; readonly time: string }
  | { readonly kind: "date"; readonly date: string; readonly time: string };

const ZH_WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const EN_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function usesChineseLocale(locale: string): boolean {
  return locale.toLowerCase().startsWith("zh");
}

/** 按本地日历日算相差几天；和原生一样避开夏令时导致的 23/25 小时误差。 */
export function localCalendarDaysBetween(fromMs: number, toMs: number): number {
  const from = new Date(fromMs);
  const to = new Date(toMs);
  const utcMidnight = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((utcMidnight(to) - utcMidnight(from)) / DAY_MS);
}

function formatClockTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 还原 Paseo 原生重置时刻的显示：当天“13:40”，未来 1–6 个本地日历日显示
 * “周四 02:00”，超过 6 天带日期。已经过期的重置时间返回 null，和原生一致。
 * 星期和月份用固定映射而不是 Intl，避免桌面端与移动端的本地化数据不一致。
 */
export function describeResetClock(
  iso: string | null | undefined,
  nowMs: number = Date.now(),
  locale: string = "en",
): ResetClock | null {
  if (!iso) return null;
  const date = new Date(iso);
  const targetMs = date.getTime();
  if (!Number.isFinite(targetMs) || targetMs <= nowMs) return null;
  const time = formatClockTime(date);
  const days = localCalendarDaysBetween(nowMs, targetMs);
  if (days === 0) return { kind: "time", time };
  const chinese = usesChineseLocale(locale);
  const weekday = chinese ? ZH_WEEKDAYS[date.getDay()] : EN_WEEKDAYS[date.getDay()];
  if (days <= 6) return { kind: "weekday", weekday, time };
  const dateLabel = chinese
    ? `${date.getMonth() + 1}月${date.getDate()}日${weekday}`
    : `${weekday}, ${EN_MONTHS[date.getMonth()]} ${date.getDate()}`;
  return { kind: "date", date: dateLabel, time };
}

/** 一次用量预测的结论；字段含义和 Paseo 原生 usagePace 完全一致。 */
export type UsagePace =
  | { readonly kind: "unknown" }
  | { readonly kind: "reached" }
  | { readonly kind: "runsOut"; readonly at: string }
  | { readonly kind: "tight" }
  | { readonly kind: "onTrack" };

/** 预测只依赖窗口里这几个可空字段，单独抽出来便于单测。 */
export interface UsagePaceWindow {
  readonly usedPct?: number | null;
  readonly remainingPct?: number | null;
  readonly resetsAt?: string | null;
  readonly durationSeconds?: number | null;
  readonly runsOutAt?: string | null;
}

/**
 * 按 Paseo 原生 usagePace 的口径预测额度会不会在重置前用尽：
 * - forecastAt 是这份读数生成的时间，必须传入；离线或旧缓存传 null 直接视为未知；
 * - 已经到重置时间或读数无效时返回 unknown；
 * - 已用 >= 100% 返回 reached；
 * - 数据源直接给的 runsOutAt 早于重置时间时优先采用，否则忽略；
 * - 否则按“从本窗口开始到 forecastAt 为止的平均消耗速度”外推到 100%，
 *   超过 100% 就给出用尽时间，预计最终用量 >= 90% 记为 tight；
 * - 样本太短（至少 1 分钟，且至少占窗口 1%，最长按 1 小时）不预测，避免刚重置
 *   时的一点点用量算出离谱结果。这些阈值都来自原生实现，不是本插件另定的。
 */
export function usagePace(
  window: UsagePaceWindow,
  forecastAt: string | null | undefined,
  nowMs: number = Date.now(),
): UsagePace {
  // 原生约定 forecastAt 为 null 表示不能预测（离线、旧缓存或刷新失败）。
  if (forecastAt === null || forecastAt === undefined) return { kind: "unknown" };

  const resetsAtMs = Date.parse(window.resetsAt ?? "");
  if (resetsAtMs <= nowMs) return { kind: "unknown" };

  const used = windowDisplayUsedPercent(window.usedPct, window.remainingPct);
  if (used !== null && used >= 100) return { kind: "reached" };

  const suppliedRunsOutAt = window.runsOutAt;
  const suppliedRunsOutMs = Date.parse(suppliedRunsOutAt ?? "");
  if (
    suppliedRunsOutAt &&
    Number.isFinite(suppliedRunsOutMs) &&
    (!Number.isFinite(resetsAtMs) || suppliedRunsOutMs < resetsAtMs)
  ) {
    return { kind: "runsOut", at: suppliedRunsOutAt };
  }

  const durationMs = 1000 * (window.durationSeconds ?? 0);
  const forecastMs = Date.parse(forecastAt);
  const sinceWindowStart = forecastMs - (resetsAtMs - durationMs);
  const minSampleMs = Math.max(60_000, Math.min(0.01 * durationMs, 3_600_000));

  if (
    used === null ||
    !Number.isFinite(used) ||
    used < 0 ||
    !Number.isFinite(sinceWindowStart) ||
    forecastMs >= resetsAtMs ||
    sinceWindowStart < minSampleMs
  ) {
    return { kind: "unknown" };
  }

  const projectedTotalPctByReset = (used / sinceWindowStart) * durationMs;
  if (projectedTotalPctByReset > 100) {
    const at = new Date(forecastMs + ((100 - used) / used) * sinceWindowStart).toISOString();
    return { kind: "runsOut", at };
  }
  return { kind: projectedTotalPctByReset >= 90 ? "tight" : "onTrack" };
}

/**
 * 把倒计时、重置时刻和预测文案拼成原生那样的点分隔一行；
 * 空片段直接略过，没有任何可显示内容时返回 null。
 */
export function joinDatapoints(parts: readonly (string | null | undefined)[]): string | null {
  const visible = parts.filter(
    (part): part is string => typeof part === "string" && part.length > 0,
  );
  return visible.length === 0 ? null : visible.join(" · ");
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
