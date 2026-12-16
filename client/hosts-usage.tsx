import {
  useSettings,
  useTranslation,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Easing,
  Pressable,
  Text,
  View,
  type LayoutChangeEvent,
  type PanResponderInstance,
} from "react-native";
import { usagePinsSettings, type UsagePin } from "../shared/settings";
import {
  ALL_HOSTS_USAGE_QUERY_KEY,
  useHostUsageQueries,
  useHostViews,
  type HostView,
  type ProviderUsage,
  type UsageBalance,
  type UsageDetail,
  type UsageWindow,
} from "./data";
import {
  balanceUnitLabel,
  balanceUsedPercent,
  describeResetClock,
  describeResetCountdown,
  errorMessage,
  formatBalanceAmount,
  formatPercent,
  joinDatapoints,
  usagePace,
  windowUsedPercent,
  type DurationPart,
  type ResetClock,
  type UsagePace,
} from "./model";
import { messages } from "./messages";
import {
  balanceCanPin,
  balancePin,
  buildDefaultPins,
  isPinned,
  setPinEnabled,
  windowCanPin,
  windowPin,
} from "./pin-model";
import {
  EMPTY_HOST_ORDER,
  EMPTY_PROVIDER_ORDERS,
  orderProvidersForHost,
  sortByPreferredOrder,
} from "./order";
import { useAppActive } from "./use-app-active";
import { useMinuteTick } from "./use-minute-tick";
import {
  useVerticalDragReorder,
  type VerticalDragItemStyle,
} from "./use-vertical-drag";
const REFRESH_STATE_IDLE = { disabled: false };
const REFRESH_STATE_BUSY = { disabled: true };
/** 刷新图标转一圈的时长；点击后的最短反馈时长也取这个值，正好转满一圈。 */
const REFRESH_SPIN_DURATION_MS = 800;
const REFRESH_MIN_FEEDBACK_MS = REFRESH_SPIN_DURATION_MS;

/** 主机连接状态到翻译键的映射；未知状态原样显示。 */
const HOST_STATUS_KEYS = {
  online: "host.status.online",
  connecting: "host.status.connecting",
  offline: "host.status.offline",
  error: "host.status.error",
  idle: "host.status.idle",
} as const;

/**
 * 刷新中的图标会匀速旋转，提示请求还在进行。停下时如果正好在半圈，会继续把这
 * 一圈转完再归零，避免图标突然跳回起始角度。使用 JS 驱动而不是原生驱动，和本文件
 * 里的拖动动画保持一致，在桌面端与 Web 端都能工作。
 */
function RefreshIcon({
  refreshing,
  size,
  color,
}: {
  refreshing: boolean;
  size: number;
  color: string;
}) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (refreshing) {
      spin.stopAnimation();
      spin.setValue(0);
      const loop = Animated.loop(
        Animated.timing(spin, {
          toValue: 1,
          duration: REFRESH_SPIN_DURATION_MS,
          easing: Easing.linear,
          useNativeDriver: false,
        }),
      );
      loop.start();
      return () => {
        loop.stop();
      };
    }
    // 不在刷新中：把上一圈剩下的角度补完再归零；没有剩余角度时直接停在原位。
    spin.stopAnimation((value) => {
      if (value <= 0.001 || value >= 0.999) {
        spin.setValue(0);
        return;
      }
      Animated.timing(spin, {
        toValue: 1,
        duration: Math.max(1, Math.round(REFRESH_SPIN_DURATION_MS * (1 - value))),
        easing: Easing.linear,
        useNativeDriver: false,
      }).start(() => spin.setValue(0));
    });
  }, [refreshing, spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <Icon name="RefreshCw" size={size} color={color} />
    </Animated.View>
  );
}

function providerToneColor(theme: PluginSurfaceProps["theme"], tone: string | undefined): string {
  switch (tone) {
    case "danger":
      return theme.colors.statusDanger;
    case "warning":
      return theme.colors.statusWarning;
    case "ok":
      return theme.colors.statusSuccess;
    default:
      return theme.colors.accent;
  }
}

function hostStatusColor(theme: PluginSurfaceProps["theme"], status: string): string {
  switch (status) {
    case "online":
      return theme.colors.statusSuccess;
    case "error":
      return theme.colors.statusDanger;
    case "connecting":
      return theme.colors.accent;
    default:
      return theme.colors.foregroundMuted;
  }
}

function amountWithUnit(value: number, unit: string): string {
  const amount = formatBalanceAmount(value, unit);
  return unit === "usd" ? amount : `${amount} ${balanceUnitLabel(unit)}`;
}

/**
 * Paseo 自带用量面板的行尾 pushpin：未固定是描边，固定后是实心。
 * 插件图标只能用内联 SVG，这里沿用同一份 Lucide pin 路径，保持和原生一致。
 */
const PIN_PATH =
  "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z";
