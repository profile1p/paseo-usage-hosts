import {
  useSettings,
  useTranslation,
  type PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { ProviderIcon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { usagePinsSettings } from "../shared/settings";
import { useHostUsageQueries, useHostViews } from "./data";
import { messages } from "./messages";
import { AllHostsUsageModal } from "./hosts-usage";
import {
  EMPTY_HOST_ORDER,
  EMPTY_PROVIDER_ORDERS,
  orderProvidersForHost,
  sortByPreferredOrder,
} from "./order";
import { useAppActive } from "./use-app-active";
import {
  buildDefaultGroups,
  buildPinnedGroups,
  type PinnedGroupView,
} from "./pin-model";

function meterColor(theme: PluginSidebarItemProps["theme"], tone: string | undefined): string {
  switch (tone) {
    case "danger":
      return theme.colors.statusDanger;
    case "warning":
      return theme.colors.statusWarning;
    default:
      // 正常状态沿用原生用量摘要的中性色，侧边栏里不抢视线。
      return theme.colors.foregroundMuted;
  }
}

function PinnedGroupRow({
  group,
  showHost,
  hostColumnWidth,
  onHostLabelLayout,
  theme,
  compact,
}: {
  group: PinnedGroupView;
  showHost: boolean;
  /** 当前所有摘要行里最宽的主机名宽度；还没量到之前为 null，先按自然宽度测量。 */
  hostColumnWidth: number | null;
  onHostLabelLayout: (width: number) => void;
  theme: PluginSidebarItemProps["theme"];
  compact: boolean;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {showHost ? (
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          // 主机名是摘要里的第一列：宽度取当前所有行里最宽的那个名字，各行共用
          // 同一列宽，后面的 provider 图标和额度条就能对齐；先让每行按自然宽度
          // 渲染并上报，父组件拿到最大值后再统一写回。
          onLayout={(event) => onHostLabelLayout(event.nativeEvent.layout.width)}
          style={{
            width: hostColumnWidth ?? undefined,
            flexShrink: 0,
            color: theme.colors.foregroundMuted,
            fontSize: theme.fontSize?.sm ?? 11,
          }}
        >
          {group.hostLabel}
        </Text>
      ) : null}
      <ProviderIcon
        provider={group.providerId}
        hostId={group.serverId}
        size={compact ? 15 : 14}
        color={theme.colors.foregroundMuted}
      />
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          flexWrap: "wrap",
          gap: compact ? 4 : 8,
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
        }}
      >
        {group.values.map((value) => (
          <View
            key={value.key}
            style={{
              flexGrow: value.meter ? 1 : 0,
              flexShrink: 1,
              flexBasis: value.meter ? 52 : undefined,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
            }}
          >
            {value.meter ? (
              <View
                style={{
                  flex: 1,
                  minWidth: 16,
                  height: 5,
                  borderRadius: 3,
                  overflow: "hidden",
                  flexDirection: "row",
                  backgroundColor: theme.colors.border,
                }}
              >
                <View
                  style={{
                    flex: value.meter.percent,
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: meterColor(theme, value.meter.tone),
                  }}
                />
                <View style={{ flex: 100 - value.meter.percent }} />
              </View>
            ) : null}
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.foreground,
                fontSize: compact ? 12 : 13,
                fontVariant: ["tabular-nums"],
                flexShrink: 0,
              }}
            >
              {value.valueText}
            </Text>
            {value.shortLabel ? (
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: compact ? 11 : 12,
                  flexShrink: 0,
                }}
              >
                {value.shortLabel}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/** 左下角的紧凑摘要。没有已固定的可读项时退回普通入口；按下打开全部主机用量弹窗。 */
export function AllHostsUsageFooterItem({
  theme,
  layout,
  host: selectedHost,
}: PluginSidebarItemProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(usagePinsSettings);
  const hostViews = useHostViews(selectedHost);
  const pins = settings.status === "ready" ? settings.values.pins : null;
  const savedHostOrder = settings.status === "ready" ? settings.values.hostOrder : EMPTY_HOST_ORDER;
  const savedProviderOrders =
    settings.status === "ready" ? settings.values.providerOrder : EMPTY_PROVIDER_ORDERS;
  // 主机和模型模块在弹窗里拖动后的顺序同样作用到左下角摘要，保证两处排版一致。
  const hosts = useMemo(
    () => sortByPreferredOrder(hostViews, (host) => host.serverId, savedHostOrder),
    [hostViews, savedHostOrder],
  );
  const pinnedServerIds = useMemo(
    () => (pins === null ? null : new Set(pins.map((pin) => pin.serverId))),
    [pins],
  );
  const targetHosts = useMemo(
    () =>
      pinnedServerIds === null
        ? hosts
        : hosts.filter((host) => pinnedServerIds.has(host.serverId)),
    [hosts, pinnedServerIds],
  );
  // 和原生用量摘要一样，只有应用在前台可见时才定时刷新；切到后台就停。
  const appActive = useAppActive();
  const queries = useHostUsageQueries(targetHosts, pinnedServerIds ?? undefined, appActive);
  const entries = targetHosts.map((host, index) => {
    const payload = queries[index]?.data;
    return {
      host,
      payload: payload
        ? {
            ...payload,
            providers: orderProvidersForHost(payload.providers, savedProviderOrders, host.serverId),
          }
        : undefined,
    };
  });
  const groups = pins === null ? buildDefaultGroups(entries) : buildPinnedGroups(entries, pins);
  // 弹窗由侧边栏项自己持有开关状态；点遮罩、Esc 或关闭按钮都会把这里改回 false。
  const [modalOpen, setModalOpen] = useState(false);
  const openModal = () => setModalOpen(true);

  // 主机名列按当前最宽的名字自动定宽。分组里的主机变了就清空旧宽度重新测量，
  // 避免把已经消失的长主机名留下的列宽继续套在新行上。
  const [hostColumnWidth, setHostColumnWidth] = useState<number | null>(null);
  const hostLabelsKey = groups
    .map((group) => `${group.serverId}\u0000${group.hostLabel}`)
    .join("\u0001");
  useEffect(() => {
    setHostColumnWidth(null);
  }, [hostLabelsKey, layout.compact, theme.fontSize?.sm]);
  const handleHostLabelLayout = (width: number) => {
    if (!Number.isFinite(width) || width <= 0) return;
    setHostColumnWidth((current) => (current === null || width > current ? width : current));
  };

  const modal = (
    <AllHostsUsageModal
      open={modalOpen}
      onOpenChange={setModalOpen}
      theme={theme}
      host={selectedHost}
      layout={layout}
    />
  );

  if (groups.length === 0) {
    return (
      <>
        <SidebarRow
          icon="Server"
          label={t("app.title")}
          onPress={openModal}
          active={modalOpen}
        />
        {modal}
      </>
    );
  }

  const showHost = new Set(groups.map((group) => group.serverId)).size > 1;
  const active = modalOpen;
  const accessibilityLabel = t("summary.a11y", {
    summary: groups
      .map((group) =>
        t("summary.group", {
          host: group.hostLabel,
          provider: group.providerLabel,
          values: group.values
            .map((value) =>
              value.shortLabel
                ? t("summary.value", { value: value.valueText, label: value.shortLabel })
                : value.valueText,
            )
            .join(t("summary.valueSeparator")),
        }),
      )
      .join(t("summary.groupSeparator")),
  });

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={openModal}
        style={(state) => {
          const hovered =
            "hovered" in state && (state as { hovered?: boolean }).hovered === true;
          return {
            width: "100%",
            minHeight: 30,
            justifyContent: "center",
            paddingHorizontal: 8,
            paddingVertical: 6,
            borderRadius: 8,
            gap: 4,
            backgroundColor:
              state.pressed
                ? theme.colors.surface2
                : active || hovered
                  ? theme.colors.surface1
                  : undefined,
          };
        }}
      >
        {groups.map((group) => (
          <PinnedGroupRow
            key={group.key}
            group={group}
            showHost={showHost}
            hostColumnWidth={hostColumnWidth}
            onHostLabelLayout={handleHostLabelLayout}
            theme={theme}
            compact={layout.compact}
          />
        ))}
      </Pressable>
      {modal}
    </>
  );
}
