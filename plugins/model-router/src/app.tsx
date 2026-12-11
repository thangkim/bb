import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  definePluginApp,
  useRealtime,
  useRpc,
  type ComposerMention,
  type ComposerSendMenuItem,
  type PluginComposerApi,
  type PluginRpcClient,
} from "@get-bb/plugin-sdk/app";
import {
  CONFIGURATION_CHANGED_CHANNEL,
  type ConfigurationView,
  type modelRouterRpcContract,
  type RouteResult,
  type SubmissionData,
} from "./contract.js";
import { shiftModel, type ShiftDirection } from "./model-shift.js";
import { TIER_DESCRIPTIONS, TIERS, modelKey, type Tier } from "./tiers.js";

type RouterRpc = PluginRpcClient<typeof modelRouterRpcContract>;
type Selection = Extract<
  RouteResult["resolution"],
  { ok: true }
>["selection"];
type SaveState = "idle" | "saving" | "saved" | "error";

let rpcClient: RouterRpc | null = null;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function describe(tier: Tier, selection: Selection): string {
  return `${tier} · ${selection.providerDisplayName} ${selection.displayName} (${selection.reasoningLevel})`;
}

function mentionsProject(mentions: readonly ComposerMention[]): boolean {
  return mentions.some(
    (mention) =>
      mention.kind === "project" ||
      (mention.kind === "plugin" && mention.provider === "project"),
  );
}

function stripOverridePrefix(composer: PluginComposerApi, stripped: string) {
  const original = composer.draft.text;
  if (stripped === original || !original.endsWith(stripped)) return;
  const removed = original.length - stripped.length;
  composer.replace((current) => ({
    text: current.text.slice(removed),
    mentions: current.mentions
      .filter((mention) => mention.from >= removed)
      .map((mention) => ({
        ...mention,
        from: mention.from - removed,
        to: mention.to - removed,
      })),
  }));
}

async function sendWith(
  composer: PluginComposerApi,
  result: RouteResult,
  tier: Tier,
  selection: Selection,
): Promise<void> {
  const applied = await composer.setSelection({
    providerId: selection.providerId,
    model: selection.model,
    reasoningLevel: selection.reasoningLevel,
  });
  if (
    applied.providerId !== selection.providerId ||
    applied.model !== selection.model
  ) {
    toast.error("Could not switch to the routed model", {
      description: `${describe(tier, selection)} is not selectable in this composer.`,
    });
    return;
  }
  stripOverridePrefix(composer, result.classification.text);
  const data: SubmissionData = {
    route: {
      requestedTier: result.classification.tier,
      tier,
      providerId: selection.providerId,
      model: selection.model,
      reasoningLevel: applied.reasoningLevel ?? selection.reasoningLevel,
      reasons: result.classification.reasons.slice(0, 16),
      overridden: result.classification.overridden,
    },
  };
  await composer.submit({ experimental_data: data });
  toast.success(`Routed → ${describe(tier, selection)}`, {
    description: result.classification.reasons.join(", "),
  });
}

export async function sendRouted(composer: PluginComposerApi): Promise<void> {
  if (composer.isEmpty) {
    toast.error("Nothing to send", {
      description: "Type a message first, then choose Send routed.",
    });
    return;
  }
  if (composer.scope.kind === "queued-message") return;
  if (rpcClient === null) {
    toast.error("Model router is still loading");
    return;
  }
  try {
    const result = await rpcClient.call("route", {
      text: composer.text,
      planMode: false,
      projectMention: mentionsProject(composer.draft.mentions),
      threadId: composer.scope.kind === "thread" ? composer.scope.threadId : null,
    });
    const { resolution } = result;
    if (resolution.ok) {
      await sendWith(composer, result, resolution.tier, resolution.selection);
      return;
    }
    const { handoff, fallback } = resolution;
    if (handoff === null && fallback === null) {
      toast.error("No model to route to", { description: resolution.message });
      return;
    }
    toast(resolution.message, {
      duration: 15_000,
      ...(handoff === null
        ? {}
        : {
            action: {
              label: `Hand off to ${handoff.selection.providerDisplayName}`,
              onClick: () => {
                void sendWith(composer, result, handoff.tier, handoff.selection);
              },
            },
          }),
      ...(fallback === null
        ? {}
        : {
            cancel: {
              label: `Stay on ${fallback.selection.displayName}`,
              onClick: () => {
                void sendWith(
                  composer,
                  result,
                  fallback.tier,
                  fallback.selection,
                );
              },
            },
          }),
    });
  } catch (error) {
    toast.error("Routing failed", { description: errorMessage(error) });
  }
}

