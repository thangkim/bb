// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  copiedMessageImageUrl,
  extraImageUrls,
  messageImageUrls,
  mountMessageImageCopy,
} from "./message-images";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const FIRST = "http://localhost/api/attachments?path=%2Fa%2Ffirst.png";
const SECOND = "http://localhost/api/attachments?path=%2Fa%2Fsecond.png";
const THIRD = "http://localhost/api/attachments?path=%2Fa%2Fthird.jpg";

function bbMessageHtml(imageUrl: string): string {
  const payload = JSON.stringify({ version: 1, text: "hi", imageUrl });
  const escaped = payload.replaceAll('"', "&quot;");
  return `<meta name="bb-message" content="${escaped}"><pre>hi</pre><img src="${imageUrl}">`;
}

function mountMessage(urls: readonly string[]) {
  const column = document.createElement("div");
  column.setAttribute("data-message-column", "");
  for (const url of urls) {
    const button = document.createElement("button");
    button.className = "cursor-zoom-in overflow-hidden";
    const image = document.createElement("img");
    image.src = url;
    button.append(image);
    column.append(button);
  }
  const copy = document.createElement("button");
  copy.setAttribute("aria-label", "Copy message");
  column.append(copy);
  document.body.append(column);
  return { column, copy };
}

function mountComposer() {
  const shell = document.createElement("div");
  shell.setAttribute("data-promptbox-shell", "");
  const editor = document.createElement("div");
  editor.setAttribute("contenteditable", "true");
  shell.append(editor);
  document.body.append(shell);
  return editor;
}

function pasteEvent(html: string): Event {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => (type === "text/html" ? html : "") },
  });
  return event;
}

class FakeDataTransfer {
  readonly files: File[] = [];
  readonly items = { add: (file: File) => void this.files.push(file) };
  getData(): string {
    return "";
  }
}

class FakeClipboardEvent extends Event {
  readonly clipboardData: FakeDataTransfer;
  constructor(
    type: string,
    init: EventInit & { clipboardData: FakeDataTransfer },
  ) {
    super(type, init);
    this.clipboardData = init.clipboardData;
  }
}

describe("message image helpers", () => {
  afterEach(() => document.body.replaceChildren());

  it("lists every attachment image of a message in order", () => {
    const { column } = mountMessage([FIRST, SECOND, THIRD]);
    expect(messageImageUrls(column)).toEqual([FIRST, SECOND, THIRD]);
  });

  it("reads the image url from bb's copied-message html", () => {
    expect(copiedMessageImageUrl(bbMessageHtml(FIRST))).toBe(FIRST);
    expect(copiedMessageImageUrl("<p>plain</p>")).toBeNull();
    expect(copiedMessageImageUrl("")).toBeNull();
  });

  it("returns the remaining images only when the paste matches the copy", () => {
    expect(extraImageUrls([FIRST, SECOND, THIRD], FIRST)).toEqual([
      SECOND,
      THIRD,
    ]);
    expect(extraImageUrls([FIRST, SECOND], SECOND)).toEqual([]);
    expect(extraImageUrls([FIRST], FIRST)).toEqual([]);
    expect(extraImageUrls([FIRST, SECOND], null)).toEqual([]);
  });
});

describe("mountMessageImageCopy", () => {
  let controller: AbortController;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("DataTransfer", FakeDataTransfer);
    vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        headers: new Headers({ "content-type": "image/png" }),
        blob: async () => new Blob([url], { type: "image/png" }),
      })),
    );
    controller = new AbortController();
    mountMessageImageCopy(controller.signal);
  });

  afterEach(() => {
    controller.abort();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it("attaches the other images after core pastes the first one", async () => {
    const { copy } = mountMessage([FIRST, SECOND, THIRD]);
    const editor = mountComposer();
    const pasted: FakeDataTransfer[] = [];
    editor.addEventListener("paste", (event) => {
      if (event instanceof FakeClipboardEvent) pasted.push(event.clipboardData);
    });

    copy.click();
    editor.dispatchEvent(pasteEvent(bbMessageHtml(FIRST)));
    await vi.runAllTimersAsync();

    expect(pasted).toHaveLength(1);
    expect(pasted[0]!.files.map((file) => file.name)).toEqual([
      "second.png",
      "third.jpg",
    ]);
  });

  it("leaves pastes of other content alone", async () => {
    const { copy } = mountMessage([FIRST, SECOND]);
    const editor = mountComposer();
    const listener = vi.fn();
    editor.addEventListener("paste", listener);

    copy.click();
    editor.dispatchEvent(pasteEvent("<p>something else</p>"));
    await vi.runAllTimersAsync();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("ignores pastes outside a composer", async () => {
    const { copy } = mountMessage([FIRST, SECOND]);
    const outside = document.createElement("div");
    outside.setAttribute("contenteditable", "true");
    document.body.append(outside);

    copy.click();
    outside.dispatchEvent(pasteEvent(bbMessageHtml(FIRST)));
    await vi.runAllTimersAsync();

    expect(fetch).not.toHaveBeenCalled();
  });
});
