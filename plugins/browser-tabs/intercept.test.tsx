// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { readInlineCodeUrlClick } from "./intercept.js";

function click(
  html: string,
  selector: string,
  init: MouseEventInit = {},
): ReturnType<typeof readInlineCodeUrlClick> {
  document.body.innerHTML = html;
  const target = document.querySelector(selector)!;
  let result: ReturnType<typeof readInlineCodeUrlClick> = null;
  target.addEventListener("click", (event) => {
    if (event instanceof MouseEvent) result = readInlineCodeUrlClick(event);
  });
  target.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
  );
  return result;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("readInlineCodeUrlClick", () => {
  it("opens inline code URLs in bb on a plain click", () => {
    expect(
      click("<p><code>http://127.0.0.1:5173/modeling</code></p>", "code"),
    ).toMatchObject({ url: "http://127.0.0.1:5173/modeling", external: false });
  });

  it("marks Cmd and Ctrl clicks as external", () => {
    const html = "<code>https://example.com/a</code>";
    expect(click(html, "code", { metaKey: true })?.external).toBe(true);
    expect(click(html, "code", { ctrlKey: true })?.external).toBe(true);
  });

  it("ignores code blocks, existing links, and non-URL code", () => {
    expect(
      click("<pre><code>https://example.com</code></pre>", "code"),
    ).toBeNull();
    expect(
      click("<a href='#'><code>https://example.com</code></a>", "code"),
    ).toBeNull();
    expect(click("<code>example.io</code>", "code")).toBeNull();
    expect(click("<code>https://a.com and more</code>", "code")).toBeNull();
  });
});
