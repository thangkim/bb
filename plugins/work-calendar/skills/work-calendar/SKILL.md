---
name: work-calendar
description: "Preview, sync and revert calendar blocks built from a day of activity with bb work-calendar."
---

# Work calendar

- `bb work-calendar preview <YYYY-MM-DD>` lists the day's blocks and writes nothing. Add `--json` or `--no-ai`.
- `bb work-calendar sync <YYYY-MM-DD>` writes the blocks to Google Calendar as one batch. A day with an active batch needs `--replace`.
- `bb work-calendar revert` removes the events of the last active batch only. Run it again to step back one more batch.
- `bb work-calendar auth` prints the Google link. The user opens it and approves.

Sources: BB threads, Brave history (Instagram, Facebook, Messenger, TikTok as Scrolling; Slack), and Mac app usage when BB has Full Disk Access. Gaps of 15 minutes or less keep one block. Times round to 15 minutes. Different priorities make separate events: P1 red, P2 orange, other blue, scrolling gray, dance yellow.

Settings: `bb plugin config work-calendar set rules '<json array>'` with `{"match":"<text in thread title>","priority":"P1"|"P2"|"other"}`. Never print the Google client secret or refresh token. Do not run `sync` unless the user asks.
