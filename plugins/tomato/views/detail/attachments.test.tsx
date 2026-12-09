// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Attachment } from "../../shared/contract.js";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { ATTACHMENT_PREVIEW_TAB } from "../../shared/preview-tab.js";
import { attachmentDownloadUrl } from "../../shared/attachments.js";
import { TasksEditor } from "../../editor/tasks-editor.js";
import { AttachmentPreviewTab } from "./attachments.js";
import { useDescriptionFiles } from "./description-files.js";
import { DetailFileActions } from "./layout.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function imageAttachment(overrides: Partial<Attachment> = {}): Attachment {
  return {
    id: "01JIMAGE0000000000000000AA",
    projectId: null,
    taskId: "01JTASK00000000000000000AA",
    commentId: null,
    fileName: "diagram.png",
    mime: "image/png",
    sizeBytes: 1024,
    isImage: true,
    createdAt: "2026-07-16T00:00:00.000Z",
    ...overrides,
  };
}

function DescriptionHarness({
  attachments,
  markdown,
  onChange,
  onError,
}: {
  attachments: Attachment[];
  markdown: string;
  onChange: (markdown: string) => void;
  onError: (message: string) => void;
}) {
  const files = useDescriptionFiles({
    owner: { taskId: "01JTASK00000000000000000AA" },
    attachments,
    onAttachmentsChanged: () => {},
    onError,
  });
  return (
    <>
      <TasksEditor
        value={markdown}
        onChange={onChange}
        {...files.editorProps}
      />
      {files.preview}
      <DetailFileActions onPickFiles={files.pickFiles} />
    </>
  );
}

function renderDescription(
  attachments: Attachment[],
  markdown: string,
  openFixedTab: () => boolean = () => false,
) {
  const onChange = vi.fn();
  const onError = vi.fn();
  const slot = renderSlot(
    { component: DescriptionHarness },
    { attachments, markdown, onChange, onError },
    { experimental_openFixedTab: openFixedTab },
  );
  return { slot, onChange, onError };
}

function fileLink(container: HTMLElement, attachmentId: string): HTMLElement {
  const link = container.querySelector(
    `a[href="${attachmentDownloadUrl(attachmentId)}"]`,
  );
  if (!(link instanceof HTMLElement)) throw new Error("Expected file link");
  return link;
}

describe("file links in the description", () => {
  const markdownFile = imageAttachment({
    id: "01JFILE00000000000000000A1",
    fileName: "report.md",
    mime: "text/markdown",
    sizeBytes: 2048,
    isImage: false,
  });
  const markdown = `See [Q3 report](${attachmentDownloadUrl(markdownFile.id)}) here.`;

  it("does not render a separate attachments list", () => {
    const { slot } = renderDescription([markdownFile], "Plain text.");
    expect(slot.queryByText("report.md")).toBeNull();
    expect(slot.getByRole("button", { name: "Insert file" })).toBeTruthy();
  });

  it("opens a markdown file link in the page's Preview tab", () => {
    const { slot } = renderDescription([markdownFile], markdown, () => true);

    fireEvent.click(fileLink(slot.container, markdownFile.id));

    expect(slot.inspection.experimental_fixedTabOpenCalls).toEqual([
      {
        surface: { kind: "current" },
        panelId: "tasks",
        tabId: "preview",
        target: {
          attachmentId: "01JFILE00000000000000000A1",
          fileName: "report.md",
          sizeBytes: 2048,
        },
      },
    ]);
  });

  it("falls back to the viewer dialog where the surface has no Preview tab", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("# Findings\n\nForum needs")),
    );
    const { slot } = renderDescription([markdownFile], markdown);

    fireEvent.click(fileLink(slot.container, markdownFile.id));

    const dialog = await slot.findByRole("dialog", { name: "report.md" });
    await waitFor(() => expect(dialog.textContent).toContain("Forum needs"));
  });

  it("downloads other file types", () => {
    const pdf = imageAttachment({
      id: "01JFILE00000000000000000A2",
      fileName: "spec.pdf",
      mime: "application/pdf",
      isImage: false,
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const { slot } = renderDescription(
      [pdf],
      `[spec.pdf](${attachmentDownloadUrl(pdf.id)})`,
    );

    fireEvent.click(fileLink(slot.container, pdf.id));

    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.getAttribute("download")).toBe("spec.pdf");
    expect(anchor.getAttribute("href")).toBe(attachmentDownloadUrl(pdf.id));
    click.mockRestore();
  });

  it("inserts picked files into the description as a link", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/token")
          ? Response.json({ token: "token" })
          : Response.json({
              attachmentId: "01JFILE00000000000000000A3",
              url: attachmentDownloadUrl("01JFILE00000000000000000A3"),
            }),
      ),
    );
    const { slot, onChange, onError } = renderDescription([], "Intro");
    const input = slot.container.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error("no input");

    fireEvent.change(input, {
      target: {
        files: [new File(["# Notes"], "notes.md", { type: "text/markdown" })],
      },
    });

    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(
        expect.stringContaining(
          `[notes.md](${attachmentDownloadUrl("01JFILE00000000000000000A3")})`,
        ),
      ),
    );
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("Markdown preview panel tab", () => {
  it("renders the targeted file and clears back to the empty state", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("# Findings\n\nForum needs"));
    vi.stubGlobal("fetch", fetchMock);
    const slot = renderSlot(
      { component: AttachmentPreviewTab },
      {},
      {
        experimental_fixedTabTarget: {
          panelId: ATTACHMENT_PREVIEW_TAB.panelId,
          tabId: ATTACHMENT_PREVIEW_TAB.id,
          target: {
            attachmentId: "01JFILE00000000000000000A1",
            fileName: "report.md",
            sizeBytes: 2048,
          },
        },
      },
    );

    await waitFor(() =>
      expect(slot.getByTestId("bb-markdown").textContent).toContain(
        "Forum needs",
      ),
    );
    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      "attachmentId=01JFILE00000000000000000A1",
    );
    expect(slot.queryByRole("dialog")).toBeNull();

    fireEvent.click(slot.getByRole("button", { name: "Close file" }));

    expect(await slot.findByText("No file open")).toBeTruthy();
  });

  it("rejects malformed targets", () => {
    const { validate } = ATTACHMENT_PREVIEW_TAB.experimental_target;
    expect(validate({ attachmentId: "", fileName: "a.md", sizeBytes: 1 })).toBe(
      false,
    );
    expect(validate({ attachmentId: "x", fileName: "a.md" })).toBe(false);
    expect(validate(["x"])).toBe(false);
    expect(
      validate({ attachmentId: "x", fileName: "a.md", sizeBytes: 1 }),
    ).toBe(true);
  });
});
