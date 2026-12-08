---
name: model-router
description: "Route tasks to cheap, standard, deep, orchestrator or review models across Claude Code and Codex: classify a task, spawn a child on the routed model, start an orchestrator for a project, choose which models routing may use, and read the decision log."
---

# Model router

Match the model to the task shape. Mechanical edits (rename, copy, a token such as `body.xs` in one file) go to the `quick` tier. Scoped features go to `standard`. Debugging, cross-package work and design go to `deep`. Projects and epics go to an `orchestrator` that plans and delegates. `review` gives a second opinion from another model family.

```sh
bb route classify "change heading to body.xs in Foo.tsx" [--thread <id>] [--json]
bb route spawn --prompt "<brief>" [--tier quick|standard|deep|review] [--parent-self] [--workspace worktree|shared] [--title <t>]
bb route spawn --prompt-stdin --parent-self < brief.md
bb route orchestrate --project <project-id> --prompt-stdin < plan.md
bb route models [--include <provider/model>] [--exclude <provider/model>] [--include-all]
bb route tier <tier> [<provider/model:reasoning>...] [--reset]
bb route tiers
bb route log [--limit 50] [--json]
bb route mark [<thread-id>] [--off]
```

- A prompt that starts with `#quick`, `#standard`, `#deep`, `#orch` or `#review` overrides the rules. The prefix is stripped before sending.
- Routing uses the first entry in a tier that is available and included. Every model is included unless excluded with `bb route models --exclude` or in Model router settings. When a tier has nothing usable, routing falls back to the nearest tier.
- A thread keeps its provider. When a tier routes to another provider, open a new thread (a handoff) rather than switching in place. Pick the model when the thread starts, because changing it mid-thread discards the prompt cache.
- Children never inherit the parent's model; `bb route spawn` always passes the model explicitly.

## Orchestrator threads

Orchestrator threads have the `route_spawn` and `route_escalate` tools. Write one self-contained brief per child. Include exact paths, the change, and a done check that runs `pnpm exec turbo run typecheck test --filter=<package>`. Wait with `bb thread wait <id>` and review the diff. Call `route_escalate` once for a failed task, then report to the user.
