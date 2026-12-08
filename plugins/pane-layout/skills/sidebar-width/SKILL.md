---
name: sidebar-width
description: Drag bb's left sidebar wider than bb's 460px limit, up to 1200px, and the limits of how the pane-layout plugin replaces bb's sidebar resize handle.
---

The pane-layout plugin lets you drag the left sidebar (Threads, Tomato and other sidebar views) from 260px up to 1200px. bb alone stops at 460px.

Drag the sidebar's right edge as usual. Press Escape to stop a drag. The plugin remembers the width in this browser's local storage under `bb-pane-layout:sidebar-width`. Until your first drag, the sidebar keeps the width bb remembers.

bb has no plugin API for the sidebar width, so the plugin works through the DOM and can break if bb changes its markup:

- It catches presses on any element whose `data-testid` ends in `sidebar-resize-handle` before bb sees them, and runs its own drag.
- A stylesheet sets `--sidebar-width` with `!important` on `[data-sidebar="gap"]` and `[data-sidebar="panel"]`, which wins over bb's inline width. When the sidebar has a collapsed rail, the same stylesheet also widens the fixed-width content inside `[data-sidebar="collapsible-body"]`.
- It fires `bb:browser-view-bounds-sync` after each change so embedded browser tabs follow the sidebar edge.

The width applies to every sidebar view, not only Tomato. To go back to bb's own resize behavior, disable the plugin with `bb plugin disable pane-layout`, or clear the stored width with `localStorage.removeItem("bb-pane-layout:sidebar-width")` in the developer console.
