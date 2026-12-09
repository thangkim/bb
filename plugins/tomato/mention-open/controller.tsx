import { useEffect } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import type { TasksRpcContract } from "../shared/contract.js";
import { errorMessage } from "../shared/errors.js";
import { useLatestRef } from "../components/use-latest-ref.js";
import { useTasksNavigation } from "../shell/routes.js";

const PLUGIN_ID = "tomato";
const RESOURCE_ATTR = "data-prompt-mention-resource";
const PILL_SELECTOR = `[${RESOURCE_ATTR}*='"pluginId":"${PLUGIN_ID}"']`;
const EDITABLE_SELECTOR = '[contenteditable="true"]';

export type TomatoMention =
  | { kind: "task"; taskId: string }
  | { kind: "project"; projectId: string };

function parseItemId(itemId: string): TomatoMention | null {
  const separator = itemId.indexOf(":");
  if (separator === -1) return null;
  const id = itemId.slice(separator + 1);
  if (id.length === 0) return null;
  const provider = itemId.slice(0, separator);
  if (provider === "task") return { kind: "task", taskId: id };
  if (provider === "project") return { kind: "project", projectId: id };
  return null;
}

export function tomatoMention(element: Element): TomatoMention | null {
  if (element.closest(EDITABLE_SELECTOR)) return null;
  const raw = element.getAttribute(RESOURCE_ATTR);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      "kind" in parsed &&
      parsed.kind === "plugin" &&
      "pluginId" in parsed &&
      parsed.pluginId === PLUGIN_ID &&
      "itemId" in parsed &&
      typeof parsed.itemId === "string"
    ) {
      return parseItemId(parsed.itemId);
    }
  } catch {}
  return null;
}

export function MentionOpenController() {
  const rpc = useRpc<TasksRpcContract>();
  const navigation = useLatestRef(useTasksNavigation());

  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = `${PILL_SELECTOR}:not(${EDITABLE_SELECTOR} *) { cursor: pointer; }`;
    document.head.append(style);

    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const pill = event.target.closest(`[${RESOURCE_ATTR}]`);
      if (pill === null) return;
      const mention = tomatoMention(pill);
      if (mention === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (mention.kind === "project") {
        navigation.current.go({
          kind: "project",
          projectId: mention.projectId,
        });
        return;
      }
      void rpc
        .call("getTask", { taskId: mention.taskId })
        .then(({ task }) => {
          if (task !== null) {
            navigation.current.go({ kind: "task", taskKey: task.key });
          }
        })
        .catch((error: unknown) => {
          console.warn(`Tomato mention open failed: ${errorMessage(error)}`);
        });
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      style.remove();
    };
  }, [rpc, navigation]);

  return null;
}
