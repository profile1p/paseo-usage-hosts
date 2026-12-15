# All Hosts Usage

[English](README.md) | [简体中文](README.zh-CN.md)

All Hosts Usage puts the usage of every host currently connected to Paseo in one dialog, grouped by host, and shows each model account's quota windows, balances, and rate readings.

The bottom-left sidebar shows a compact limits summary styled after Paseo's own usage item. By default it shows each host and provider's summary window, with progress bars that stretch to the sidebar width, percentages, and short labels such as `5h` or `wk`. In the dialog, click a host header to collapse or expand its details. Every quota window and balance row has a pushpin icon at the end; click it to pin or unpin that reading. The first toggle saves a custom list based on the current default summary, and multiple readings from the same host and provider share one row. The sidebar order always matches the dialog order (host → provider → windows/balances), regardless of when readings were pinned. The host-name column automatically takes the width of its widest cell so provider icons and bars line up across rows. Pin choices only affect this device's sidebar layout and never store email addresses, account names, or credentials.

Each host header and model module in the dialog has a drag handle on its left. Drag hosts to reorder hosts, or drag model modules to reorder them within a host. The order is saved per device; new hosts or modules appear after existing ones. While dragging, the card follows the pointer, neighboring cards animate out of the way, and everything settles smoothly on release.

While the app is visible in the foreground, the plugin refreshes on Paseo's native usage-summary cadence: every 5 minutes normally, and every 1 minute when a source reports an error. Polling stops when the app goes to the background and resumes from the last read time when it returns. It reads usage through Paseo's usage aggregation API, stores no credentials, and never sends one host's data to another host. When a host is offline, its last reading stays visible and is marked offline; it reloads after reconnecting.

User-facing text follows Paseo's app language. English is the source locale, Simplified Chinese (`zh-CN`) is included, and other languages fall back to English.
