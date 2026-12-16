# All Usage

[English](README.md) | [简体中文](README.zh-CN.md)

![All Usage dialog with sample data](assets/screenshots/all-hosts-usage-en.png)

A Paseo plugin that puts the usage of every connected host in one dialog, so you can see how much of each model account's limit has been used, what balance is left, and any additional readings in one place.

## What it does

- **See all hosts together.** Usage is grouped by host, with each host's model accounts and readings listed underneath. Click the summary in the bottom-left corner to open the dialog. Click the backdrop, press `Esc`, or click the close button to dismiss it.
- **Check a quick summary in the sidebar.** The bottom-left summary shows the main limit for each host and model account by default. Progress bars grow and shrink with the sidebar width, followed by a percentage and a short period label such as `5h` or `wk`. The host-name column takes the width of the longest name, so icons and bars line up from row to row.
- **Pin the readings you care about.** Every limit or balance row has a pin icon on the right. Click it to pin or unpin that reading in the sidebar. The first click saves a custom list based on the current default summary. Readings from the same host and model account share one row. The sidebar always follows the dialog order (host → model account → readings), regardless of when you pinned them.
- **See how long until reset and when a limit may run out.** Each limit row shows a countdown to its next reset, the reset time (the clock today, a weekday within a week, a date further out), and, when there is enough recent data, a projected time when the limit will run out before reset. The projection uses Paseo's own pace calculation. Balance rows show the countdown and reset time only.
- **Collapse and reorder.** Click a host header to collapse or expand its details. Use the handle on the left of a host to move it up or down, and the handle on a model account to reorder accounts within a host. The order is saved per device, and new hosts or accounts appear after the existing ones. While dragging, the card follows the pointer and neighboring cards move out of the way smoothly.

## Refresh behavior

When Paseo is visible in the foreground, the plugin refreshes every 5 minutes, or every 1 minute when a source reports an error. It stops polling in the background and resumes from the last read time when you return.

While the dialog is open and Paseo is in the foreground, the reset countdown updates every minute. An offline host keeps showing its last readings and countdown and is marked offline; the projected exhaustion time stays hidden until fresh data arrives after reconnecting.

## Data and privacy

Usage is read through Paseo's usage aggregation API. The plugin stores no email addresses, account names, or credentials, and never sends one host's data to another. Pin choices and ordering are saved only on the current device.

## Language and requirements

The interface follows Paseo's app language. English and Simplified Chinese are included; other languages fall back to English. Requires Paseo 0.19.0 or later.
