import { useEffect } from "react";
import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { installSidebarWidth } from "./sidebar-width";

function SidebarWidthHost() {
  useEffect(() => installSidebarWidth(), []);
  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({
    id: "sidebar-width",
    component: SidebarWidthHost,
  });
});
