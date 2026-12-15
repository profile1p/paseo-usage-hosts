/** 与 Paseo 原生用量摘要一致：正常情况下每 5 分钟轮询一次。 */
export const USAGE_POLL_INTERVAL_MS = 5 * 60_000;
/** 有来源报错时缩短到 1 分钟重试，同样沿用原生口径。 */
export const USAGE_POLL_ERROR_INTERVAL_MS = 60_000;
/** 轮询回调的最短等待时间，避免时间计算误差导致立即连环请求。 */
export const MIN_USAGE_POLL_DELAY_MS = 1_000;

export interface UsagePollState {
  readonly data: { readonly providers: readonly { readonly status: string }[] } | undefined;
  readonly status: string;
  readonly dataUpdatedAt: number;
  readonly errorUpdatedAt: number;
}

/**
 * 计算下一次定时轮询还要等多久。和原生一样从最近一次完成读取的时间算起，而不是从
 * “重新变可见”的时刻算起：频繁切换页面或开关弹窗不会把原本的刷新节奏往后推。
 */
export function nextUsagePollDelayMs(state: UsagePollState, now = Date.now()): number {
  const hasFailedProvider =
    state.data?.providers.some((provider) => provider.status === "error") === true;
  const interval =
    state.status === "error" || hasFailedProvider
      ? USAGE_POLL_ERROR_INTERVAL_MS
      : USAGE_POLL_INTERVAL_MS;
  const updatedAt = Math.max(state.dataUpdatedAt, state.errorUpdatedAt);
  const scheduled = updatedAt <= 0 ? interval : interval - (now - updatedAt);
  return Math.max(MIN_USAGE_POLL_DELAY_MS, scheduled);
}
