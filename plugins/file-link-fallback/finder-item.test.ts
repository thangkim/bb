/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { enhanceMenu } from "./finder-item";

function menuWithOpenIn(): HTMLElement {
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  const trigger = document.createElement("div");
  trigger.setAttribute("role", "menuitem");
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.textContent = "Open in";
  menu.append(trigger);
  document.body.append(menu);
  return menu;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("open in Finder menu item", () => {
  it("adds one item before Open in, even when enhanced twice", () => {
    const menu = menuWithOpenIn();
    const controller = new AbortController();
    enhanceMenu(menu, controller.signal);
    enhanceMenu(menu, controller.signal);
    const labels = Array.from(menu.children).map((child) => child.textContent);
    expect(labels).toEqual(["Open in Finder", "Open in"]);
    controller.abort();
  });

  it("clicks the submenu Finder item, not itself", async () => {
    const menu = menuWithOpenIn();
    const controller = new AbortController();
    enhanceMenu(menu, controller.signal);
    const submenu = document.createElement("div");
    submenu.setAttribute("role", "menu");
    const real = document.createElement("div");
    real.setAttribute("role", "menuitem");
    real.textContent = "Open in Finder";
    const onReal = vi.fn();
    real.addEventListener("click", onReal);
    submenu.append(real);
    document.body.append(submenu);
    (menu.firstElementChild as HTMLElement).click();
    await vi.waitFor(() => expect(onReal).toHaveBeenCalledOnce());
    controller.abort();
  });

  it("does nothing for menus without Open in", () => {
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    enhanceMenu(menu, new AbortController().signal);
    expect(menu.children).toHaveLength(0);
  });
});
