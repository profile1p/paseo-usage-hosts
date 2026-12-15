import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * 一个固定项对应的是一条可独立显示的读数：某台主机、某个 provider 下的一个
 * 配额窗口或余额。只存标识，不保存账号名、邮箱或任何凭据；具体显示值每次
 * 从 Paseo 的用量接口重新读取。
 */
export const UsagePinSchema = z.object({
  serverId: z.string().min(1),
  providerId: z.string().min(1),
  kind: z.enum(["window", "balance"]),
  readingId: z.string().min(1),
});

export type UsagePin = z.infer<typeof UsagePinSchema>;

export const UsagePinsSchema = z.object({
  /** null 表示尚未自定义，左下角直接显示每台主机的默认摘要窗口。 */
  pins: z.array(UsagePinSchema).nullable().default(null),
  /**
   * 主机在弹窗和左下角摘要里的自定义顺序（serverId 列表）。没列出的主机按默认
   * 顺序排在后面；拖动排序后写回这里，只保存在本设备。
   */
  hostOrder: z.array(z.string()).default([]),
  /**
   * 每台主机内模型模块（provider）的自定义顺序，键是主机 serverId，值是 providerId
   * 列表；没有记录的主机按接口返回顺序显示。
   */
  providerOrder: z.record(z.string(), z.array(z.string())).default({}),
});

export type UsagePinsValues = z.infer<typeof UsagePinsSchema>;

/** 固定项只影响这台设备的侧边栏布局，因此按设备保存。 */
export const usagePinsSettings = defineSettings({
  id: "usage-pins",
  scope: "device",
  version: 1,
  schema: UsagePinsSchema,
});
