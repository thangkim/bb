import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { registerRouteCli } from "./cli.js";
import { modelRouterRpcContract, submissionDataSchema } from "./contract.js";
import { classify } from "./rules.js";
import {
  createRouterService,
  formatSelection,
  ORCHESTRATOR_ROLE,
  WORKER_ROLE,
  workspaceSchema,
  type SpawnResult,
} from "./service.js";
import { ESCALATION, TIERS, tierSchema, type Tier } from "./tiers.js";

const SPAWN_TOOL = "route_spawn";
const ESCALATE_TOOL = "route_escalate";
const SKILL = "model-router";

const ORCHESTRATOR_INSTRUCTIONS = `You are an orchestrator thread. Plan and verify; let routed child threads do the edits.
1. Break the work into small, independent tasks before spawning anything.
2. Spawn one child per task with ${SPAWN_TOOL}. Write each prompt as a self-contained brief: exact file paths, the target change, constraints, and the done check, ending with "run \`pnpm exec turbo run typecheck test --filter=<package>\` and report the result". A vague brief to a cheap model costs more in retries than a precise one.
3. Leave tier unset so the rules pick it, or pass quick for mechanical edits, standard for scoped features, deep for debugging or cross-package work. Use workspace "worktree" (the default) for children that edit in parallel, "shared" only for sequential read-mostly work.
4. Wait with \`bb thread wait <thread-id>\`, then read the result with \`bb thread output <thread-id>\` and review the diff yourself. For risky diffs, spawn a review-tier child to give an independent second opinion.
5. If a child fails or its diff is wrong, call ${ESCALATE_TOOL} once for that task. If the escalated child also fails, stop and report to the user instead of retrying.
6. Finish with a summary of each task, its thread, its tier and its verification result.`;

function textResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function describeSpawn(result: SpawnResult): string {
  return JSON.stringify({
    threadId: result.threadId,
    tier: result.tier,
    model: formatSelection(result.tier, result.selection),
    notes: result.notes,
    next: `bb thread wait ${result.threadId}`,
  });
}

