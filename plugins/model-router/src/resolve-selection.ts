import {
  modelKey,
  TIER_FALLBACK_ORDER,
  type Tier,
  type TierEntry,
  type TierTable,
} from "./tiers.js";

export interface CatalogModel {
  id: string;
  model: string;
  displayName: string;
  reasoningLevels: readonly string[];
  defaultReasoningLevel: string;
}

export interface CatalogProvider {
  providerId: string;
  displayName: string;
  available: boolean;
  models: readonly CatalogModel[];
}

export interface RoutedSelection {
  providerId: string;
  model: string;
  reasoningLevel: string;
  displayName: string;
  providerDisplayName: string;
}

export type Resolution =
  | {
      ok: true;
      requestedTier: Tier;
      tier: Tier;
      selection: RoutedSelection;
      notes: string[];
    }
  | {
      ok: false;
      requestedTier: Tier;
      message: string;
      handoff: { tier: Tier; selection: RoutedSelection } | null;
      fallback: { tier: Tier; selection: RoutedSelection } | null;
      notes: string[];
    };

export interface ResolveInput {
  tier: Tier;
  table: TierTable;
  catalog: readonly CatalogProvider[];
  excludedModels: ReadonlySet<string>;
  lockedProviderId: string | null;
}

const LEVEL_ORDER = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "ultracode",
];

export function fitReasoningLevel(
  requested: string,
  model: CatalogModel,
): string {
  const supported = model.reasoningLevels;
  if (supported.length === 0 || supported.includes(requested)) {
    return supported.length === 0 ? model.defaultReasoningLevel : requested;
  }
  const rank = LEVEL_ORDER.indexOf(requested);
  if (rank === -1) return model.defaultReasoningLevel;
  const ranked = supported
    .map((level) => ({ level, rank: LEVEL_ORDER.indexOf(level) }))
    .filter((candidate) => candidate.rank !== -1);
  const below = ranked
    .filter((candidate) => candidate.rank < rank)
    .sort((left, right) => right.rank - left.rank)[0];
  if (below !== undefined) return below.level;
  const above = ranked
    .filter((candidate) => candidate.rank > rank)
    .sort((left, right) => left.rank - right.rank)[0];
  return above?.level ?? model.defaultReasoningLevel;
}

type EntryCheck =
  | { ok: true; selection: RoutedSelection }
  | { ok: false; why: "excluded" | "unavailable" | "provider-locked" };

function findModel(
  provider: CatalogProvider,
  model: string,
): CatalogModel | undefined {
  return provider.models.find(
    (candidate) => candidate.model === model || candidate.id === model,
  );
}

function checkEntry(
  entry: TierEntry,
  input: Pick<ResolveInput, "catalog" | "excludedModels">,
  lockedProviderId: string | null,
): EntryCheck {
  const provider = input.catalog.find(
    (candidate) => candidate.providerId === entry.providerId,
  );
  const model =
    provider?.available === true ? findModel(provider, entry.model) : undefined;
  if (provider === undefined || model === undefined) {
    return { ok: false, why: "unavailable" };
  }
  if (input.excludedModels.has(modelKey(provider.providerId, model.model))) {
    return { ok: false, why: "excluded" };
  }
  if (lockedProviderId !== null && provider.providerId !== lockedProviderId) {
    return { ok: false, why: "provider-locked" };
  }
  return {
    ok: true,
    selection: {
      providerId: provider.providerId,
      model: model.model,
      reasoningLevel: fitReasoningLevel(entry.reasoningLevel, model),
      displayName: model.displayName,
      providerDisplayName: provider.displayName,
    },
  };
}

function pick(
  input: ResolveInput,
  lockedProviderId: string | null,
): {
  hit: { tier: Tier; selection: RoutedSelection } | null;
  notes: string[];
} {
  const notes: string[] = [];
  for (const tier of TIER_FALLBACK_ORDER[input.tier]) {
    const entries = input.table[tier];
    const checks = entries.map((entry) =>
      checkEntry(entry, input, lockedProviderId),
    );
    const hit = checks.find((check) => check.ok);
    if (hit !== undefined && hit.ok) {
      return { hit: { tier, selection: hit.selection }, notes };
    }
    if (entries.length === 0) {
      notes.push(`${tier} has no models configured`);
    } else if (checks.every((check) => !check.ok && check.why === "excluded")) {
      notes.push(`every ${tier} model is excluded by settings`);
    } else if (
      checks.some((check) => !check.ok && check.why === "provider-locked")
    ) {
      notes.push(`${tier} has no model on this thread's provider`);
    } else {
      notes.push(`no ${tier} model is available or included`);
    }
  }
  return { hit: null, notes };
}

export function resolveSelection(input: ResolveInput): Resolution {
  const locked = pick(input, input.lockedProviderId);
  if (locked.hit !== null && locked.hit.tier === input.tier) {
    return {
      ok: true,
      requestedTier: input.tier,
      tier: locked.hit.tier,
      selection: locked.hit.selection,
      notes: locked.notes,
    };
  }
  if (input.lockedProviderId !== null) {
    const unlocked = pick(input, null);
    if (
      unlocked.hit !== null &&
      unlocked.hit.tier === input.tier &&
      unlocked.hit.selection.providerId !== input.lockedProviderId
    ) {
      return {
        ok: false,
        requestedTier: input.tier,
        message: `${input.tier} routes to ${unlocked.hit.selection.providerDisplayName} ${unlocked.hit.selection.displayName}, which needs a new thread`,
        handoff: unlocked.hit,
        fallback: locked.hit,
        notes: locked.notes,
      };
    }
  }
  if (locked.hit !== null) {
    return {
      ok: true,
      requestedTier: input.tier,
      tier: locked.hit.tier,
      selection: locked.hit.selection,
      notes: locked.notes,
    };
  }
  return {
    ok: false,
    requestedTier: input.tier,
    message:
      input.lockedProviderId === null
        ? "No included model is available for any tier. Include more models in Model router settings."
        : "No included model on this thread's provider is available for any tier.",
    handoff: null,
    fallback: null,
    notes: locked.notes,
  };
}
