import { definePluginApp } from "@get-bb/plugin-sdk/app";
import "./app.css";
import { openKeyboardSettings } from "./keyboard-settings";
import { mountSelectionShortcuts } from "./selection-shortcuts";

export default definePluginApp((app) => {
  app.commands.register({
    id: "open-keyboard-settings",
    title: "Open keyboard shortcuts settings",
    defaultShortcut: { key: "/", mod: true },
    run: openKeyboardSettings,
  });
  app.contentScripts.register({
    id: "selection-shortcuts",
    mount: ({ signal }) => mountSelectionShortcuts(signal),
  });
});
