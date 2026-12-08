import type {
  CreatePresetInput,
  Preset,
  PresetEnvironmentKind,
  UpdatePresetInput,
} from "../types";
import type { PluginDatabase, PresetRow } from "../row-types";
import { nowIso, createOrValidateUlid } from "../ids";
import { requireNonEmpty, validatePresetEnvironment } from "../validation";
import { presetFromRow } from "../rows";

export function createPresetStore(db: PluginDatabase) {
  const getPresetRow = db.prepare<[string], PresetRow>(
    "SELECT * FROM presets WHERE id = ?",
  );

  function getPreset(id: string): Preset | undefined {
    const row = getPresetRow.get(id);
    return row ? presetFromRow(row) : undefined;
  }

  function requirePreset(id: string): Preset {
    const preset = getPreset(id);
    if (!preset) throw new Error(`Preset not found: ${id}`);
    return preset;
  }

  function createPreset(input: CreatePresetInput): Preset {
    const id = createOrValidateUlid(input.id);
    const environment = validatePresetEnvironment(input);
    db.prepare<
      [
        string,
        string,
        string,
        string,
        string,
        "default" | "fast" | null,
        string,
        PresetEnvironmentKind,
        string | null,
        string | null,
        string,
        number,
        string,
      ]
    >(
      `
      INSERT INTO presets (
        id, name, provider_id, model_id, reasoning_level, service_tier,
        permission_mode,
        environment_kind, base_branch, machine_id, instructions, builtin,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      id,
      requireNonEmpty(input.name, "Preset name"),
      requireNonEmpty(input.providerId, "Preset providerId"),
      requireNonEmpty(input.modelId, "Preset modelId"),
      requireNonEmpty(input.reasoningLevel, "Preset reasoningLevel"),
      input.serviceTier,
      requireNonEmpty(input.permissionMode, "Preset permissionMode"),
      environment.environmentKind,
      environment.baseBranch,
      environment.machineId,
      input.instructions,
      input.builtin ? 1 : 0,
      nowIso(),
    );
    return requirePreset(id);
  }

  function listPresets(): Preset[] {
    return db
      .prepare<[], PresetRow>(
        "SELECT * FROM presets ORDER BY builtin DESC, name COLLATE NOCASE, id",
      )
      .all()
      .map(presetFromRow);
  }

  function updatePreset(id: string, input: UpdatePresetInput): Preset {
    const current = requirePreset(id);
    const environment = validatePresetEnvironment({
      environmentKind: input.environmentKind ?? current.environmentKind,
      baseBranch:
        input.baseBranch === undefined ? current.baseBranch : input.baseBranch,
      machineId:
        input.machineId === undefined ? current.machineId : input.machineId,
    });
    db.prepare<
      [
        string,
        string,
        string,
        string,
        "default" | "fast" | null,
        string,
        PresetEnvironmentKind,
        string | null,
        string | null,
        string,
        number,
        string,
      ]
    >(
      `
      UPDATE presets SET
        name = ?, provider_id = ?, model_id = ?, reasoning_level = ?,
        service_tier = ?, permission_mode = ?, environment_kind = ?, base_branch = ?,
        machine_id = ?, instructions = ?, builtin = ?
      WHERE id = ?
    `,
    ).run(
      input.name === undefined
        ? current.name
        : requireNonEmpty(input.name, "Preset name"),
      input.providerId === undefined
        ? current.providerId
        : requireNonEmpty(input.providerId, "Preset providerId"),
      input.modelId === undefined
        ? current.modelId
        : requireNonEmpty(input.modelId, "Preset modelId"),
      input.reasoningLevel === undefined
        ? current.reasoningLevel
        : requireNonEmpty(input.reasoningLevel, "Preset reasoningLevel"),
      input.serviceTier === undefined ? current.serviceTier : input.serviceTier,
      input.permissionMode === undefined
        ? current.permissionMode
        : requireNonEmpty(input.permissionMode, "Preset permissionMode"),
      environment.environmentKind,
      environment.baseBranch,
      environment.machineId,
      input.instructions ?? current.instructions,
      (input.builtin ?? current.builtin) ? 1 : 0,
      id,
    );
    return requirePreset(id);
  }

  function deletePreset(id: string): boolean {
    return (
      db.prepare<[string]>("DELETE FROM presets WHERE id = ?").run(id).changes >
      0
    );
  }

  return {
    getPreset,
    createPreset,
    listPresets,
    updatePreset,
    deletePreset,
  };
}
