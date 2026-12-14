import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  definePluginApp,
  type PluginCommandRegistration,
} from "@get-bb/plugin-sdk/app";
import { useAnnotationSession } from "./annotation-session.js";
import {
  appAnnotationTarget,
  canCopyOpenAnnotation,
  canSubmitOpenAnnotation,
  copyOpenAnnotation,
  onAppAnnotationToggle,
  requestAppAnnotationToggle,
  submitOpenAnnotation,
} from "./app-target.js";
import { AnnotationMentionPreviewOverlay } from "./mention-preview.js";
import { mountModalShortcut } from "./modal-shortcut.js";

export const APP_ANNOTATION_COMMAND_ID = "annotate-app";
export const copyAnnotationPromptCommand: PluginCommandRegistration = {
  id: "copy-annotation-prompt",
  title: "Copy all annotation prompts",
  defaultShortcut: { key: "c", control: true },
  isAvailable: canCopyOpenAnnotation,
  run: copyOpenAnnotation,
};

export const submitAnnotationCommand: PluginCommandRegistration = {
  id: "submit-annotation",
  title: "Add annotation to prompt",
  defaultShortcut: { key: "Enter", mod: true },
  isAvailable: canSubmitOpenAnnotation,
  run: submitOpenAnnotation,
};

export function AppAnnotationsOverlay() {
  const { state, error, notice, toggle, clear, scope } =
    useAnnotationSession(appAnnotationTarget);
  const scopeKey = JSON.stringify(scope);
  const previousScopeKey = useRef(scopeKey);

  useEffect(() => onAppAnnotationToggle(toggle), [toggle]);

  useEffect(() => {
    if (previousScopeKey.current === scopeKey) return;
    previousScopeKey.current = scopeKey;
    clear().catch(() => undefined);
  }, [clear, scopeKey]);

  if (!state.active && error === null && notice === null) {
    return null;
  }
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full border border-border bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-md",
        error !== null && "text-destructive",
      )}
    >
      {error ??
        notice ??
        "Annotating bb: click an element to comment. Esc to stop."}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({
    id: "app-annotations",
    component: AppAnnotationsOverlay,
  });
  app.slots.experimental_appOverlay({
    id: "annotation-mention-preview",
    component: AnnotationMentionPreviewOverlay,
  });
  app.commands.register({
    id: APP_ANNOTATION_COMMAND_ID,
    title: "Annotate bb interface",
    defaultShortcut: { key: "b", alt: true, shift: true },
    run: () => requestAppAnnotationToggle(),
  });
  app.contentScripts.register({
    id: "annotate-while-modal-open",
    mount: ({ signal }) => mountModalShortcut(signal),
  });
  app.commands.register(copyAnnotationPromptCommand);
  app.commands.register(submitAnnotationCommand);
});
