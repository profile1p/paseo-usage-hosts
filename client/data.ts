import { getPaseoClient, useHosts } from "@getpaseo/plugin/client";
import { useQueries, type Query } from "@tanstack/react-query";
import { useMemo } from "react";
import { nextUsagePollDelayMs } from "./polling";

export type HostView = {
  readonly serverId: string;
  readonly label: string;
  readonly status: string;
};

export const ALL_HOSTS_USAGE_QUERY_KEY = ["all-hosts-usage"] as const;

export type UsagePayload = Awaited<
  ReturnType<ReturnType<typeof getPaseoClient>["providers"]["listUsage"]>
>;
export type ProviderUsage = UsagePayload["providers"][number];
export type UsageWindow = ProviderUsage["windows"][number];
export type UsageBalance = NonNullable<ProviderUsage["balances"]>[number];
export type UsageDetail = NonNullable<ProviderUsage["details"]>[number];

/** 合并 app 已知主机与当前屏幕主机，避免个别客户端漏掉本机。 */
export function useHostViews(selectedHost: { id: string; label: string }): HostView[] {
  const hosts = useHosts();
  return useMemo(() => {
    const list: HostView[] = hosts.map((host) => ({
      serverId: host.serverId,
      label: host.label,
      status: host.status,
    }));
    if (!list.some((host) => host.serverId === selectedHost.id)) {
      list.unshift({ serverId: selectedHost.id, label: selectedHost.label, status: "online" });
    }
    return list;
  }, [hosts, selectedHost.id, selectedHost.label]);
}

/**
 * 为每台主机订阅同一份用量查询；所有调用方共用 queryKey，所以弹窗和侧边栏摘要
 * 读取的是同一份缓存。activeServerIds 用于只加载侧边栏固定项涉及的主机；
 * pollWhileVisible 为真时才开启与 Paseo 原生用量摘要一致的定时轮询。
 */
export function useHostUsageQueries(
  hosts: readonly HostView[],
  activeServerIds?: ReadonlySet<string>,
  pollWhileVisible = false,
) {
  return useQueries({
    queries: hosts.map((host) => ({
      queryKey: [...ALL_HOSTS_USAGE_QUERY_KEY, host.serverId],
      queryFn: async () => getPaseoClient(host.serverId).providers.listUsage(),
      enabled:
        host.status === "online" &&
        (activeServerIds === undefined || activeServerIds.has(host.serverId)),
      retry: false,
      // 不可见时不挂定时器；重新可见后按最近一次完成读取的时间续上节奏，不会因为
      // 开关弹窗或切换前后台而额外多拉一次。
      refetchInterval: pollWhileVisible
        ? (query: Query<UsagePayload, Error>) => nextUsagePollDelayMs(query.state)
        : false,
    })),
  });
}
