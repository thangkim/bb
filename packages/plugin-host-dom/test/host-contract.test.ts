import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as host from "../src/index.js";

const repositoryRoot = resolve(import.meta.dirname, "../../..");
const SOURCE_ROOTS = [
  "apps/app/src",
  "packages/shared-ui/src",
  "packages/thread-view/src",
];
const SOURCE_FILE = /\.(?:tsx?|css)$/u;
const NON_PRODUCTION_FILE = /\.(?:test|stories|spec)\.[a-z]+$|[\\/]__[a-z]+__[\\/]/u;
const MIN_TOKEN_LENGTH = 5;
const GENERIC_ATTRIBUTES = new Set(["data-state", "data-testid"]);
const THIRD_PARTY_ATTRIBUTE_PREFIX = "data-radix-";

interface SourceFile {
  path: string;
  text: string;
}

function walk(directory: string, files: SourceFile[]): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") walk(path, files);
    } else if (SOURCE_FILE.test(entry.name) && !NON_PRODUCTION_FILE.test(path)) {
      files.push({
        path: relative(repositoryRoot, path),
        text: readFileSync(path, "utf8"),
      });
    }
  }
}

const corpus: SourceFile[] = [];
for (const root of SOURCE_ROOTS) walk(join(repositoryRoot, root), corpus);

function tokensOf(selector: string): string[] {
  const tokens = new Set<string>();
  for (const [, name] of selector.matchAll(/\[(data-[a-z0-9-]+)/gu)) {
    if (GENERIC_ATTRIBUTES.has(name!)) continue;
    if (name!.startsWith(THIRD_PARTY_ATTRIBUTE_PREFIX)) continue;
    tokens.add(name!);
  }
  for (const [, value] of selector.matchAll(
    /(?:aria-label[\^]?|data-testid|class~)="([^"]+)"/gu,
  )) {
    if (value!.trim().length >= MIN_TOKEN_LENGTH) tokens.add(value!.trim());
  }
  for (const [, id] of selector.matchAll(/#([a-z][a-z0-9-]+)/gu)) {
    tokens.add(id!);
  }
  for (const [, name] of selector.matchAll(/\.([a-z][a-z0-9-]+)/gu)) {
    tokens.add(name!);
  }
  return [...tokens];
}

const EXTRA_TOKENS: Record<string, readonly string[]> = {
  OPEN_MODAL_SELECTOR: ["aria-modal", "data-state"],
  OPEN_MODAL_UNFILTERED_SELECTOR: ["aria-modal", "data-state"],
  OPEN_OVERLAY_SELECTOR: ["role"],
  MENU_ITEM_SELECTOR: ["menuitem"],
  PANE_FOCUSED_ATTRIBUTE: [],
  CLOSE_PANE_BUTTON_SELECTOR: ["Close pane"],
  PANE_ARRANGEMENT_MENU_SELECTOR: ["Pane arrangement"],
  RIGHT_PANEL_TOOLBAR_SELECTOR: ["Right panel views"],
  PANE_DRAG_HANDLE_SELECTOR: ["cursor-grab"],
};

const REQUIRED_FILE: Record<string, RegExp> = {
  CLOSE_PANE_BUTTON_SELECTOR: /thread-detail[\\/](?:SplitThreadArea|ThreadDetailHeader)\.tsx$/u,
  PANE_DRAG_HANDLE_SELECTOR: /thread-detail[\\/](?:SplitThreadArea|ThreadDetailHeader)\.tsx$/u,
  PANE_ARRANGEMENT_MENU_SELECTOR: /PaneMaximizeButton\.tsx$/u,
  PANE_ACTIONS_SELECTOR: /ThreadDetailHeader\.tsx$/u,
  RIGHT_PANEL_TOOLBAR_SELECTOR: /ThreadSecondaryPanel\.tsx$/u,
  IMAGE_LIGHTBOX_CLOSE_BUTTON_SELECTOR: /image-lightbox\.tsx$/u,
  CHANGED_FILE_BUTTON_SELECTOR: /ThreadPromptContextBanner\.tsx$/u,
  MENTION_MENU_SELECTOR: /MentionMenu\.tsx$|PromptBoxInternal\.tsx$/u,
  CONTEXT_WINDOW_RING_SELECTOR: /ThreadContextWindowIndicator\.tsx$/u,
  CONTEXT_WINDOW_CARD_SELECTOR: /ThreadContextWindowIndicator\.tsx$|ThreadContextWindowDetails\.tsx$/u,
};

function exportedStrings(): Array<[string, string]> {
  return Object.entries(host).flatMap(([name, value]): Array<[string, string]> =>
    typeof value === "string" ? [[name, value]] : [],
  );
}

function requirementsOf(name: string, value: string): string[] {
  const attribute = name.endsWith("_ATTRIBUTE") ? [value] : [];
  return [...new Set([...attribute, ...tokensOf(value), ...(EXTRA_TOKENS[name] ?? [])])];
}

function filesContaining(token: string, scope: RegExp | undefined): string[] {
  return corpus
    .filter((file) => scope === undefined || scope.test(file.path))
    .filter((file) => file.text.includes(token))
    .map((file) => file.path);
}

describe("bb host DOM contract", () => {
  it("scans a non-trivial bb source corpus", () => {
    expect(corpus.length).toBeGreaterThan(500);
    expect(corpus.some((file) => file.path.startsWith("packages/shared-ui"))).toBe(true);
  });

  it("derives tokens from every kind of selector", () => {
    expect(
      tokensOf(
        '#a-banner button[aria-label^="Open files"] [data-foo-bar][data-state="open"] .some-class [class~="@container/x-y"] [data-testid="my-test-id"]',
      ).sort(),
    ).toEqual(
      [
        "a-banner",
        "Open files",
        "data-foo-bar",
        "some-class",
        "@container/x-y",
        "my-test-id",
      ].sort(),
    );
  });

  const entries = exportedStrings();

  it("exports selector and attribute constants", () => {
    expect(entries.length).toBeGreaterThan(40);
  });

  for (const [name, value] of entries) {
    it(`${name} still matches something bb renders`, () => {
      const requirements = requirementsOf(name, value);
      expect(
        requirements.length,
        `${name} (${value}) has nothing to verify: add EXTRA_TOKENS`,
      ).toBeGreaterThan(0);
      const missing = requirements.filter(
        (token) => filesContaining(token, REQUIRED_FILE[name]).length === 0,
      );
      expect(
        missing,
        `${name} = ${value}: bb source no longer contains ${missing.join(", ")}`,
      ).toEqual([]);
    });
  }
});
