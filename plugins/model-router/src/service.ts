import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  CONFIGURATION_CHANGED_CHANNEL,
  MAX_EXCLUDED_MODELS,
  modelKeySchema,
  type ConfigurationView,
  type RouteResult,
} from "./contract.js";
import {
  resolveSelection,
  type CatalogProvider,
  type RoutedSelection,
} from "./resolve-selection.js";
import {
  classify,
  DEFAULT_THRESHOLDS,
  thresholdsSchema,
  type Thresholds,
} from "./rules.js";
import {
  DEFAULT_TIER_TABLE,
  modelKey,
  TIERS,
  tierSchema,
  tierTableSchema,
  type Tier,
  type TierTable,
} from "./tiers.js";

const CONFIGURATION_KEY = "configuration";
const LOG_KEY = "decision-log";
const SPAWN_KEY_PREFIX = "spawn:";
const MAX_LOG_ENTRIES = 500;

export const ORCHESTRATOR_ROLE = "orchestrator";
export const WORKER_ROLE = "worker";

const configurationSchema = z
  .object({
    tiers: tierTableSchema,
    excludedModels: z.array(modelKeySchema).max(MAX_EXCLUDED_MODELS),
    thresholds: thresholdsSchema,
  })
  .strict();
export type Configuration = z.infer<typeof configurationSchema>;

export const DEFAULT_CONFIGURATION: Configuration = {
  tiers: DEFAULT_TIER_TABLE,
  excludedModels: [],
  thresholds: DEFAULT_THRESHOLDS,
};

export const logSourceSchema = z.enum([
  "composer",
  "spawn",
  "escalate",
  "orchestrate",
]);
export type LogSource = z.infer<typeof logSourceSchema>;

const logEntrySchema = z
  .object({
    at: z.number(),
    threadId: z.string(),
    source: logSourceSchema,
    requestedTier: tierSchema,
    tier: tierSchema,
    providerId: z.string(),
    model: z.string(),
    reasoningLevel: z.string(),
    reasons: z.array(z.string()),
    overridden: z.boolean(),
    escalatedFrom: z.string().nullable(),
  })
  .strict();
export type LogEntry = z.infer<typeof logEntrySchema>;

export const workspaceSchema = z.enum(["shared", "worktree"]);
export type Workspace = z.infer<typeof workspaceSchema>;

const spawnRecordSchema = z
  .object({
    parentThreadId: z.string().nullable(),
    projectId: z.string(),
    sourceEnvironmentId: z.string().nullable(),
    prompt: z.string(),
    title: z.string().nullable(),
    tier: tierSchema,
    workspace: workspaceSchema,
    escalated: z.boolean(),
  })
  .strict();
export type SpawnRecord = z.infer<typeof spawnRecordSchema>;

export interface SpawnRequest {
  projectId: string;
  parentThreadId: string | null;
  sourceEnvironmentId: string | null;
  prompt: string;
  title: string | null;
  requestedTier: Tier;
  reasons: string[];
  overridden: boolean;
  workspace: Workspace | "project-default";
  role: typeof ORCHESTRATOR_ROLE | typeof WORKER_ROLE;
  escalatedFrom: string | null;
  source: LogSource;
}

export interface SpawnResult {
  threadId: string;
  tier: Tier;
  selection: RoutedSelection;
  notes: string[];
}

