import { expect, test } from "vitest";
import { proposeTaskPrompt } from "./index";
import type { Project } from "../shared/contract";

const project = { prefix: "ABC", name: "Alpha" } as Project;

test("project attached: asks for a title only, in that project", () => {
  const prompt = proposeTaskPrompt(project, [project], []);
  expect(prompt).toContain("attached to project ABC");
  expect(prompt).toContain("--project ABC");
  expect(prompt).not.toContain("bb tomato project attach");
});

test("no project: lists projects and asks to attach the project", () => {
  const prompt = proposeTaskPrompt(null, [project], ["Fix empty space"]);
  expect(prompt).toContain('- ABC "Alpha"');
  expect(prompt).toContain("bb tomato project attach <prefix>");
  expect(prompt).toContain('"Fix empty space"');
});