function RpcBridge() {
  const rpc = useRpc<typeof modelRouterRpcContract>();
  useEffect(() => {
    rpcClient = rpc;
  }, [rpc]);
  return null;
}

const sendRoutedItem: ComposerSendMenuItem = {
  id: "send-routed",
  label: "Send routed",
  icon: "GitBranch",
  description:
    "Pick a cheap, standard, deep or orchestrator model for this message, then send.",
  disabled: (composer) =>
    composer.isSubmittingBlocked || composer.scope.kind === "queued-message",
  run: ({ composer }) => sendRouted(composer),
};

function ModelRouterSettings() {
  const rpc = useRpc<typeof modelRouterRpcContract>();
  const [view, setView] = useState<ConfigurationView | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef(true);
  const savingRef = useRef(false);

  const refetch = useCallback(() => {
    if (savingRef.current) return;
    void rpc.call("getConfiguration", null).then(
      (next) => {
        if (!activeRef.current || savingRef.current) return;
        setView(next);
        setError(null);
      },
      (loadError: unknown) => {
        if (!activeRef.current) return;
        setError(errorMessage(loadError));
        setSaveState("error");
      },
    );
  }, [rpc]);

  useEffect(() => {
    activeRef.current = true;
    refetch();
    return () => {
      activeRef.current = false;
    };
  }, [refetch]);
  useRealtime(CONFIGURATION_CHANGED_CHANNEL, refetch);

  async function save(excludedModels: string[]): Promise<void> {
    savingRef.current = true;
    setSaveState("saving");
    setError(null);
    try {
      const saved = await rpc.call("setExcludedModels", { excludedModels });
      if (!activeRef.current) return;
      setView(saved);
      setSaveState("saved");
    } catch (saveError) {
      if (!activeRef.current) return;
      setError(errorMessage(saveError));
      setSaveState("error");
    } finally {
      savingRef.current = false;
    }
  }

  function setIncluded(keys: readonly string[], included: boolean): void {
    if (view === null) return;
    const excluded = new Set(view.excludedModels);
    for (const key of keys) {
      if (included) excluded.delete(key);
      else excluded.add(key);
    }
    void save([...excluded]);
  }

  if (view === null) {
    return (
      <p
        className={
          error === null
            ? "text-sm text-muted-foreground"
            : "text-sm text-destructive"
        }
        role={error === null ? "status" : "alert"}
      >
        {error ?? "Loading models…"}
      </p>
    );
  }

  const disabled = saveState === "saving";
  const excluded = new Set(view.excludedModels);

  return (
    <div className="w-full space-y-5">
      <div>
        <h3 className="text-sm font-medium text-foreground">
          Models used for routing
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Every model is included by default, including models that appear
          later. Routing skips unchecked models and falls back to the next
          entry or tier.
        </p>
      </div>

      {view.providers.length === 0 ? (
        <p className="text-sm text-muted-foreground">No providers available.</p>
      ) : (
        view.providers.map((provider) => {
          const keys = provider.models.map((model) => model.key);
          const allIncluded = provider.models.every((model) => model.included);
          return (
            <div key={provider.providerId} className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-sm font-medium text-foreground">
                    {provider.displayName}
                  </span>
                  {!provider.available || provider.loadError !== null ? (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {provider.available
                        ? `Model list failed: ${provider.loadError}`
                        : "Unavailable"}
                    </span>
                  ) : null}
                </div>
                {keys.length > 0 ? (
                  <Button
                    disabled={disabled}
                    onClick={() => setIncluded(keys, !allIncluded)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {allIncluded ? "Exclude all" : "Include all"}
                  </Button>
                ) : null}
              </div>
              {provider.models.length > 0 ? (
                <div className="overflow-hidden rounded-md border border-border/60">
                  <div className="divide-y divide-border/60">
                    {provider.models.map((model) => (
                      <label
                        key={model.key}
                        className="flex min-h-10 cursor-pointer items-center gap-3 px-3 py-2"
                      >
                        <Checkbox
                          aria-label={`${provider.displayName} ${model.displayName}`}
                          checked={model.included}
                          disabled={disabled}
                          onCheckedChange={(checked) =>
                            setIncluded([model.key], checked === true)
                          }
                        />
                        <span className="min-w-0 flex-1 truncate text-sm">
                          {model.displayName}
                          <span className="ml-2 text-xs text-muted-foreground">
                            {model.model}
                          </span>
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {model.tiers.join(", ")}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })
      )}

      <div className="border-t border-border/60 pt-4">
        <h3 className="text-sm font-medium text-foreground">Tiers</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Routing uses the first included, available entry. Change entries
          with <code>bb route tier &lt;tier&gt; &lt;provider/model:reasoning&gt;…</code>.
        </p>
        <div className="mt-2 space-y-2">
          {TIERS.map((tier) => (
            <div key={tier} className="text-sm">
              <div className="font-medium text-foreground">
                {tier}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {TIER_DESCRIPTIONS[tier]}
                </span>
              </div>
              <div className="text-xs text-muted-foreground">
                {view.tiers[tier].length === 0
                  ? "No models"
                  : view.tiers[tier]
                      .map((entry) => {
                        const key = modelKey(entry.providerId, entry.model);
                        return `${key}:${entry.reasoningLevel}${excluded.has(key) ? " (excluded)" : ""}`;
                      })
                      .join(" → ")}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex min-h-5 justify-end" aria-live="polite">
        {error !== null ? (
          <span className="text-xs text-destructive" role="alert">
            {error}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground" role="status">
            {saveState === "saving"
              ? "Saving…"
              : saveState === "saved"
                ? "Saved"
                : ""}
          </span>
        )}
      </div>
    </div>
  );
}

async function shiftComposerModel(
  composer: PluginComposerApi,
  direction: ShiftDirection,
): Promise<void> {
  const result = shiftModel(
    composer.selection?.providerId,
    composer.selection?.model,
    direction,
  );
  if (result.kind === "unknown") {
    toast.error("Current model is not in the Haiku, Sonnet, Opus, Fable list");
    return;
  }
  if (result.kind === "edge") {
    toast.info(
      `Already on ${result.name}, the ${direction === "up" ? "highest" : "lowest"} model`,
    );
    return;
  }
  try {
    await composer.setSelection({ model: result.model });
    toast.success(`Model: ${result.name}`);
  } catch (error) {
    toast.error(errorMessage(error));
  }
}

export default definePluginApp((app) => {
  app.composer.customize({
    id: "model-router",
    scopes: ["new-thread"],
    sendMenu: [sendRoutedItem],
    banners: [{ id: "rpc-bridge", chrome: "bare", component: RpcBridge }],
  });
  app.composer.experimental_registerCommand({
    id: "send-routed",
    title: "Send routed",
    defaultShortcut: { key: "Enter", mod: true, alt: true },
    run: ({ composer }) => sendRouted(composer),
  });
  app.composer.experimental_registerCommand({
    id: "model-up",
    title: "Switch to a stronger model",
    defaultShortcut: { key: "<", mod: true, shift: true },
    run: ({ composer }) => shiftComposerModel(composer, "up"),
  });
  app.composer.experimental_registerCommand({
    id: "model-down",
    title: "Switch to a cheaper model",
    defaultShortcut: { key: ">", mod: true, shift: true },
    run: ({ composer }) => shiftComposerModel(composer, "down"),
  });
  app.slots.settingsSection({
    id: "models",
    component: ModelRouterSettings,
  });
});