function parseStoredConfiguration(stored: unknown): Configuration {
  const partial = z
    .object({
      tiers: z.unknown(),
      excludedModels: z.unknown(),
      thresholds: z.unknown(),
    })
    .partial()
    .safeParse(stored);
  if (!partial.success) return DEFAULT_CONFIGURATION;
  const tiers = tierTableSchema.safeParse(partial.data.tiers);
  const excludedModels = configurationSchema.shape.excludedModels.safeParse(
    partial.data.excludedModels,
  );
  const thresholds = thresholdsSchema.safeParse(partial.data.thresholds);
  return {
    tiers: tiers.success ? tiers.data : DEFAULT_CONFIGURATION.tiers,
    excludedModels: excludedModels.success
      ? excludedModels.data
      : DEFAULT_CONFIGURATION.excludedModels,
    thresholds: thresholds.success
      ? thresholds.data
      : DEFAULT_CONFIGURATION.thresholds,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function tiersUsingModel(
  table: TierTable,
  providerId: string,
  model: string,
): Tier[] {
  return TIERS.filter((tier) =>
    table[tier].some(
      (entry) => entry.providerId === providerId && entry.model === model,
    ),
  );
}

export async function createRouterService(bb: BbPluginApi) {
  let configuration = parseStoredConfiguration(
    await bb.storage.kv.get<unknown>(CONFIGURATION_KEY),
  );

  async function saveConfiguration(next: Configuration): Promise<void> {
    const parsed = configurationSchema.parse({
      ...next,
      excludedModels: [...new Set(next.excludedModels)].sort(),
    });
    await bb.storage.kv.set(CONFIGURATION_KEY, parsed);
    configuration = parsed;
    bb.realtime.publish(CONFIGURATION_CHANGED_CHANNEL, {});
  }

  async function loadCatalog(
    environmentId: string | null,
  ): Promise<{ catalog: CatalogProvider[]; loadErrors: Map<string, string> }> {
    const routing = environmentId === null ? {} : { environmentId };
    const providers = await bb.sdk.providers.list(routing);
    const loadErrors = new Map<string, string>();
    const catalog = await Promise.all(
      providers.map(async (provider): Promise<CatalogProvider> => {
        if (!provider.available) {
          return {
            providerId: provider.id,
            displayName: provider.displayName,
            available: false,
            models: [],
          };
        }
        try {
          const result = await bb.sdk.providers.models({
            ...routing,
            providerId: provider.id,
          });
          if (result.modelLoadError !== null) {
            loadErrors.set(provider.id, result.modelLoadError.code);
          }
          return {
            providerId: provider.id,
            displayName: provider.displayName,
            available: true,
            models: result.models.map((model) => ({
              id: model.id,
              model: model.model,
              displayName: model.displayName,
              reasoningLevels: model.supportedReasoningEfforts.map(
                (effort) => effort.reasoningEffort,
              ),
              defaultReasoningLevel: model.defaultReasoningEffort,
            })),
          };
        } catch (error) {
          loadErrors.set(provider.id, errorMessage(error));
          return {
            providerId: provider.id,
            displayName: provider.displayName,
            available: false,
            models: [],
          };
        }
      }),
    );
    return { catalog, loadErrors };
  }

  async function readConfiguration(): Promise<ConfigurationView> {
    const { catalog, loadErrors } = await loadCatalog(null);
    const excluded = new Set(configuration.excludedModels);
    return {
      providers: catalog.map((provider) => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        available: provider.available,
        loadError: loadErrors.get(provider.providerId) ?? null,
        models: provider.models.map((model) => {
          const key = modelKey(provider.providerId, model.model);
          return {
            key,
            model: model.model,
            displayName: model.displayName,
            included: !excluded.has(key),
            tiers: tiersUsingModel(
              configuration.tiers,
              provider.providerId,
              model.model,
            ),
          };
        }),
      })),
      tiers: configuration.tiers,
      thresholds: configuration.thresholds,
      excludedModels: configuration.excludedModels,
    };
  }

  async function route(input: {
    text: string;
    planMode: boolean;
    projectMention: boolean;
    threadId: string | null;
    forcedTier?: Tier;
  }): Promise<RouteResult> {
    const thread =
      input.threadId === null
        ? null
        : await bb.sdk.threads.get({ threadId: input.threadId });
    const classified = classify(
      {
        text: input.text,
        planMode: input.planMode,
        projectMention: input.projectMention,
      },
      configuration.thresholds,
    );
    const classification =
      input.forcedTier === undefined
        ? classified
        : {
            ...classified,
            tier: input.forcedTier,
            reasons: [`tier ${input.forcedTier} requested`],
            overridden: true,
          };
    const { catalog } = await loadCatalog(thread?.environmentId ?? null);
    return {
      classification,
      resolution: resolveSelection({
        tier: classification.tier,
        table: configuration.tiers,
        catalog,
        excludedModels: new Set(configuration.excludedModels),
        lockedProviderId: thread?.providerId ?? null,
      }),
    };
  }

  async function readLog(): Promise<LogEntry[]> {
    const parsed = z
      .array(logEntrySchema)
      .safeParse(await bb.storage.kv.get<unknown>(LOG_KEY));
    return parsed.success ? parsed.data : [];
  }

  async function appendLog(entry: LogEntry): Promise<void> {
    const entries = await readLog();
    entries.push(entry);
    await bb.storage.kv.set(LOG_KEY, entries.slice(-MAX_LOG_ENTRIES));
  }

  async function readSpawnRecord(threadId: string): Promise<SpawnRecord | null> {
    const parsed = spawnRecordSchema.safeParse(
      await bb.storage.kv.get<unknown>(`${SPAWN_KEY_PREFIX}${threadId}`),
    );
    return parsed.success ? parsed.data : null;
  }

  async function spawnEnvironment(request: SpawnRequest) {
    if (
      request.workspace === "project-default" ||
      request.sourceEnvironmentId === null
    ) {
      return { type: "project-default" as const };
    }
    if (request.workspace === "shared") {
      return {
        type: "reuse" as const,
        environmentId: request.sourceEnvironmentId,
      };
    }
    const environment = await bb.sdk.environments.get({
      environmentId: request.sourceEnvironmentId,
    });
    return {
      type: "host" as const,
      hostId: environment.hostId,
      workspace: {
        type: "managed-worktree" as const,
        baseBranch: { kind: "default" as const },
      },
    };
  }

  async function spawn(request: SpawnRequest): Promise<SpawnResult> {
    const { catalog } = await loadCatalog(request.sourceEnvironmentId);
    const resolution = resolveSelection({
      tier: request.requestedTier,
      table: configuration.tiers,
      catalog,
      excludedModels: new Set(configuration.excludedModels),
      lockedProviderId: null,
    });
    if (!resolution.ok) throw new Error(resolution.message);
    const { selection, tier } = resolution;
    const child = await bb.sdk.threads.spawn({
      projectId: request.projectId,
      ...(request.parentThreadId === null
        ? {}
        : { parentThreadId: request.parentThreadId }),
      ...(request.title === null ? {} : { title: request.title }),
      environment: await spawnEnvironment(request),
      prompt: request.prompt,
      providerId: selection.providerId,
      model: selection.model,
      reasoningLevel: selection.reasoningLevel,
      pluginMetadata: {
        role: request.role,
        tier,
        escalatedFrom: request.escalatedFrom,
      },
    });
    if (request.role === WORKER_ROLE && request.workspace !== "project-default") {
      const record: SpawnRecord = {
        parentThreadId: request.parentThreadId,
        projectId: request.projectId,
        sourceEnvironmentId: request.sourceEnvironmentId,
        prompt: request.prompt,
        title: request.title,
        tier,
        workspace: request.workspace,
        escalated: request.escalatedFrom !== null,
      };
      await bb.storage.kv.set(`${SPAWN_KEY_PREFIX}${child.id}`, record);
    }
    await appendLog({
      at: Date.now(),
      threadId: child.id,
      source: request.source,
      requestedTier: request.requestedTier,
      tier,
      providerId: selection.providerId,
      model: selection.model,
      reasoningLevel: selection.reasoningLevel,
      reasons: request.reasons,
      overridden: request.overridden,
      escalatedFrom: request.escalatedFrom,
    });
    return { threadId: child.id, tier, selection, notes: resolution.notes };
  }

  async function setOrchestrator(
    threadId: string,
    enabled: boolean,
  ): Promise<void> {
    await bb.sdk.threads.updatePluginMetadata(
      enabled
        ? { threadId, set: { role: ORCHESTRATOR_ROLE } }
        : { threadId, remove: ["role"] },
    );
  }

  return {
    get configuration(): Configuration {
      return configuration;
    },
    saveConfiguration,
    readConfiguration,
    route,
    readLog,
    appendLog,
    readSpawnRecord,
    spawn,
    setOrchestrator,
  };
}

export type RouterService = Awaited<ReturnType<typeof createRouterService>>;

export function formatSelection(tier: Tier, selection: RoutedSelection): string {
  return `${tier} · ${selection.providerDisplayName} ${selection.displayName} (${selection.reasoningLevel})`;
}

export type { Thresholds };
