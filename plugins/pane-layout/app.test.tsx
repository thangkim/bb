import { describe, expect, it } from "vitest";
import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app"));

describe("pane-layout composition", () => {
  it("registers every module's overlays and thread actions once", () => {
    expect(app.appOverlays.map((overlay) => overlay.id)).toEqual([
      "collapsed-strips",
      "controller",
      "split-tabs",
      "pane-arrangement-menu",
      "sidebar-width",
    ]);
    const actionIds = app.threadActions.map((action) => action.id);
    expect(new Set(actionIds).size).toBe(actionIds.length);
    expect(actionIds).toContain("minimize-pane");
    expect(actionIds).toContain("full-screen");
  });
});
