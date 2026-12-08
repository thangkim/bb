import { errorMessage } from "../../shared/errors.js";

export interface DescriptionSaveOutcome {
  ok: boolean;
  errorMessage?: string;
}

interface DescriptionSaverOptions {
  save(taskId: string, markdown: string): Promise<DescriptionSaveOutcome>;
  onError(message: string): void;
  delayMs: number;
  schedule?(run: () => void, delayMs: number): () => void;
}

export interface DescriptionSaver {
  onChange(taskId: string, markdown: string): void;
  flush(): void;
  hasPending(): boolean;
}

export function createDescriptionSaver(
  options: DescriptionSaverOptions,
): DescriptionSaver {
  const schedule =
    options.schedule ??
    ((run: () => void, delayMs: number) => {
      const timer = setTimeout(run, delayMs);
      return () => clearTimeout(timer);
    });

  let cancelTimer: (() => void) | undefined;
  let pending: { taskId: string; markdown: string } | undefined;

  const runSave = async (attempt: { taskId: string; markdown: string }) => {
    try {
      const result = await options.save(attempt.taskId, attempt.markdown);
      if (result.ok) {
        if (pending === attempt) pending = undefined;
      } else {
        options.onError(
          result.errorMessage ?? "Could not save the description",
        );
      }
    } catch (error) {
      options.onError(errorMessage(error));
    }
  };

  return {
    onChange(taskId, markdown) {
      pending = { taskId, markdown };
      cancelTimer?.();
      const attempt = pending;
      cancelTimer = schedule(() => {
        void runSave(pending ?? attempt);
      }, options.delayMs);
    },
    flush() {
      cancelTimer?.();
      cancelTimer = undefined;
      if (pending !== undefined) void runSave(pending);
    },
    hasPending: () => pending !== undefined,
  };
}
