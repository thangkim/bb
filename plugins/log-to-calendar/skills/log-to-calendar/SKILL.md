---
name: log-to-calendar
description: "Preview, sync and revert calendar blocks built from a day of activity with bb log-to-calendar."
---

# Log to calendar

- `bb log-to-calendar preview <YYYY-MM-DD>` lists the day's blocks and writes nothing. Add `--json` or `--no-ai`.
- `bb log-to-calendar sync <YYYY-MM-DD>` writes the blocks to Google Calendar as one batch. A day with an active batch needs `--replace`.
- `bb log-to-calendar revert` removes the events of the last active batch only. Run it again to step back one more batch.
- `bb log-to-calendar auth` prints the Google link. The user opens it and approves.

Sources: BB threads, Brave history (Instagram, Facebook, Messenger, TikTok as Scrolling; Slack), Mac app usage when BB has Full Disk Access, and sleep from the iOS Shortcut `Log sleep` (file `sleep.csv` in iCloud Drive, Shortcuts, log-to-calendar; change the path with the `sleepFile` setting). Sleep is one event per night from the first to the last asleep stage; stages inside it do not make separate events. Gaps of 15 minutes or less keep one block. Times round to 15 minutes. Different priorities make separate events: P1 red, P2 orange, other blue, scrolling gray, dance yellow, sleep indigo (Google Blueberry).

Titles read "Project: task" from the Tomato project and task linked to each thread. Settings: `bb plugin config log-to-calendar set rules '<json array>'` with `{"match":"<text in thread title>","priority":"P1"|"P2"|"other"}`. For a login that never expires, set `googleServiceAccountKey` (service account JSON) and `calendarId` (the calendar email). Share the calendar with the service account email first. Never print the Google client secret, refresh token or service account key. Do not run `sync` unless the user asks.
