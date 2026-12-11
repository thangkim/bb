import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Task } from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import { useTasksRpc } from "../../shell/data.js";
import { positionBetween } from "../tasks/reorder.js";
import {
  beginEdit,
  pendingIds,
  reconcileEntries,
  settleFailure,
  settleSuccess,
  type TaskEdit,
  type TaskEntries,
} from "./optimistic.js";
import { useLatestRef } from "../../components/use-latest-ref.js";

interface ListTaskEditController {
  entries: TaskEntries;
  pending: ReadonlySet<string>;
  edit: (task: Task, patch: TaskEdit) => void;
  reorder: (
    task: Task,
    before: Task | undefined,
    after: Task | undefined,
  ) => void;
  remove: (task: Task) => void;
  duplicate: (task: Task, next: Task | undefined) => void;
}

export function useListTaskEdits(
  serverTasks: readonly Task[] | undefined,
  onError: (message: string) => void,
): ListTaskEditController {
  const rpc = useTasksRpc();
  const [entries, setEntries] = useState<TaskEntries>(() => new Map());
  const genRef = useRef(0);
  const onErrorRef = useLatestRef(onError);

  useEffect(() => {
    if (serverTasks === undefined) return;
    setEntries((prev) => reconcileEntries(prev, serverTasks));
  }, [serverTasks]);

  const edit = useCallback(
    (task: Task, patch: TaskEdit) => {
      const gen = (genRef.current += 1);
      setEntries((prev) => beginEdit(prev, task.id, patch, gen));

      void rpc.call("updateTask", { taskId: task.id, ...patch }).then(
        (result) => {
          if (result.ok) {
            setEntries((prev) =>
              settleSuccess(prev, task.id, patch, gen, result.task),
            );
          } else {
            setEntries((prev) => settleFailure(prev, task.id, patch, gen));
            onErrorRef.current(result.error.message);
          }
        },
        (error: unknown) => {
          setEntries((prev) => settleFailure(prev, task.id, patch, gen));
          onErrorRef.current(errorMessage(error));
        },
      );
    },
    [rpc, onErrorRef],
  );

  const reorder = useCallback(
    (task: Task, before: Task | undefined, after: Task | undefined) => {
      const gen = (genRef.current += 1);
      const patch: TaskEdit = { position: positionBetween(before, after) };
      setEntries((prev) => beginEdit(prev, task.id, patch, gen));

      void rpc
        .call("reorderTask", {
          taskId: task.id,
          beforeTaskId: before?.id ?? null,
          afterTaskId: after?.id ?? null,
        })
        .then(
          (result) => {
            setEntries((prev) =>
              settleSuccess(prev, task.id, patch, gen, result.task),
            );
          },
          (error: unknown) => {
            setEntries((prev) => settleFailure(prev, task.id, patch, gen));
            onErrorRef.current(errorMessage(error));
          },
        );
    },
    [rpc, onErrorRef],
  );

  const remove = useCallback(
    (task: Task) => {
      void rpc.call("deleteTask", { taskId: task.id }).then(
        (result) => {
          if (!result.deleted) {
            onErrorRef.current("Couldn't delete the task");
          }
        },
        (error: unknown) => {
          onErrorRef.current(errorMessage(error));
        },
      );
    },
    [rpc, onErrorRef],
  );

  const duplicate = useCallback(
    (task: Task, next: Task | undefined) => {
      void rpc
        .call("createTask", {
          projectId: task.projectId,
          title: task.title,
          description: task.description,
          status: task.status === "done" ? "todo" : task.status,
          priority: task.priority,
          dueDate: task.dueDate,
          labelIds: [...task.labelIds],
        })
        .then(
          async (result) => {
            if (!result.ok) {
              onErrorRef.current(result.error.message);
              return;
            }
            await rpc.call("reorderTask", {
              taskId: result.task.id,
              beforeTaskId: task.id,
              afterTaskId: next?.id ?? null,
            });
          },
        )
        .catch((error: unknown) => {
          onErrorRef.current(errorMessage(error));
        });
    },
    [rpc, onErrorRef],
  );

  const pending = useMemo(() => pendingIds(entries), [entries]);

  return { entries, pending, edit, reorder, remove, duplicate };
}
