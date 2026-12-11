// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installTestPluginRuntime } from "@get-bb/plugin-sdk/testing/app";

installTestPluginRuntime();
const { InlineTitle } = await import("./inline-title.js");
const { ItemRowGrid } = await import("./item-row.js");

afterEach(cleanup);

function Row({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <>
      <ItemRowGrid
        expandLabel={title}
        expanded
        onToggleExpand={() => {}}
        checkbox={null}
        title={
          <InlineTitle
            title={title}
            openLabel={`Open ${title}`}
            inputLabel="Title"
            editing={false}
            onEditingChange={() => {}}
            onOpen={() => {}}
            onRename={() => {}}
          />
        }
        trailing={null}
        meta={null}
      />
      {children}
    </>
  );
}

function hoverGroupsOf(element: Element): string[] {
  return [...element.classList]
    .map((name) => /^group-hover\/([\w-]+):opacity-100$/.exec(name)?.[1])
    .filter((name): name is string => name !== undefined);
}

describe("InlineTitle edit icon", () => {
  it("reveals only the hovered row's icon, never a nested task's or its project's", () => {
    render(
      <div className="group/project">
        <Row title="Project">
          <div className="group/task">
            <Row title="Task A" />
          </div>
          <div className="group/task">
            <Row title="Task B" />
          </div>
        </Row>
      </div>,
    );
    const icons = screen.getAllByRole("button", { name: /^Rename / });
    expect(icons).toHaveLength(3);
    for (const icon of icons) {
      const groups = hoverGroupsOf(icon);
      expect(groups.length).toBeGreaterThan(0);
      for (const group of groups) {
        const owner = icon.parentElement?.closest(`[class~="group/${group}"]`);
        expect(owner).not.toBeNull();
        expect(
          owner?.querySelectorAll('button[aria-label^="Rename "]'),
        ).toHaveLength(1);
      }
    }
  });

  it("starts editing when the icon is clicked", () => {
    const onEditingChange = vi.fn();
    render(
      <InlineTitle
        title="Task"
        openLabel="Open Task"
        inputLabel="Title"
        editing={false}
        onEditingChange={onEditingChange}
        onOpen={() => {}}
        onRename={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Rename Task" }));
    expect(onEditingChange).toHaveBeenCalledWith(true);
  });

  it("commits a trimmed new title on Enter and ignores an unchanged one", () => {
    const onRename = vi.fn();
    render(
      <InlineTitle
        title="Task"
        openLabel="Open Task"
        inputLabel="Title"
        editing
        onEditingChange={() => {}}
        onOpen={() => {}}
        onRename={onRename}
      />,
    );
    const input = screen.getByRole("textbox", { name: "Title" });
    fireEvent.change(input, { target: { value: "  Renamed  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("Renamed");

    cleanup();
    onRename.mockClear();
    render(
      <InlineTitle
        title="Task"
        openLabel="Open Task"
        inputLabel="Title"
        editing
        onEditingChange={() => {}}
        onOpen={() => {}}
        onRename={onRename}
      />,
    );
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Title" }), {
      key: "Enter",
    });
    expect(onRename).not.toHaveBeenCalled();
  });
});
