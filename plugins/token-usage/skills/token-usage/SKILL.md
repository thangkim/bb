---
name: token-usage
description: "Show input and output tokens for each turn of a thread and the cumulative thread total, from the `bb tokens show` CLI, and the thread total in the context-window hover."
---

# Token usage

The plugin records each turn's token usage as the turn finishes, so per-turn history survives core's pruning of older usage events. Hovering the context-window ring in the composer adds the thread's cumulative total, input, output and cached input to its card. Every user and assistant message has a Token usage button in its action bar. Hovering it, or clicking it on touch, opens a "Message info" popover anchored to the button with the usage of the turn that message belongs to: input, output and total, how much of the input was reused from cache, and a collapsible list of more details and of all turns with the selected one highlighted. With a mouse the popover closes when the pointer leaves both the button and the popover.

```sh
bb tokens show [thread-id] [--json]
```

`thread-id` defaults to the calling thread. `--json` prints `{ threadId, turns, earlier, total }`; each turn has `turnId`, `seq`, `at`, `usage`, and `contextWindow`, and each `usage` has `input`, `output`, `cached` and `reasoning`.

## How to read the numbers

- Input includes cached tokens; `cached` says how much of it was cached. `reasoning` is part of `output`.
- A turn's usage is the change in the provider's cumulative total since the previous recorded turn. The first recorded turn, and any turn after the provider's counter reset, uses the provider's own last-turn figure.
- `earlier` is usage the provider reports for the thread that this plugin did not see turn by turn, such as turns that finished before it was installed. It is `null` when nothing is missing, and it is included in `total`.
- Thread totals count every model call, and each call re-sends the whole conversation. They are therefore much larger than the context window, and nearly all of the input is cached re-reads.
- Usage is recorded when a turn finishes. A turn still running has no row yet.
