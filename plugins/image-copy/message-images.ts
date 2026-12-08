import { toast } from "sonner";
import {
  COMPOSER_SHELL_SELECTOR,
  MESSAGE_ATTACHMENT_IMAGE_SELECTOR,
  MESSAGE_COLUMN_SELECTOR,
  MESSAGE_COPY_BUTTON_SELECTOR,
} from "@thangkim/bb-host-dom";

const MAX_IMAGE_BYTES = 35 * 1024 * 1024;

export function messageImageUrls(column: Element): string[] {
  return Array.from(
    column.querySelectorAll<HTMLImageElement>(
      MESSAGE_ATTACHMENT_IMAGE_SELECTOR,
    ),
  )
    .map((image) => image.src)
    .filter((src) => src.length > 0);
}

export function copiedMessageImageUrl(html: string): string | null {
  if (html.trim().length === 0) return null;
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const raw = parsed
    .querySelector('meta[name="bb-message"]')
    ?.getAttribute("content");
  if (!raw) return null;
  try {
    const payload: unknown = JSON.parse(raw);
    if (
      typeof payload === "object" &&
      payload !== null &&
      "imageUrl" in payload &&
      typeof payload.imageUrl === "string"
    ) {
      return payload.imageUrl;
    }
    return null;
  } catch {
    return null;
  }
}

export function extraImageUrls(
  copiedUrls: readonly string[],
  pastedFirstUrl: string | null,
): string[] {
  if (pastedFirstUrl === null || copiedUrls.length < 2) return [];
  if (copiedUrls[0] !== pastedFirstUrl) return [];
  return copiedUrls.slice(1);
}

async function fetchImageFile(imageUrl: string): Promise<File> {
  const response = await fetch(imageUrl, {
    credentials: "same-origin",
    redirect: "error",
  });
  const type = response.headers.get("content-type")?.split(";", 1)[0]?.trim();
  if (!response.ok || !type?.startsWith("image/")) {
    throw new Error("Copied image unavailable");
  }
  const blob = await response.blob();
  if (blob.size === 0 || blob.size > MAX_IMAGE_BYTES) {
    throw new Error("Copied image is empty or too large");
  }
  const url = new URL(imageUrl);
  const path = url.searchParams.get("path") ?? url.pathname;
  const name = path.split("/").at(-1) || "copied-image";
  return new File([blob], name, { type });
}

function composerEditor(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const editor = target.closest<HTMLElement>('[contenteditable="true"]');
  if (editor === null || editor.closest(COMPOSER_SHELL_SELECTOR) === null) {
    return null;
  }
  return editor;
}

async function attachExtraImages(
  editor: HTMLElement,
  urls: readonly string[],
): Promise<void> {
  const results = await Promise.allSettled(urls.map(fetchImageFile));
  const files = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  if (files.length < urls.length) {
    toast.error(
      `${urls.length - files.length} copied image(s) could not be attached`,
    );
  }
  if (files.length === 0 || !editor.isConnected) return;
  const data = new DataTransfer();
  for (const file of files) data.items.add(file);
  editor.dispatchEvent(
    new ClipboardEvent("paste", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    }),
  );
}

export function mountMessageImageCopy(signal: AbortSignal): () => void {
  if (signal.aborted) return () => {};
  let copiedUrls: string[] = [];

  const onClick = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest(MESSAGE_COPY_BUTTON_SELECTOR);
    const column = button?.closest(MESSAGE_COLUMN_SELECTOR);
    if (column === null || column === undefined) return;
    copiedUrls = messageImageUrls(column);
  };

  const onPaste = (event: ClipboardEvent) => {
    const editor = composerEditor(event.target);
    if (editor === null) return;
    const html = event.clipboardData?.getData("text/html") ?? "";
    const extra = extraImageUrls(copiedUrls, copiedMessageImageUrl(html));
    if (extra.length === 0) return;
    setTimeout(() => {
      void attachExtraImages(editor, extra);
    }, 0);
  };

  const dispose = () => {
    signal.removeEventListener("abort", dispose);
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("paste", onPaste, true);
  };

  window.addEventListener("click", onClick, true);
  window.addEventListener("paste", onPaste, true);
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
