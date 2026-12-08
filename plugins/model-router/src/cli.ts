import {
  PluginCliError,
  cliCommand,
  defineCli,
  type BbPluginApi,
  type PluginCliContext,
  type PluginCliResult,
} from "@get-bb/plugin-sdk";
import type { ConfigurationView, RouteResult } from "./contract.js";
import {
  formatSelection,
  ORCHESTRATOR_ROLE,
  WORKER_ROLE,
  type LogEntry,
  type RouterService,
  type SpawnResult,
} from "./service.js";
import { classify } from "./rules.js";
import {
  DEFAULT_TIER_TABLE,
  formatTierEntry,
  parseModelKey,
  parseTierEntry,
  TIER_DESCRIPTIONS,
  TIERS,
  tierSchema,
  type Tier,
} from "./tiers.js";

const JSON_OPTION = {
  type: "boolean",
  description: "Emit machine-readable JSON",
} as const;

const PROMPT_OPTION = {
  type: "string",
  required: true,
  stdin: true,
  description:
    "The brief for the new thread; use --prompt-stdin to read a long brief from stdin",
} as const;

function output(json: boolean, value: unknown, text: string): PluginCliResult {
  return {
    exitCode: 0,
    stdout: json ? `${JSON.stringify(value)}\n` : `${text}\n`,
  };
}

async function guarded(
  run: () => Promise<PluginCliResult>,
): Promise<PluginCliResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PluginCliError) throw error;
    throw new PluginCliError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

function formatRoute(result: RouteResult): string {
  const { classification, resolution } = result;
  const lines = [
    `Tier: ${classification.tier}${classification.overridden ? " (override)" : ""}`,
    `Reasons: ${classification.reasons.join(", ")}`,
  ];
  if (resolution.ok) {
    lines.push(`Model: ${formatSelection(resolution.tier, resolution.selection)}`);
  } else {
    lines.push(`Not routable here: ${resolution.message}`);
    if (resolution.handoff !== null) {
      lines.push(
        `Handoff: ${formatSelection(resolution.handoff.tier, resolution.handoff.selection)}`,
      );
    }
    if (resolution.fallback !== null) {
      lines.push(
        `Same-provider fallback: ${formatSelection(resolution.fallback.tier, resolution.fallback.selection)}`,
      );
    }
  }
  if (resolution.notes.length > 0) {
    lines.push(`Notes: ${resolution.notes.join("; ")}`);
  }
  return lines.join("\n");
}

function formatSpawn(result: SpawnResult): string {
  const lines = [
    `Spawned ${result.threadId}: ${formatSelection(result.tier, result.selection)}`,
  ];
  if (result.notes.length > 0) lines.push(`Notes: ${result.notes.join("; ")}`);
  return lines.join("\n");
}

function formatModels(view: ConfigurationView): string {
  const lines: string[] = [];
  for (const provider of view.providers) {
    const status = !provider.available
      ? " (unavailable)"
      : provider.loadError !== null
        ? ` (model list failed: ${provider.loadError})`
        : "";
    lines.push(`${provider.displayName} [${provider.providerId}]${status}`);
    for (const model of provider.models) {
      const tiers = model.tiers.length > 0 ? `  ${model.tiers.join(", ")}` : "";
      lines.push(
        `  [${model.included ? "x" : " "}] ${model.key}  ${model.displayName}${tiers}`,
      );
    }
  }
  return lines.join("\n");
}

function formatTier(service: RouterService, tier: Tier): string {
  const entries = service.configuration.tiers[tier];
  return [
    `${tier}: ${TIER_DESCRIPTIONS[tier]}`,
    ...(entries.length === 0
      ? ["  (no models)"]
      : entries.map((entry) => `  ${formatTierEntry(entry)}`)),
  ].join("\n");
}

function formatLog(entries: readonly LogEntry[]): string {
  if (entries.length === 0) return "No routing decisions yet";
  return entries
    .map((entry) => {
      const tier =
        entry.tier === entry.requestedTier
          ? entry.tier
          : `${entry.requestedTier}→${entry.tier}`;
      const flags = [
        entry.overridden ? "override" : null,
        entry.escalatedFrom === null ? null : `escalated from ${entry.escalatedFrom}`,
      ].filter((flag) => flag !== null);
      return `${new Date(entry.at).toISOString()}  ${entry.source}  ${entry.threadId}  ${tier}  ${entry.providerId}/${entry.model}:${entry.reasoningLevel}  ${entry.reasons.join(", ")}${flags.length > 0 ? `  [${flags.join("; ")}]` : ""}`;
    })
    .join("\n");
}

function parseTier(raw: string): Tier {
  const parsed = tierSchema.safeParse(raw);
  if (!parsed.success) {
    throw new PluginCliError(`Unknown tier: ${raw}`, {
      code: "unknown_tier",
      hint: `Tiers: ${TIERS.join(", ")}`,
    });
  }
  return parsed.data;
}

