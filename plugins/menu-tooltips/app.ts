import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { mountMenuTooltips } from "./menu-tooltip.js";

export default definePluginApp((app) => {
  app.contentScripts.register({
    id: "menu-tooltips",
    mount({ signal }) {
      return mountMenuTooltips(signal);
    },
  });
});
