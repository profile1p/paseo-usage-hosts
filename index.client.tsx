import type { PluginClientContext } from "@getpaseo/plugin/client";
import { AllHostsUsageFooterItem } from "./client/footer-summary.client";
import { messages } from "./client/messages";

export default function contribute(client: PluginClientContext) {
  client.addSidebarFooterItem({
    id: "summary",
    title: messages.message("app.title"),
    Component: AllHostsUsageFooterItem,
  });
  return () => {};
}