export default async function plugin(bb: BbPluginApi) {
  const service = await createRouterService(bb);

  bb.rpc.register(modelRouterRpcContract, {
    getConfiguration: () => service.readConfiguration(),
    async setExcludedModels({ excludedModels }) {
      await service.saveConfiguration({
        ...service.configuration,
        excludedModels,
      });
      return service.readConfiguration();
    },
    route: (input) => service.route(input),
  });

  bb.agents.registerTool({
    name: SPAWN_TOOL,
    description: `Spawn a child thread on the routed model for one task. Without tier, deterministic rules classify the prompt into ${TIERS.filter((tier) => tier !== "orchestrator").join(", ")}. The child is parented to you and runs with the selected provider and model.`,
    presentation: {
      label: { pending: "Routing a task", completed: "Routed a task" },
      icon: { glyph: "GitBranch" },
    },
    parameters: z.object({
      prompt: z
        .string()
        .min(1)
        .max(100_000)
        .describe("A self-contained brief for the child"),
      tier: tierSchema
        .optional()
        .describe("Skip the rules and use this tier"),
      title: z.string().max(200).optional().describe("Child thread title"),
      workspace: workspaceSchema
        .optional()
        .describe(
          "worktree (default) gives the child its own worktree; shared reuses your environment",
        ),
    }),
    async execute(input, ctx) {
      try {
        const caller = await bb.sdk.threads.get({ threadId: ctx.threadId });
        const classified = classify(
          { text: input.prompt, planMode: false, projectMention: false },
          service.configuration.thresholds,
        );
        const requestedTier: Tier =
          input.tier ??
          (classified.tier === "orchestrator" ? "deep" : classified.tier);
        const result = await service.spawn({
          projectId: ctx.projectId,
          parentThreadId: ctx.threadId,
          sourceEnvironmentId: caller.environmentId,
          prompt: classified.text,
          title: input.title ?? null,
          requestedTier,
          reasons:
            input.tier === undefined
              ? classified.tier === "orchestrator"
                ? [...classified.reasons, "children run at deep at most"]
                : classified.reasons
              : [`tier ${input.tier} requested`],
          overridden: input.tier !== undefined || classified.overridden,
          workspace: input.workspace ?? "worktree",
          role: requestedTier === "orchestrator" ? ORCHESTRATOR_ROLE : WORKER_ROLE,
          escalatedFrom: null,
          source: "spawn",
        });
        return textResult(describeSpawn(result));
      } catch (error) {
        return textResult(errorText(error), true);
      }
    },
  });

  bb.agents.registerTool({
    name: ESCALATE_TOOL,
    description:
      "Re-run a failed or rejected child one tier up (quick → standard → deep) as a fresh child with the same brief. Each task escalates at most once.",
    presentation: {
      label: { pending: "Escalating a task", completed: "Escalated a task" },
      icon: { glyph: "GitBranch" },
    },
    parameters: z.object({
      threadId: z
        .string()
        .min(1)
        .describe("The child thread that failed, spawned by you"),
      note: z
        .string()
        .max(20_000)
        .optional()
        .describe("What went wrong, appended to the brief"),
    }),
    async execute(input, ctx) {
      try {
        const record = await service.readSpawnRecord(input.threadId);
        if (record === null || record.parentThreadId !== ctx.threadId) {
          return textResult(
            `${input.threadId} was not spawned by you with ${SPAWN_TOOL}`,
            true,
          );
        }
        if (record.escalated) {
          return textResult(
            `${input.threadId} is already an escalation. Report the failure to the user instead of retrying.`,
            true,
          );
        }
        const next = ESCALATION[record.tier];
        if (next === null) {
          return textResult(
            `${record.tier} is the top tier for workers. Report the failure to the user.`,
            true,
          );
        }
        const result = await service.spawn({
          projectId: record.projectId,
          parentThreadId: ctx.threadId,
          sourceEnvironmentId: record.sourceEnvironmentId,
          prompt:
            input.note === undefined || input.note.trim() === ""
              ? record.prompt
              : `${record.prompt}\n\nA previous attempt at a cheaper tier failed: ${input.note.trim()}`,
          title: record.title,
          requestedTier: next,
          reasons: [`escalated from ${record.tier}`],
          overridden: false,
          workspace: record.workspace,
          role: WORKER_ROLE,
          escalatedFrom: input.threadId,
          source: "escalate",
        });
        return textResult(describeSpawn(result));
      } catch (error) {
        return textResult(errorText(error), true);
      }
    },
  });

  bb.agents.configure((context) =>
    context.pluginMetadata.role === ORCHESTRATOR_ROLE
      ? {
          tools: [SPAWN_TOOL, ESCALATE_TOOL],
          skills: [SKILL],
          instructions: ORCHESTRATOR_INSTRUCTIONS,
        }
      : { tools: [], skills: [SKILL] },
  );

  bb.experimental_hooks.on("message.dispatch", async (context) => {
    const submission = context.experimental_submission;
    if (submission === null || submission.pluginId !== bb.pluginId) {
      return { action: "proceed" };
    }
    try {
      const parsed = submissionDataSchema.safeParse(submission.data);
      if (!parsed.success) return { action: "proceed" };
      const { route } = parsed.data;
      if (route.tier === "orchestrator") {
        await service.setOrchestrator(context.thread.id, true);
      }
      await service.appendLog({
        at: Date.now(),
        threadId: context.thread.id,
        source: "composer",
        requestedTier: route.requestedTier,
        tier: route.tier,
        providerId: route.providerId,
        model: route.model,
        reasoningLevel: route.reasoningLevel,
        reasons: route.reasons,
        overridden: route.overridden,
        escalatedFrom: null,
      });
    } catch (error) {
      bb.log.warn(`Could not record a routed send: ${errorText(error)}`);
    }
    return { action: "proceed" };
  });

  registerRouteCli(bb, service);
}
