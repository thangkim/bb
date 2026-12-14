import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { mountVoiceShortcut } from "./voice-shortcut";

export default definePluginApp((app) => {
  app.contentScripts.register({
    id: "voice-shortcut",
    mount: ({ signal }) => mountVoiceShortcut(signal),
  });
});
