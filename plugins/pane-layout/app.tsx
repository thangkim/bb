import { definePluginApp } from "@get-bb/plugin-sdk/app";
import arrangement from "./arrangement/app";
import collapse from "./collapse/app";
import sidebarWidth from "./sidebar-width/app";
import splits from "./splits/app";

export default definePluginApp((app) => {
  collapse.setup(app);
  splits.setup(app);
  arrangement.setup(app);
  sidebarWidth.setup(app);
});