function requireThread(ctx: PluginCliContext, flag: string): string {
  if (ctx.threadId === undefined) {
    throw new PluginCliError(`${flag} must run inside a BB thread`, {
      code: "missing_thread",
    });
  }
  return ctx.threadId;
}

export function registerRouteCli(bb: BbPluginApi, service: RouterService): void {
  async function knownModelKeys(): Promise<Set<string>> {
    const view = await service.readConfiguration();
    return new Set(
      view.providers.flatMap((provider) =>
        provider.models.map((model) => model.key),
      ),
    );
  }

  bb.cli.register(
    defineCli({
      name: "route",
      summary: "Route tasks to cheap, standard, deep or orchestrator models",
      description:
        "Classifies a task with deterministic rules, picks the first included and available model from the tier table, and spawns threads with that model. Prefix a prompt with #quick, #standard, #deep, #orch or #review to override the rules.",
      commands: {
        classify: cliCommand({
          summary: "Show the tier, model and reasons for a task",
          positionals: [
            {
              name: "text",
              description: "The task text",
              required: true,
              variadic: true,
            },
          ],
          options: {
            thread: {
              type: "string",
              description:
                "Route as a follow-up in this thread, which keeps its provider",
            },
            plan: { type: "boolean", description: "Treat as plan mode" },
            "project-mention": {
              type: "boolean",
              description: "Treat the task as mentioning a project",
            },
            json: JSON_OPTION,
          },
          run(input) {
            return guarded(async () => {
              const result = await service.route({
                text: input.positionals.text.join(" "),
                planMode: input.options.plan,
                projectMention: input.options["project-mention"],
                threadId: input.options.thread ?? null,
              });
              return output(input.options.json, result, formatRoute(result));
            });
          },
        }),
        spawn: cliCommand({
          summary: "Spawn a thread on the routed model",
          options: {
            prompt: PROMPT_OPTION,
            tier: {
              type: "enum",
              values: TIERS,
              description: "Skip the rules and use this tier",
            },
            title: { type: "string", description: "Thread title" },
            workspace: {
              type: "enum",
              values: ["worktree", "shared"],
              default: "worktree",
              description:
                "worktree gives the child its own worktree; shared reuses this thread's environment",
            },
            "parent-self": {
              type: "boolean",
              description: "Make the calling thread the parent",
            },
            project: {
              type: "string",
              description: "Project id; defaults to the calling thread's project",
            },
            json: JSON_OPTION,
          },
          run(input, ctx) {
            return guarded(async () => {
              const callerThreadId = ctx.threadId ?? null;
              const caller =
                callerThreadId === null
                  ? null
                  : await bb.sdk.threads.get({ threadId: callerThreadId });
              const projectId =
                input.options.project ?? caller?.projectId ?? ctx.projectId;
              if (projectId === undefined) {
                throw new PluginCliError("Pass --project outside a BB thread", {
                  code: "missing_project",
                });
              }
              const classified = classify(
                {
                  text: input.options.prompt,
                  planMode: false,
                  projectMention: false,
                },
                service.configuration.thresholds,
              );
              const tier =
                input.options.tier === undefined
                  ? classified.tier
                  : parseTier(input.options.tier);
              const result = await service.spawn({
                projectId,
                parentThreadId: input.options["parent-self"]
                  ? requireThread(ctx, "--parent-self")
                  : null,
                sourceEnvironmentId: caller?.environmentId ?? null,
                prompt: classified.text,
                title: input.options.title ?? null,
                requestedTier: tier,
                reasons:
                  input.options.tier === undefined
                    ? classified.reasons
                    : [`--tier ${tier}`],
                overridden:
                  input.options.tier !== undefined || classified.overridden,
                workspace:
                  input.options.workspace === "shared" ? "shared" : "worktree",
                role:
                  tier === "orchestrator" ? ORCHESTRATOR_ROLE : WORKER_ROLE,
                escalatedFrom: null,
                source: "spawn",
              });
              return output(input.options.json, result, formatSpawn(result));
            });
          },
        }),
        orchestrate: cliCommand({
          summary: "Start an orchestrator thread for a project",
          options: {
            prompt: PROMPT_OPTION,
            project: {
              type: "string",
              description: "Project id; defaults to the calling thread's project",
            },
            title: { type: "string", description: "Thread title" },
            json: JSON_OPTION,
          },
          run(input, ctx) {
            return guarded(async () => {
              const projectId = input.options.project ?? ctx.projectId;
              if (projectId === undefined) {
                throw new PluginCliError("Pass --project outside a BB thread", {
                  code: "missing_project",
                });
              }
              const result = await service.spawn({
                projectId,
                parentThreadId: null,
                sourceEnvironmentId: null,
                prompt: input.options.prompt,
                title: input.options.title ?? null,
                requestedTier: "orchestrator",
                reasons: ["bb route orchestrate"],
                overridden: true,
                workspace: "project-default",
                role: ORCHESTRATOR_ROLE,
                escalatedFrom: null,
                source: "orchestrate",
              });
              return output(input.options.json, result, formatSpawn(result));
            });
          },
        }),
        models: cliCommand({
          summary: "List models and choose which ones routing may use",
          description:
            "Every model is included by default, including models that appear later. Excluded models are skipped and routing falls back to the next entry or tier.",
          options: {
            include: {
              type: "string",
              repeatable: true,
              placeholder: "provider/model",
              description: "Let routing use this model again",
            },
            exclude: {
              type: "string",
              repeatable: true,
              placeholder: "provider/model",
              description: "Stop routing to this model",
            },
            "include-all": {
              type: "boolean",
              description: "Clear every exclusion",
            },
            json: JSON_OPTION,
          },
          run(input) {
            return guarded(async () => {
              const include = input.options.include ?? [];
              const exclude = input.options.exclude ?? [];
              if (
                include.length > 0 ||
                exclude.length > 0 ||
                input.options["include-all"]
              ) {
                const known = await knownModelKeys();
                for (const key of [...include, ...exclude]) {
                  if (parseModelKey(key) === null || !known.has(key)) {
                    throw new PluginCliError(`Unknown model: ${key}`, {
                      code: "unknown_model",
                      hint: "Run `bb route models` for provider/model keys.",
                    });
                  }
                }
                const excluded = new Set(
                  input.options["include-all"]
                    ? []
                    : service.configuration.excludedModels,
                );
                for (const key of include) excluded.delete(key);
                for (const key of exclude) excluded.add(key);
                await service.saveConfiguration({
                  ...service.configuration,
                  excludedModels: [...excluded],
                });
              }
              const view = await service.readConfiguration();
              return output(
                input.options.json,
                view.providers,
                formatModels(view),
              );
            });
          },
        }),
        tier: cliCommand({
          summary: "Show or set the ordered models for a tier",
          positionals: [
            {
              name: "tier",
              description: TIERS.join(", "),
              required: true,
            },
            {
              name: "entries",
              description:
                "provider/model:reasoning entries in priority order, e.g. claude-code/claude-haiku-5-5:low",
              variadic: true,
            },
          ],
          options: {
            reset: {
              type: "boolean",
              description: "Restore the default entries for this tier",
            },
            json: JSON_OPTION,
          },
          run(input) {
            return guarded(async () => {
              const tier = parseTier(input.positionals.tier);
              const raw = input.positionals.entries ?? [];
              if (input.options.reset && raw.length > 0) {
                throw new PluginCliError("Pass entries or --reset, not both", {
                  code: "invalid_value",
                });
              }
              if (input.options.reset || raw.length > 0) {
                const entries = input.options.reset
                  ? DEFAULT_TIER_TABLE[tier]
                  : raw.map((value) => {
                      const entry = parseTierEntry(value);
                      if (entry === null) {
                        throw new PluginCliError(`Invalid entry: ${value}`, {
                          code: "invalid_value",
                          hint: "Use provider/model:reasoning, e.g. codex/gpt-6-luna:medium",
                        });
                      }
                      return entry;
                    });
                await service.saveConfiguration({
                  ...service.configuration,
                  tiers: { ...service.configuration.tiers, [tier]: entries },
                });
              }
              return output(
                input.options.json,
                { tier, entries: service.configuration.tiers[tier] },
                formatTier(service, tier),
              );
            });
          },
        }),
        tiers: cliCommand({
          summary: "Show every tier",
          options: { json: JSON_OPTION },
          run(input) {
            return output(
              input.options.json,
              service.configuration.tiers,
              TIERS.map((tier) => formatTier(service, tier)).join("\n"),
            );
          },
        }),
        log: cliCommand({
          summary: "Show recent routing decisions",
          options: {
            limit: {
              type: "integer",
              min: 1,
              max: 500,
              default: 20,
              description: "Number of decisions, newest last",
            },
            json: JSON_OPTION,
          },
          run(input) {
            return guarded(async () => {
              const entries = (await service.readLog()).slice(
                -input.options.limit,
              );
              return output(input.options.json, entries, formatLog(entries));
            });
          },
        }),
        mark: cliCommand({
          summary: "Mark a thread as an orchestrator",
          description:
            "Orchestrator threads get the route_spawn and route_escalate tools and the orchestrator instructions when their agent session next starts.",
          positionals: [
            {
              name: "thread-id",
              description: "Thread id; defaults to the calling thread",
            },
          ],
          options: {
            off: { type: "boolean", description: "Remove the mark" },
            json: JSON_OPTION,
          },
          run(input, ctx) {
            return guarded(async () => {
              const threadId =
                input.positionals["thread-id"] ?? requireThread(ctx, "mark");
              await service.setOrchestrator(threadId, !input.options.off);
              return output(
                input.options.json,
                { threadId, orchestrator: !input.options.off },
                input.options.off
                  ? `${threadId} is no longer an orchestrator`
                  : `${threadId} is an orchestrator from its next session start`,
              );
            });
          },
        }),
      },
    }),
  );
}
