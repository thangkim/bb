export const MODEL_LADDER = {
  providerId: "claude-code",
  models: [
    { model: "claude-haiku-5-5", name: "Haiku 5.5" },
    { model: "claude-sonnet-5-5", name: "Sonnet 5.5" },
    { model: "claude-opus-5-5", name: "Opus 5.5" },
    { model: "claude-fable-5-2", name: "Fable 5.2" },
  ],
} as const;

export type ShiftDirection = "up" | "down";

export type ShiftResult =
  | { kind: "switch"; model: string; name: string }
  | { kind: "edge"; name: string }
  | { kind: "unknown" };

export function shiftModel(
  providerId: string | undefined,
  current: string | undefined,
  direction: ShiftDirection,
): ShiftResult {
  if (providerId !== MODEL_LADDER.providerId || current === undefined) {
    return { kind: "unknown" };
  }
  const index = MODEL_LADDER.models.findIndex(
    (entry) => entry.model === current,
  );
  if (index === -1) return { kind: "unknown" };
  const target = MODEL_LADDER.models[index + (direction === "up" ? 1 : -1)];
  if (target === undefined) {
    return { kind: "edge", name: MODEL_LADDER.models[index]!.name };
  }
  return { kind: "switch", model: target.model, name: target.name };
}
