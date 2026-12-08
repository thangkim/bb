import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { ImageContextMenuOverlay } from "./ImageContextMenu";
import { mountImageCopy } from "./image-copy";
import { mountMessageImageCopy } from "./message-images";

export default definePluginApp((app) => {
  app.contentScripts.register({
    id: "image-copy",
    mount: ({ signal }) => mountImageCopy(signal),
  });
  app.contentScripts.register({
    id: "message-images",
    mount: ({ signal }) => mountMessageImageCopy(signal),
  });
  app.slots.experimental_appOverlay({
    id: "image-context-menu",
    component: ImageContextMenuOverlay,
  });
});
