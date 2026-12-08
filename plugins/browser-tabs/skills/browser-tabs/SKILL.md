---
name: browser-tabs
description: "Explain or diagnose the Browser tabs plugin: recent links in an empty Browser tab, and opening a link typed or pasted into the side panel's new-tab search."
---

# Browser tabs

Two features in one plugin.

## Recent links

bb's own new-tab screen in a Browser tab only lists pages visited from that
thread, so a fresh thread opens to a blank page. With this plugin every empty
Browser tab lists the 8 most recently visited links across all threads, newest
first. Clicking a link opens it through bb's open-links preference.

- Links come from the per-thread browser history bb keeps in this app's local
  storage (`bb.thread.browserHistory-<thread>-1`), so they are specific to this
  device and app window origin. Clearing a thread's "Recently visited" list in
  bb removes its links here too.
- A URL visited from several threads appears once, with its latest visit time.
- The list disappears as soon as the tab loads a page.
- A link opens the way bb opens any link: depending on the open-links
  preference it may land in a new Browser tab or the external browser rather
  than the empty tab.

## New tab URL

The side panel's new-tab page has one search box for files and actions. Paste
or type a link there and press Enter: bb opens it in the browser instead of
searching files.

What counts as a link:

- Anything starting with `http://` or `https://`.
- `localhost` or an IPv4 address, with an optional port and path. These open
  over `http://`.
- A host starting with `www.`, or a host ending in a common domain such as
  `.com`, `.org`, `.net`, `.io`, `.dev`, `.app`, `.ai`, `.co`, `.so`, `.me`,
  `.xyz` or `.vn`. These open over `https://`.

Anything else, such as `app.tsx` or `src/index.ts`, stays a file search. Only a
plain Enter counts; Cmd, Ctrl, Alt and Shift with Enter are left to bb.

## Settings and commands

The plugin has no settings, commands, or agent tools. Install it with
`bb plugin install ./plugins/browser-tabs` and toggle it with
`bb plugin enable|disable browser-tabs`.

## Diagnosing

- Enter does nothing on a link: the plugin is disabled, or the text is not
  recognized as a link.
- The link opens outside bb: turn on opening links in bb's browser in settings.
- Enter does nothing when the thread composer is hidden: the new-tab part
  attaches through a composer banner, which only exists while a composer is
  mounted.
- No recent links in an empty tab: no thread has browsing history on this
  device, or a bb release changed the history storage key or the
  `[data-app-browser]` markup. The new-tab search box is found as the
  `combobox` input inside `[data-panel-new-tab-page]`. Such a release needs a
  plugin update.
