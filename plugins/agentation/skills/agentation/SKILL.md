---
name: agentation
description: Show the Agentation feedback toolbar in desktop Browser tabs, send its feedback to the prompt, and check or force the Agentation update.
---

Enable Agentation in Settings → Plugins. In a desktop Browser tab, choose Show Agentation in the toolbar. The Agentation toolbar appears at the bottom right of the page; click elements, write notes, and choose Send Annotations. The plugin adds one prompt mention, "Agentation: N notes on <host>", whose context is Agentation's structured Markdown. Copy still works and uses the clipboard.

Agentation is not bundled. The plugin downloads the newest `agentation` release from the npm registry, verifies its integrity hash, and caches it. Showing the toolbar checks npm for a newer release at most once an hour. A new release is used the next time the toolbar is shown or a page is loaded with it enabled; an open page keeps the version it was injected with. A release that needs modules the plugin cannot provide, or that fails verification, is ignored and the last working version stays in use. With nothing cached and no network access, Show Agentation reports the error.

Agentation runs in the page's main world so it can read React component metadata, so it has the page's own access. The toolbar stays on across navigations in the same tab and starts fresh on each full page load. It needs the desktop app, and it cannot annotate inside cross-origin iframes. Its notes persist in the page's own `localStorage`, per Agentation.

The plugin runs Agentation in its development mode so notes include React component names. On pages whose Content Security Policy blocks inline styles, the plugin applies Agentation's styles as constructable stylesheets so the toolbar still renders; inline style attributes the page blocks stay blocked.

Check or force the update from the CLI. `force` skips the one-hour interval. The result includes the full Agentation source, so filter it to the version and any update error:

```sh
echo '{"force": true}' > agentation-bundle.json
bb plugin rpc call agentation bundle --input-file agentation-bundle.json --json | jq 'del(.source)'
```

Agentation is licensed under PolyForm Shield 1.0.0. The plugin downloads it at runtime and does not redistribute it.
