import { z } from "zod";
import type { Tier } from "./tiers.js";

export const thresholdsSchema = z
  .object({
    quickMaxChars: z.number().int().min(20).max(5_000),
    deepMinChars: z.number().int().min(100).max(50_000),
    deepMinPaths: z.number().int().min(1).max(100),
    orchestratorMinTasks: z.number().int().min(2).max(100),
  })
  .strict();
export type Thresholds = z.infer<typeof thresholdsSchema>;

export const DEFAULT_THRESHOLDS: Thresholds = {
  quickMaxChars: 300,
  deepMinChars: 1500,
  deepMinPaths: 4,
  orchestratorMinTasks: 4,
};

export interface ClassifyInput {
  text: string;
  planMode: boolean;
  projectMention: boolean;
}

export interface Classification {
  tier: Tier;
  reasons: string[];
  overridden: boolean;
  text: string;
}

const OVERRIDES: ReadonlyArray<readonly [RegExp, Tier]> = [
  [/^#quick\b/i, "quick"],
  [/^#(?:std|standard)\b/i, "standard"],
  [/^#deep\b/i, "deep"],
  [/^#orch(?:estrator)?\b/i, "orchestrator"],
  [/^#review\b/i, "review"],
];

const ORCHESTRATOR_WORDS =
  /\b(orchestrat\w*|break (?:it |this |them )?down|plan (?:the|this|a) (?:project|epic|app)|build (?:the|this|a|an) (?:(?:whole|entire|new) )*(?:app|project|product)|epic|milestones?)\b/i;
const DEEP_WORDS =
  /\b(why|debug\w*|investigat\w*|root cause|race condition|race|flaky|deadlock|memory leak|leak\w*|architect\w*|design(?!\s+(?:tokens?|system))|redesign|migrat\w*|performance|profil\w*|security|concurren\w*|regression)\b/i;
const QUICK_WORDS =
  /\b(rename|change|replace|swap|move|typo|colou?r|style|text|font|padding|margin|spacing|gap|copy|label|wording|token|icon|bump|tweak|align|size)\b/i;
const QUESTION =
  /\?|^\s*(how|what|why|should|could|can|would|is|are|does|do)\b/i;
const STACK_TRACE =
  /(^\s+at .+[:(]\d+(?::\d+)?\)?$)|Traceback \(most recent call last\)|^\s*File ".+", line \d+/m;
const PATH =
  /(?:^|[\s`'"(])((?:[\w@.-]+\/)+[\w.-]+\.[A-Za-z]{1,5}|[\w-]+\.(?:tsx?|jsx?|mjs|cjs|css|scss|html|vue|svelte|md|json|ya?ml|py|rb|go|rs|java|kt|swift|sql))(?=$|[\s`'",:;)])/gm;
const TASK_LINE = /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)\S/;

export function stripOverride(text: string): {
  tier: Tier | null;
  text: string;
} {
  const trimmed = text.trimStart();
  for (const [pattern, tier] of OVERRIDES) {
    const match = pattern.exec(trimmed);
    if (match !== null) {
      return { tier, text: trimmed.slice(match[0].length).trimStart() };
    }
  }
  return { tier: null, text };
}

export function countPaths(text: string): number {
  return new Set([...text.matchAll(PATH)].map((match) => match[1])).size;
}

export function countTaskLines(text: string): number {
  return text.split("\n").filter((line) => TASK_LINE.test(line)).length;
}

export function classify(
  input: ClassifyInput,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): Classification {
  const override = stripOverride(input.text);
  const text = override.text;
  if (override.tier !== null) {
    return {
      tier: override.tier,
      reasons: [`#${override.tier} override`],
      overridden: true,
      text,
    };
  }

  const length = text.trim().length;
  const paths = countPaths(text);
  const tasks = countTaskLines(text);

  const orchestratorReasons: string[] = [];
  if (input.projectMention) orchestratorReasons.push("mentions a project");
  const orchestratorWord = ORCHESTRATOR_WORDS.exec(text);
  if (orchestratorWord !== null)
    orchestratorReasons.push(`"${orchestratorWord[0].toLowerCase()}"`);
  if (tasks >= thresholds.orchestratorMinTasks)
    orchestratorReasons.push(`${tasks} task items`);
  if (orchestratorReasons.length > 0) {
    return {
      tier: "orchestrator",
      reasons: orchestratorReasons,
      overridden: false,
      text,
    };
  }

  const deepReasons: string[] = [];
  if (input.planMode) deepReasons.push("plan mode");
  if (STACK_TRACE.test(text)) deepReasons.push("stack trace");
  const deepWord = DEEP_WORDS.exec(text);
  if (deepWord !== null) deepReasons.push(`"${deepWord[0].toLowerCase()}"`);
  if (paths >= thresholds.deepMinPaths) deepReasons.push(`${paths} files`);
  if (length >= thresholds.deepMinChars)
    deepReasons.push(`${length} characters`);
  if (deepReasons.length > 0) {
    return { tier: "deep", reasons: deepReasons, overridden: false, text };
  }

  const quickWord = QUICK_WORDS.exec(text);
  if (
    length > 0 &&
    length <= thresholds.quickMaxChars &&
    paths <= 1 &&
    quickWord !== null &&
    !QUESTION.test(text)
  ) {
    return {
      tier: "quick",
      reasons: [
        `short (${length} characters)`,
        paths === 1 ? "one file" : "no files named",
        `"${quickWord[0].toLowerCase()}"`,
      ],
      overridden: false,
      text,
    };
  }

  return {
    tier: "standard",
    reasons: ["no quick, deep or orchestrator signal"],
    overridden: false,
    text,
  };
}