const PIN_OUTLINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${PIN_PATH}"/></svg>`;
const PIN_FILLED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="${PIN_PATH}"/></svg>`;

/** 行尾固定开关所需的状态；读不到可展示数值时整行为 null，与原生一样不显示图标。 */
type RowPin = {
  readonly pinned: boolean;
  readonly disabled: boolean;
  readonly label: string;
  readonly onToggle: () => void;
};

/**
 * 行尾的固定开关。视觉和读屏语义对齐 Paseo 原生用量：固定后实心、未固定描边；
 * 设置还在加载或上一次保存没结束时禁用，避免用旧列表覆盖上一次修改。
 */
function PinToggle({
  pinned,
  disabled,
  label,
  theme,
  onToggle,
}: {
  pinned: boolean;
  disabled: boolean;
  label: string;
  theme: PluginSurfaceProps["theme"];
  onToggle: () => void;
}) {
  const { t } = useTranslation(messages);
  const actionLabel = pinned
    ? t("pin.unpin", { name: label })
    : t("pin.pin", { name: label });
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={actionLabel}
      accessibilityState={{ checked: pinned, disabled }}
      disabled={disabled}
      hitSlop={6}
      onPress={onToggle}
      style={({ pressed }) => ({
        padding: 2,
        borderRadius: 6,
        opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <Icon
        icon={{ svg: pinned ? PIN_FILLED_SVG : PIN_OUTLINE_SVG }}
        size={14}
        color={pinned ? theme.colors.foreground : theme.colors.foregroundMuted}
      />
    </Pressable>
  );
}

/**
 * 卡片标题前的拖动手柄。只有手柄本身接管拖拽手势，点标题栏仍然是折叠/展开，
 * 弹窗的滚动和底部抽屉也不会中途把拖动抢走。
 */
function DragHandle({
  id,
  label,
  createResponder,
  dragging,
  theme,
  size,
}: {
  id: string;
  label: string;
  createResponder: (id: string) => PanResponderInstance;
  dragging: boolean;
  theme: PluginSurfaceProps["theme"];
  size: number;
}) {
  const { t } = useTranslation(messages);
  const responder = useMemo(() => createResponder(id), [createResponder, id]);
  return (
    <View
      {...responder.panHandlers}
      accessibilityRole="button"
      accessibilityLabel={t("drag.handle", { name: label })}
      style={{
        width: 24,
        height: 24,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 6,
        backgroundColor: dragging ? theme.colors.surface1 : undefined,
      }}
    >
      <Icon
        name="GripVertical"
        size={size}
        color={dragging ? theme.colors.accent : theme.colors.foregroundMuted}
      />
    </View>
  );
}

type AppTranslation = ReturnType<typeof useTranslation<typeof messages.resources.en>>;
type TranslateFn = AppTranslation["t"];

/** 把倒计时的片段按当前语言拼成“4小时6分钟”或“4h 6m”，最多两级。 */
function formatCountdownDuration(parts: readonly DurationPart[], t: TranslateFn): string {
  const labels = parts.map((part) => t(`reading.duration.${part.unit}`, { value: part.value }));
  if (labels.length === 1) return labels[0]!;
  return t("reading.duration.pair", { first: labels[0]!, second: labels[1]! });
}

/**
 * 重置倒计时文案，口径对齐原生 formatResetLabel：
 * 数据是离线或失败后保留的旧读数时，到点写“重置时间已过”；
 * 在线数据到点写“正在重置”；否则写“将在 X后重置”。
 */
function formatResetCountdownLabel(
  resetsAt: string | null | undefined,
  nowMs: number,
  retained: boolean,
  t: TranslateFn,
): string | null {
  const countdown = describeResetCountdown(resetsAt, nowMs);
  if (!countdown) return null;
  if (countdown.kind === "now") {
    return retained ? t("reading.timing.resetTimePassed") : t("reading.timing.resettingNow");
  }
  return t("reading.timing.resetsIn", { duration: formatCountdownDuration(countdown.parts, t) });
}

/** 把结构化重置时刻翻成“13:40”“周四 02:00”或“12月17日周四 02:00”。 */
function formatResetClockLabel(clock: ResetClock, t: TranslateFn): string {
  switch (clock.kind) {
    case "time":
      return clock.time;
    case "weekday":
      return t("reading.timing.resetsAtWeekday", { weekday: clock.weekday, time: clock.time });
    case "date":
      return t("reading.timing.resetsAtDate", { date: clock.date, time: clock.time });
  }
}

/** 预测结论对应的提示文案和进度条色调；label 可以为空（偏紧时只换颜色）。 */
type PaceDisplay = {
  readonly label: string | null;
  readonly tone: "danger" | "warning" | "default";
};

/**
 * 把 usagePace 的结果翻成界面文案，判断顺序与 Paseo 原生一致：
 * - 已到上限 → “已达到上限”；
 * - 预测会提前用尽：预测时间已过显示“额度可能已用完”，否则显示“将在 <时间> 用尽”；
 * - 预计偏紧只把进度条调成 warning，正常和无法预测时不加文字。
 */
function describePaceDisplay(
  pace: UsagePace,
  nowMs: number,
  locale: string,
  t: TranslateFn,
): PaceDisplay | null {
  switch (pace.kind) {
    case "reached":
      return { label: t("reading.timing.limitReached"), tone: "danger" };
    case "runsOut": {
      const atMs = Date.parse(pace.at);
      if (!Number.isFinite(atMs)) return null;
      if (atMs <= nowMs) {
        return { label: t("reading.timing.mayHaveRunOut"), tone: "danger" };
      }
      const clock = describeResetClock(pace.at, nowMs, locale);
      if (!clock) return null;
      return {
        label: t("reading.timing.runsOutAt", { time: formatResetClockLabel(clock, t) }),
        tone: "danger",
      };
    }
    case "tight":
      return { label: null, tone: "warning" };
    case "onTrack":
      return { label: null, tone: "default" };
    case "unknown":
      return null;
  }
}

/**
 * 预测结果比数据源自带的色调更紧急时才覆盖（用尽/到上限 → danger，偏紧 → warning），
 * 这样正常的绿色额度条不会因为“预测正常”被改掉颜色。
 */
function windowToneWithPace(
  windowTone: UsageWindow["tone"],
  paceDisplay: PaceDisplay | null,
): UsageWindow["tone"] {
  if (paceDisplay?.tone === "danger") return "danger";
  if (paceDisplay?.tone === "warning") return "warning";
  return windowTone;
}

/** 单条窗口配额：已用/剩余百分比、进度条，以及倒计时、重置时刻和预测用尽时间。 */
function WindowRow({
  quotaWindow,
  pin,
  nowMs,
  forecastAt,
  retained,
  theme,
  styles,
}: {
  quotaWindow: UsageWindow;
  pin: RowPin | null;
  /** 当前分钟时间戳，用来让倒计时和“预测时间是否已过”按分钟更新。 */
  nowMs: number;
  /** 这份读数生成的时间；离线、刷新失败或没有数据时为 null，不显示预测。 */
  forecastAt: string | null;
  /** 是否属于离线或失败后保留的旧读数，决定到点文案写“正在重置”还是“重置时间已过”。 */
  retained: boolean;
  theme: PluginSurfaceProps["theme"];
  styles: ReturnType<typeof createStyles>;
}) {
  const { t, locale } = useTranslation(messages);
  const used =
    typeof quotaWindow.usedPct === "number"
      ? quotaWindow.usedPct
      : typeof quotaWindow.remainingPct === "number"
        ? 100 - quotaWindow.remainingPct
        : null;
  const remaining =
    typeof quotaWindow.remainingPct === "number"
      ? quotaWindow.remainingPct
      : typeof quotaWindow.usedPct === "number"
        ? 100 - quotaWindow.usedPct
        : null;
  const barPercent = windowUsedPercent(quotaWindow.usedPct, quotaWindow.remainingPct);
  const pace = usagePace(quotaWindow, forecastAt, nowMs);
  const paceDisplay = describePaceDisplay(pace, nowMs, locale, t);
  const toneColor = providerToneColor(theme, windowToneWithPace(quotaWindow.tone, paceDisplay));
  const countdownLabel = formatResetCountdownLabel(quotaWindow.resetsAt, nowMs, retained, t);
  const resetClock = describeResetClock(quotaWindow.resetsAt, nowMs, locale);
  const resetClockLabel = resetClock ? formatResetClockLabel(resetClock, t) : null;
  // 和原生一样把“还有多久重置 · 具体重置时刻 · 预计用尽时间”拼成一行，没有的片段自动略过。
  const datapoints = joinDatapoints([countdownLabel, resetClockLabel, paceDisplay?.label]);
  const readingText = [
    used === null ? "" : t("reading.usedPercent", { percent: formatPercent(used) }),
    remaining === null
      ? ""
      : t("reading.remainingPercent", { percent: formatPercent(remaining) }),
  ]
    .filter((part) => part.length > 0)
    .join(" · ");

  return (
    <View style={styles.readingRow}>
      <View style={styles.readingHeader}>
        <Text style={styles.readingLabel}>{quotaWindow.label}</Text>
        <View style={styles.readingTrailing}>
          <Text style={styles.readingValue}>{readingText}</Text>
          {pin ? (
            <PinToggle
              pinned={pin.pinned}
              disabled={pin.disabled}
              label={pin.label}
              theme={theme}
              onToggle={pin.onToggle}
            />
          ) : null}
        </View>
      </View>
      {barPercent === null ? null : (
        <View style={styles.barTrack}>
          <View style={[styles.barFill, { flex: barPercent, backgroundColor: toneColor }]} />
          <View style={{ flex: 100 - barPercent }} />
        </View>
      )}
      {datapoints === null ? null : <Text style={styles.hint}>{datapoints}</Text>}
    </View>
  );
}

/** 余额类读数：有总额时带进度条，没有总额时只显示金额本身。 */
function BalanceRow({
  balance,
  pin,
  nowMs,
  retained,
  theme,
  styles,
}: {
  balance: UsageBalance;
  pin: RowPin | null;
  /** 当前分钟时间戳，用来让倒计时按分钟更新。 */
  nowMs: number;
  /** 离线或刷新失败保留的旧读数到点后显示“重置时间已过”。 */
  retained: boolean;
  theme: PluginSurfaceProps["theme"];
  styles: ReturnType<typeof createStyles>;
}) {
  const { t, locale } = useTranslation(messages);
  const usedPercent = balanceUsedPercent(balance);
  const parts: string[] = [];
  if (typeof balance.remaining === "number") {
    parts.push(
      t("reading.remainingAmount", {
        amount: amountWithUnit(balance.remaining, balance.unit),
      }),
    );
  } else if (typeof balance.used === "number" && typeof balance.limit === "number") {
    parts.push(
      t("reading.usedOfLimit", {
        used: amountWithUnit(balance.used, balance.unit),
        limit: amountWithUnit(balance.limit, balance.unit),
      }),
    );
  } else if (typeof balance.used === "number") {
    parts.push(t("reading.usedAmount", { amount: amountWithUnit(balance.used, balance.unit) }));
  } else if (typeof balance.limit === "number") {
    parts.push(t("reading.limitAmount", { amount: amountWithUnit(balance.limit, balance.unit) }));
  }
  // 余额没有消耗速度，原生也只显示倒计时和重置时刻，不做用尽预测。
  const countdownLabel = formatResetCountdownLabel(balance.resetsAt, nowMs, retained, t);
  const resetClock = describeResetClock(balance.resetsAt, nowMs, locale);
  const resetClockLabel = resetClock ? formatResetClockLabel(resetClock, t) : null;
  const datapoints = joinDatapoints([countdownLabel, resetClockLabel]);
  const toneColor = providerToneColor(theme, balance.tone);

  return (
    <View style={styles.readingRow}>
      <View style={styles.readingHeader}>
        <Text style={styles.readingLabel}>{balance.label}</Text>
        <View style={styles.readingTrailing}>
          <Text style={styles.readingValue}>{parts.join(" · ")}</Text>
          {pin ? (
            <PinToggle
              pinned={pin.pinned}
              disabled={pin.disabled}
              label={pin.label}
              theme={theme}
              onToggle={pin.onToggle}
            />
          ) : null}
        </View>
      </View>
      {usedPercent === null ? null : (
        <View style={styles.barTrack}>
          <View style={[styles.barFill, { flex: usedPercent, backgroundColor: toneColor }]} />
          <View style={{ flex: 100 - usedPercent }} />
        </View>
      )}
      {datapoints === null ? null : <Text style={styles.hint}>{datapoints}</Text>}
    </View>
  );
}

function DetailRow({
  detail,
  theme,
  styles,
}: {
  detail: UsageDetail;
  theme: PluginSurfaceProps["theme"];
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{detail.label}</Text>
      <Text style={[styles.detailValue, { color: providerToneColor(theme, detail.tone) }]}>
        {detail.value}
      </Text>
    </View>
  );
}

/** 一个 provider 的卡片：保留 Paseo 已聚合好的窗口、余额、费率和错误。 */
function ProviderCard({
  serverId,
  hostLabel,
  provider,
  pins,
  pinsDisabled,
  onTogglePin,
  dragHandle,
  dragging,
  dragStyle,
  onLayout,
  nowMs,
  forecastAt,
  retained,
  theme,
  styles,
}: {
  serverId: string;
  hostLabel: string;
  provider: ProviderUsage;
  pins: readonly UsagePin[];
  pinsDisabled: boolean;
  onTogglePin: (target: UsagePin, enabled: boolean) => void;
  dragHandle: ReactNode;
  dragging: boolean;
  dragStyle: VerticalDragItemStyle;
  onLayout: (event: LayoutChangeEvent) => void;
  /** 当前分钟时间戳，所有读数行共用同一个时钟。 */
  nowMs: number;
  /** 这个来源这份读数的时间；不能预测时为 null。 */
  forecastAt: string | null;
  /** 是否为离线或刷新失败后保留的旧读数。 */
  retained: boolean;
  theme: PluginSurfaceProps["theme"];
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useTranslation(messages);
  const windows = provider.windows ?? [];
  const balances = provider.balances ?? [];
  const details = provider.details ?? [];
  const hasReadings = windows.length > 0 || balances.length > 0 || details.length > 0;

  return (
    <Animated.View
      onLayout={onLayout}
      style={[styles.providerCard, dragging ? styles.itemDragging : null, dragStyle]}
    >
      <View style={styles.providerHeader}>
        {dragHandle}
        <View style={styles.providerIdentity}>
          <Text style={styles.providerName}>{provider.displayName}</Text>
          {provider.planLabel ? <Text style={styles.planChip}>{provider.planLabel}</Text> : null}
        </View>
        {provider.status === "available" ? null : (
          <Text style={styles.errorText}>{provider.error ?? t("provider.unavailable")}</Text>
        )}
      </View>
      {windows.length > 0 ? (
        <View style={styles.readings}>
          {windows.map((quotaWindow) => {
            const target = windowPin(serverId, provider.providerId, quotaWindow);
            const pinned = isPinned(pins, target);
            return (
              <WindowRow
                key={quotaWindow.id}
                quotaWindow={quotaWindow}
                pin={
                  windowCanPin(quotaWindow)
                    ? {
                        pinned,
                        disabled: pinsDisabled,
                        label: `${hostLabel} ${provider.displayName} ${quotaWindow.label}`,
                        onToggle: () => onTogglePin(target, !pinned),
                      }
                    : null
                }
                nowMs={nowMs}
                forecastAt={forecastAt}
                retained={retained}
                theme={theme}
                styles={styles}
              />
            );
          })}
        </View>
      ) : null}
      {balances.length > 0 ? (
        <View style={styles.readings}>
          {balances.map((balance) => {
            const target = balancePin(serverId, provider.providerId, balance);
            const pinned = isPinned(pins, target);
            return (
              <BalanceRow
                key={balance.id}
                balance={balance}
                pin={
                  balanceCanPin(balance)
                    ? {
                        pinned,
                        disabled: pinsDisabled,
                        label: `${hostLabel} ${provider.displayName} ${balance.label}`,
                        onToggle: () => onTogglePin(target, !pinned),
                      }
                    : null
                }
                nowMs={nowMs}
                retained={retained}
                theme={theme}
                styles={styles}
              />
            );
          })}
        </View>
      ) : null}
      {details.length > 0 ? (
        <View style={styles.details}>
          {details.map((detail) => (
            <DetailRow key={detail.id} detail={detail} theme={theme} styles={styles} />
          ))}
        </View>
      ) : null}
      {provider.status === "available" && !hasReadings ? (
        <Text style={styles.hint}>{t("provider.noReadings")}</Text>
      ) : null}
    </Animated.View>
  );
}

/** 一台主机的用量区块。fetch 发生在客户端，数据来自该主机的 Paseo usage 汇总。 */
function HostUsageSection({
  host,
  selected,
  collapsed,
  onToggleCollapsed,
  query,
  pins,
  pinsDisabled,
  onTogglePin,
  hostDragHandle,
  hostDragging,
  hostDragStyle,
  onHostLayout,
  providerOrder,
  providersCanDrag,
  onCommitProviderOrder,
  nowMs,
  theme,
  layout,
  styles,
}: {
  host: HostView;
  selected: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  query: ReturnType<typeof useHostUsageQueries>[number];
  pins: readonly UsagePin[];
  pinsDisabled: boolean;
  onTogglePin: (target: UsagePin, enabled: boolean) => void;
  hostDragHandle: ReactNode;
  hostDragging: boolean;
  hostDragStyle: VerticalDragItemStyle;
  onHostLayout: (event: LayoutChangeEvent) => void;
  providerOrder: readonly string[] | undefined;
  providersCanDrag: boolean;
  onCommitProviderOrder: (serverId: string, nextIds: string[]) => void;
  /** 弹窗共用的当前分钟时间戳。 */
  nowMs: number;
  theme: PluginSurfaceProps["theme"];
  layout: PluginSurfaceProps["layout"];
  styles: ReturnType<typeof createStyles>;
}) {
  const online = host.status === "online";
  const providers = sortByPreferredOrder(
    query.data?.providers ?? [],
    (provider) => provider.providerId,
    providerOrder,
  );
  // 只有在线且查询没有报错时 data 才是刚读到的新数据；离线或刷新失败后缓存里的
  // 旧读数不参与消耗速度预测，到点文案也按“保留的旧读数”处理。
  const freshPayload = online && !query.error ? query.data : undefined;
  const retained = !online || Boolean(query.error);
  const fallbackFetchedAt =
    freshPayload && typeof freshPayload.fetchedAt === "string" && freshPayload.fetchedAt.length > 0
      ? freshPayload.fetchedAt
      : null;
  const providerDrag = useVerticalDragReorder({
    ids: providers.map((provider) => provider.providerId),
    gap: styles.providers.gap,
    enabled: providersCanDrag,
    onReorder: (nextIds) => onCommitProviderOrder(host.serverId, nextIds),
  });
  // 拖动主机内的模型模块时，把整张主机卡片一起抬高层级；否则向下拖到下一台主机
  // 上方时，会先被下一台主机的卡片盖住（它只在自己的主机卡片堆叠上下文里最高）。
  const providerDragging = providerDrag.draggingId !== null;
  const { t } = useTranslation(messages);
  const statusKey = HOST_STATUS_KEYS[host.status as keyof typeof HOST_STATUS_KEYS];
  const statusLabel = statusKey ? t(statusKey) : host.status;
  const collapseLabel = collapsed
    ? t("host.expandA11y", { host: host.label })
    : t("host.collapseA11y", { host: host.label });
  const statusColor = hostStatusColor(theme, host.status);

  return (
    <Animated.View
      onLayout={onHostLayout}
      style={[
        styles.hostCard,
        hostDragging ? styles.itemDragging : null,
        hostDragStyle,
        providerDragging ? styles.hostCardRaised : null,
      ]}
    >
      <View style={styles.hostHeader}>
        {hostDragHandle}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={collapseLabel}
          accessibilityState={{ expanded: !collapsed }}
          onPress={onToggleCollapsed}
          style={({ pressed }) => [
            styles.hostHeaderToggle,
            pressed ? styles.hostHeaderPressed : null,
          ]}
        >
          <View style={styles.hostIdentity}>
            <Icon
              name="Server"
              size={layout.compact ? 15 : 16}
              color={theme.colors.foregroundMuted}
            />
            <Text style={styles.hostName}>{host.label}</Text>
            {selected ? <Text style={styles.currentChip}>{t("host.current")}</Text> : null}
          </View>
          <View style={styles.hostHeaderTrailing}>
            <Text style={[styles.hostStatus, { color: statusColor }]}>{statusLabel}</Text>
            <Icon
              name={collapsed ? "ChevronRight" : "ChevronDown"}
              size={layout.compact ? 15 : 16}
              color={theme.colors.foregroundMuted}
            />
          </View>
        </Pressable>
      </View>

      {collapsed ? null : (
        <>
          {!online && providers.length === 0 ? (
            <Text style={styles.emptyText}>
              {t("host.offlineUnavailable", { status: statusLabel })}
            </Text>
          ) : null}
          {online && query.isPending ? (
            <Text style={styles.emptyText}>{t("host.loading")}</Text>
          ) : null}
          {online && query.error ? (
            <Text style={styles.errorText}>
              {errorMessage(query.error, t("errors.readUsage"))}
            </Text>
          ) : null}
          {!online && providers.length > 0 ? (
            <Text style={styles.notice}>{t("host.offlineNotice")}</Text>
          ) : null}
          {online && query.data && providers.length === 0 ? (
            <Text style={styles.emptyText}>{t("host.noSources")}</Text>
          ) : null}
          {providers.length > 0 ? (
            <View style={styles.providers}>
              {providers.map((provider) => {
                const dragging = providerDrag.draggingId === provider.providerId;
                // 优先用来源自己记录的读取时间，缺失时退回整份列表的读取时间；
                // 状态不是 available 时读数来自报错或旧结果，不做预测。
                const providerFetchedAt =
                  typeof provider.fetchedAt === "string" && provider.fetchedAt.length > 0
                    ? provider.fetchedAt
                    : fallbackFetchedAt;
                const forecastAt =
                  freshPayload && provider.status === "available" ? providerFetchedAt : null;
                return (
                  <ProviderCard
                    key={provider.providerId}
                    serverId={host.serverId}
                    hostLabel={host.label}
                    provider={provider}
                    pins={pins}
                    pinsDisabled={pinsDisabled}
                    onTogglePin={onTogglePin}
                    dragHandle={
                      <DragHandle
                        id={provider.providerId}
                        label={`${host.label} ${provider.displayName}`}
                        createResponder={providerDrag.createHandleResponder}
                        dragging={dragging}
                        theme={theme}
                        size={layout.compact ? 14 : 15}
                      />
                    }
                    dragging={dragging}
                    dragStyle={providerDrag.getItemStyle(provider.providerId)}
                    onLayout={(event) =>
                      providerDrag.measureItem(
                        provider.providerId,
                        event.nativeEvent.layout.height,
                      )
                    }
                    nowMs={nowMs}
                    forecastAt={forecastAt}
                    retained={retained || provider.status !== "available"}
                    theme={theme}
                    styles={styles}
                  />
                );
              })}
            </View>
          ) : null}
        </>
      )}
    </Animated.View>
  );
}

function createStyles(theme: PluginSurfaceProps["theme"], compact: boolean) {
  const padding = compact ? 12 : 16;
  const gap = compact ? 8 : 12;
  const fontSize = compact ? 13 : 14;
  const smallFontSize = compact ? 11 : 12;
  return {
    // 弹窗的标题、关闭按钮和滚动都由 Paseo 的 Modal 提供，这里只排内容本身。
    body: { gap },
    toolbar: {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      gap,
    },
    toolbarText: { flexGrow: 1, flexShrink: 1, gap: 2 },
    subtitle: { color: theme.colors.foregroundMuted, fontSize: smallFontSize },
    refreshButton: {
      alignItems: "center" as const,
      justifyContent: "center" as const,
      // 只放图标，所以横竖内边距一致，做成一个接近正方形的小按钮。
      padding: compact ? 6 : 8,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    refreshButtonBusy: { opacity: 0.55 },
    hostCard: {
      backgroundColor: theme.colors.surface1,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.colors.border,
      padding,
      gap,
    },
    hostHeader: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 6,
    },
    hostHeaderToggle: {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      gap: 8,
      flexGrow: 1,
      flexShrink: 1,
    },
    hostHeaderPressed: { opacity: 0.7 },
    itemDragging: { borderColor: theme.colors.accent },
    hostCardRaised: { zIndex: 10 },
    hostHeaderTrailing: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 6,
      flexShrink: 0,
    },
    hostIdentity: {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      alignItems: "center" as const,
      gap: 8,
      flexGrow: 1,
      flexShrink: 1,
    },
    hostName: { color: theme.colors.foreground, fontSize: fontSize + 1, fontWeight: "600" as const },
    currentChip: {
      color: theme.colors.accent,
      fontSize: smallFontSize,
      fontWeight: "600" as const,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: theme.colors.surface2,
    },
    hostStatus: { fontSize: smallFontSize, fontWeight: "600" as const },
    emptyText: {
      color: theme.colors.foregroundMuted,
      fontSize: smallFontSize,
      lineHeight: smallFontSize + 5,
    },
    notice: {
      color: theme.colors.statusWarning,
      fontSize: smallFontSize,
      lineHeight: smallFontSize + 5,
    },
    errorText: {
      color: theme.colors.statusDanger,
      fontSize: smallFontSize,
      lineHeight: smallFontSize + 5,
    },
    providers: { gap },
    providerCard: {
      backgroundColor: theme.colors.surface2,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.colors.border,
      padding,
      gap: compact ? 8 : 10,
    },
    providerHeader: {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      gap: 8,
    },
    providerIdentity: {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      alignItems: "center" as const,
      gap: 6,
      flexGrow: 1,
      flexShrink: 1,
    },
    providerName: { color: theme.colors.foreground, fontSize, fontWeight: "600" as const },
    planChip: {
      color: theme.colors.foregroundMuted,
      fontSize: smallFontSize,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: theme.colors.surface1,
    },
    readings: { gap: compact ? 6 : 8 },
    readingRow: { gap: 4 },
    readingHeader: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      gap: 8,
    },
    readingLabel: { color: theme.colors.foreground, fontSize, flexGrow: 1, flexShrink: 1 },
    readingTrailing: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "flex-end" as const,
      gap: 6,
      // 和原生用量行一样：数值和行尾 pin 保持完整宽度，由左侧标题让位。
      flexShrink: 0,
    },
    readingValue: {
      color: theme.colors.foregroundMuted,
      fontSize: smallFontSize,
      flexShrink: 1,
      textAlign: "right" as const,
    },
    barTrack: {
      height: 5,
      borderRadius: 3,
      overflow: "hidden" as const,
      flexDirection: "row" as const,
      backgroundColor: theme.colors.border,
    },
    barFill: { height: 5, borderRadius: 3 },
    hint: { color: theme.colors.foregroundMuted, fontSize: smallFontSize },
    details: { gap: 4 },
    detailRow: {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      gap: 8,
    },
    detailLabel: { color: theme.colors.foregroundMuted, fontSize: smallFontSize },
    detailValue: { fontSize: smallFontSize },
  };
}

/** 左下角摘要点开后的用量弹窗：桌面端居中对话框，紧凑布局为底部抽屉。 */
export function AllHostsUsageModal({
  open,
  onOpenChange,
  theme,
  host,
  layout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: PluginSurfaceProps["theme"];
  host: PluginSurfaceProps["host"];
  layout: PluginSurfaceProps["layout"];
}) {
  const { t } = useTranslation(messages);
  return (
    <Modal
      title={t("app.title")}
      icon={<Icon name="Server" size={18} color={theme.colors.foreground} />}
      open={open}
      onOpenChange={onOpenChange}
    >
      <Modal.Content>
        <AllHostsUsageBody theme={theme} host={host} layout={layout} />
      </Modal.Content>
    </Modal>
  );
}

/**
 * 弹窗内容。点遮罩、按 Esc、系统返回和右上角关闭按钮都由 Paseo 的 Modal 负责，
 * 这里只负责主机汇总、刷新工具条和每行的 pin 开关。
 */
function AllHostsUsageBody({
  theme,
  host: selectedHost,
  layout,
}: Pick<PluginSurfaceProps, "theme" | "host" | "layout">) {
  const { t } = useTranslation(messages);
  const visibleHosts = useHostViews(selectedHost);
  // 弹窗打开时才挂载这里；再叠加应用是否在前台，后台时同样停止定时轮询。
  const appActive = useAppActive();
  // 倒计时和预测时间按整分钟走，和 Paseo 原生用量卡片一样；后台时不挂定时器。
  const nowMs = useMinuteTick(appActive);
  const settings = useSettings(usagePinsSettings);
  // 拖动时先在本地更新顺序做实时预览；松手后再写回设备设置，失败时回到已保存顺序。
  const [draftHostOrder, setDraftHostOrder] = useState<string[] | null>(null);
  const [draftProviderOrders, setDraftProviderOrders] = useState<Record<string, string[]> | null>(
    null,
  );
  // 记录哪些主机被折叠；默认全部展开，点主机标题栏切换。弹窗关闭再打开会回到展开态。
  const [collapsedHosts, setCollapsedHosts] = useState<ReadonlySet<string>>(() => new Set());
  const queryClient = useQueryClient();
  const fetchingCount = useIsFetching({ queryKey: ALL_HOSTS_USAGE_QUERY_KEY });
  // 主机缓存命中时，invalidateQueries 可能在几十毫秒内就结束，单靠 fetchingCount
  // 来不及让动画真正画出来。这里从点击那一刻起至少保持一轮旋转，保证点了有反馈。
  const [refreshFeedback, setRefreshFeedback] = useState(false);
  const refreshInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const styles = useMemo(() => createStyles(theme, layout.compact), [theme, layout.compact]);

  const savedHostOrder = settings.status === "ready" ? settings.values.hostOrder : EMPTY_HOST_ORDER;
  const savedProviderOrders =
    settings.status === "ready" ? settings.values.providerOrder : EMPTY_PROVIDER_ORDERS;
  const hostOrder = draftHostOrder ?? savedHostOrder;
  const providerOrders = draftProviderOrders ?? savedProviderOrders;
  const canEditSettings = settings.status === "ready" && !settings.saving;

  const orderedHosts = sortByPreferredOrder(visibleHosts, (host) => host.serverId, hostOrder);
  const queries = useHostUsageQueries(orderedHosts, undefined, appActive);

  const entries = useMemo(
    () =>
      orderedHosts.map((host, index) => {
        const payload = queries[index]?.data;
        return {
          host,
          payload: payload
            ? {
                ...payload,
                providers: orderProvidersForHost(payload.providers, providerOrders, host.serverId),
              }
            : undefined,
        };
      }),
    [orderedHosts, queries, providerOrders],
  );
  const savedPins = settings.status === "ready" ? settings.values.pins : null;
  // 还没自定义过固定项时先按 Paseo 的默认摘要规则展示；第一次点行尾 pin 会把
  // 当前默认项快照成自定义列表，之后每次点图标都在这份列表上增删。
  const pins = useMemo(() => savedPins ?? buildDefaultPins(entries), [savedPins, entries]);
  const pinsDisabled = !canEditSettings;

  const toggleHostCollapsed = useCallback((serverId: string) => {
    setCollapsedHosts((current) => {
      const next = new Set(current);
      if (next.has(serverId)) {
        next.delete(serverId);
      } else {
        next.add(serverId);
      }
      return next;
    });
  }, []);

  const persistOrder = useCallback(
    (nextHostOrder: string[], nextProviderOrders: Record<string, string[]>) => {
      if (settings.status !== "ready" || settings.saving) return;
      void settings
        .save(
          {
            // 自动摘要模式要保持 pins 为 null，不能把默认选中项误存成自定义列表。
            pins: settings.values.pins,
            hostOrder: nextHostOrder,
            providerOrder: nextProviderOrders,
          },
          settings.revision,
        )
        .then((saved) => {
          if (!saved) {
            setDraftHostOrder(null);
            setDraftProviderOrders(null);
          }
        });
    },
    [settings],
  );

  // 让摘要的顺序和弹窗保持一致：pin 开关在保存时也要带上当前的主机与模型顺序。
  const onTogglePin = useCallback(
    (target: UsagePin, enabled: boolean) => {
      if (settings.status !== "ready" || settings.saving) return;
      void settings.save(
        {
          pins: setPinEnabled(pins, target, enabled),
          hostOrder,
          providerOrder: providerOrders,
        },
        settings.revision,
      );
    },
    [pins, settings, hostOrder, providerOrders],
  );

  const commitHostOrder = (nextIds: string[]) => {
    if (!canEditSettings) return;
    setDraftHostOrder(nextIds);
    persistOrder(nextIds, providerOrders);
  };

  const hostDrag = useVerticalDragReorder({
    ids: orderedHosts.map((host) => host.serverId),
    gap: styles.body.gap,
    enabled: canEditSettings,
    onReorder: commitHostOrder,
  });

  const commitProviderOrder = (serverId: string, nextIds: string[]) => {
    if (!canEditSettings) return;
    const nextProviderOrders = { ...providerOrders, [serverId]: nextIds };
    setDraftProviderOrders(nextProviderOrders);
    persistOrder(hostOrder, nextProviderOrders);
  };

  const onlineCount = orderedHosts.filter((host) => host.status === "online").length;
  const isRefreshing = fetchingCount > 0 || refreshFeedback;

  const refresh = useCallback(() => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setRefreshFeedback(true);
    const startedAt = Date.now();
    void (async () => {
      try {
        await queryClient.invalidateQueries({ queryKey: ALL_HOSTS_USAGE_QUERY_KEY });
      } catch {
        // 单个主机的读取失败已经由对应卡片展示，这里只负责把动画反馈收尾。
      } finally {
        // 请求即使瞬间完成，也让图标至少转满一圈再停，否则用户看不出按钮被点过。
        const remaining = REFRESH_MIN_FEEDBACK_MS - (Date.now() - startedAt);
        if (remaining > 0) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, remaining);
          });
        }
        refreshInFlightRef.current = false;
        if (mountedRef.current) setRefreshFeedback(false);
      }
    })();
  }, [queryClient]);

  return (
    <View style={styles.body}>
      <View style={styles.toolbar}>
        <View style={styles.toolbarText}>
          <Text style={styles.subtitle}>
            {t("toolbar.hosts", { count: orderedHosts.length, online: onlineCount })}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("toolbar.refreshA11y")}
          accessibilityState={isRefreshing ? REFRESH_STATE_BUSY : REFRESH_STATE_IDLE}
          disabled={isRefreshing}
          onPress={refresh}
          style={[styles.refreshButton, isRefreshing ? styles.refreshButtonBusy : null]}
        >
          <RefreshIcon
            refreshing={isRefreshing}
            size={layout.compact ? 14 : 16}
            color={theme.colors.foregroundMuted}
          />
        </Pressable>
      </View>
      {settings.status === "ready" && settings.saveError ? (
        <Text style={styles.errorText}>
          {t("errors.savePreferences", { error: settings.saveError })}
        </Text>
      ) : null}
      {settings.status === "error" || settings.status === "invalid" ? (
        <Text style={styles.notice}>{t("errors.settingsUnreadable")}</Text>
      ) : null}
      {orderedHosts.length === 0 ? (
        <Text style={styles.emptyText}>{t("empty.noHosts")}</Text>
      ) : (
        orderedHosts.map((host, index) => (
          <HostUsageSection
            key={host.serverId}
            host={host}
            selected={host.serverId === selectedHost.id}
            collapsed={collapsedHosts.has(host.serverId)}
            onToggleCollapsed={() => toggleHostCollapsed(host.serverId)}
            query={queries[index]!}
            pins={pins}
            pinsDisabled={pinsDisabled}
            onTogglePin={onTogglePin}
            hostDragHandle={
              <DragHandle
                id={host.serverId}
                label={host.label}
                createResponder={hostDrag.createHandleResponder}
                dragging={hostDrag.draggingId === host.serverId}
                theme={theme}
                size={layout.compact ? 15 : 16}
              />
            }
            hostDragging={hostDrag.draggingId === host.serverId}
            hostDragStyle={hostDrag.getItemStyle(host.serverId)}
            onHostLayout={(event) =>
              hostDrag.measureItem(host.serverId, event.nativeEvent.layout.height)
            }
            providerOrder={providerOrders[host.serverId]}
            providersCanDrag={canEditSettings}
            onCommitProviderOrder={commitProviderOrder}
            nowMs={nowMs}
            theme={theme}
            layout={layout}
            styles={styles}
          />
        ))
      )}
    </View>
  );
}
