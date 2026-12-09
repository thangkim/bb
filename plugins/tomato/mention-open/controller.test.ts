// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { tomatoMention } from "./controller.js";

function pill(resource: unknown, parent?: HTMLElement): HTMLElement {
  const element = document.createElement("span");
  element.setAttribute(
    "data-prompt-mention-resource",
    JSON.stringify(resource),
  );
  (parent ?? document.body).append(element);
  return element;
}

const TASK_ID = "01JAAAAAAAAAAAAAAAAAAAAAAA";

describe("tomatoMention", () => {
  it("reads task and project ids from Tomato mention pills", () => {
    expect(
      tomatoMention(
        pill({
          kind: "plugin",
          pluginId: "tomato",
          itemId: `task:${TASK_ID}`,
          label: "A",
        }),
      ),
    ).toEqual({ kind: "task", taskId: TASK_ID });
    expect(
      tomatoMention(
        pill({
          kind: "plugin",
          pluginId: "tomato",
          itemId: `project:${TASK_ID}`,
          label: "A",
        }),
      ),
    ).toEqual({ kind: "project", projectId: TASK_ID });
  });

  it("ignores pills from other plugins and other mention kinds", () => {
    expect(
      tomatoMention(
        pill({
          kind: "plugin",
          pluginId: "linear",
          itemId: `task:${TASK_ID}`,
          label: "A",
        }),
      ),
    ).toBeNull();
    expect(
      tomatoMention(pill({ kind: "thread", threadId: "thr_a", label: "A" })),
    ).toBeNull();
  });

  it("ignores pills inside the composer editor", () => {
    const editor = document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    document.body.append(editor);
    expect(
      tomatoMention(
        pill(
          {
            kind: "plugin",
            pluginId: "tomato",
            itemId: `task:${TASK_ID}`,
            label: "A",
          },
          editor,
        ),
      ),
    ).toBeNull();
  });
});
