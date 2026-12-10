import type { Priority, TaskStatus } from "../shared/contract.js";

export interface QuickParseProject {
  id: string;
  name: string;
  prefix: string;
}
export interface QuickParseLabel {
  id: string;
  name: string;
}

export interface QuickParseContext {
  projects: readonly QuickParseProject[];
  labels: readonly QuickParseLabel[];
  today: Date;
}

export type QuickTokenKind =
  | "project"
  | "priority"
  | "dueDate"
  | "status"
  | "label";

export interface QuickToken {
  kind: QuickTokenKind;
  start: number;
  end: number;
  text: string;
}

export interface QuickParseResult {
  title: string;
  projectId: string | null;
  priority: Priority | null;
  dueDate: string | null;
  status: TaskStatus | null;
  labelIds: string[];
  tokens: QuickToken[];
}

interface Candidate {
  kind: QuickTokenKind;
  start: number;
  end: number;
  value: string;
}

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
] as const;
const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;
const WEEKDAYS_SHORT = [
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
] as const;
const WEEKDAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;
const WEEKDAY_ALT =
  "sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wednes|wed|thurs|thur|thu|fri|sat";
const MONTH_ALT = `${MONTH_NAMES.join("|")}|sept|${MONTHS.join("|")}`;
const DATE_PREFIX = "(?:(?:due\\s+on|due|deadline|by|on)\\s+)?";
const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
};
const PRIORITY_BY_RANK: Record<number, Priority> = {
  1: "urgent",
  2: "high",
  3: "medium",
  4: "low",
};
const CONNECTORS = new Set(["due", "by", "on", "in", "for", "deadline", ","]);

function scan(source: string, input: string): RegExpMatchArray[] {
  const re = new RegExp(
    `(?<![\\w'’/@#-])(?:${source})(?!\\w)(?!['’]\\w)(?!-\\w)`,
    "gi",
  );
  return [...input.matchAll(re)];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function flexibleName(name: string): string {
  return name
    .trim()
    .split(/[\s-]+/)
    .filter((part) => part !== "")
    .map(escapeRegExp)
    .join("[\\s-]+");
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

function formatLocal(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

function validDate(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month, day);
  date.setFullYear(year);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function weekdayIndex(word: string): number {
  const lower = word.toLowerCase();
  const full = WEEKDAY_NAMES.findIndex((name) => name === lower);
  if (full >= 0) return full;
  return WEEKDAYS_SHORT.findIndex((name) => lower.startsWith(name));
}

function monthIndex(word: string): number {
  const lower = word.toLowerCase();
  const full = MONTH_NAMES.findIndex((name) => name === lower);
  if (full >= 0) return full;
  return MONTHS.findIndex((name) => lower.startsWith(name));
}

function comingWeekday(today: Date, target: number): Date {
  const delta = (target - today.getDay() + 7) % 7 || 7;
  return addDays(today, delta);
}

function monthDay(
  today: Date,
  month: number,
  day: number,
  year: number | null,
): Date | null {
  if (year !== null) return validDate(year, month, day);
  for (let offset = 0; offset <= 8; offset++) {
    const candidate = validDate(today.getFullYear() + offset, month, day);
    if (candidate !== null && candidate >= today) return candidate;
  }
  return null;
}

function parseYear(raw: string | undefined): number | null {
  return raw === undefined || raw === "" ? null : Number(raw);
}

function dateCandidates(input: string, today: Date): Candidate[] {
  const found: Candidate[] = [];
  const add = (match: RegExpMatchArray, date: Date | null) => {
    if (date === null || match.index === undefined) return;
    found.push({
      kind: "dueDate",
      start: match.index,
      end: match.index + match[0].length,
      value: formatLocal(date),
    });
  };
  const rules: Array<[string, (m: RegExpMatchArray) => Date | null]> = [
    [
      `${DATE_PREFIX}(\\d{4})-(\\d{2})-(\\d{2})`,
      (m) => validDate(Number(m[1]), Number(m[2]) - 1, Number(m[3])),
    ],
    [
      `${DATE_PREFIX}in\\s+(a|an|\\d+)\\s*(days?|weeks?|d|w)`,
      (m) => {
        const count = /^an?$/i.test(m[1]!) ? 1 : Number(m[1]);
        const perUnit = m[2]!.toLowerCase().startsWith("w") ? 7 : 1;
        return count > 0 && count <= 3650
          ? addDays(today, count * perUnit)
          : null;
      },
    ],
    [`${DATE_PREFIX}next\\s+week`, () => comingWeekday(today, 1)],
    [
      `${DATE_PREFIX}next\\s+month`,
      () => new Date(today.getFullYear(), today.getMonth() + 1, 1),
    ],
    [
      `${DATE_PREFIX}(?:end\\s+of\\s+(?:the\\s+)?week|eow)`,
      () => addDays(today, (5 - today.getDay() + 7) % 7),
    ],
    [
      `${DATE_PREFIX}(?:end\\s+of\\s+(?:the\\s+)?month|eom)`,
      () => new Date(today.getFullYear(), today.getMonth() + 1, 0),
    ],
    [
      `${DATE_PREFIX}next\\s+(${WEEKDAY_ALT})`,
      (m) => addDays(comingWeekday(today, weekdayIndex(m[1]!)), 7),
    ],
    [`${DATE_PREFIX}(?:today|tod)`, () => today],
    [`${DATE_PREFIX}(?:tomorrow|tmrw|tmr)`, () => addDays(today, 1)],
    [
      `${DATE_PREFIX}(${WEEKDAY_ALT})`,
      (m) => comingWeekday(today, weekdayIndex(m[1]!)),
    ],
    [
      `${DATE_PREFIX}(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+((?:19|20)\\d{2}))?`,
      (m) => monthDay(today, monthIndex(m[1]!), Number(m[2]), parseYear(m[3])),
    ],
    [
      `${DATE_PREFIX}(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_ALT})\\.?(?:,?\\s+((?:19|20)\\d{2}))?`,
      (m) => monthDay(today, monthIndex(m[2]!), Number(m[1]), parseYear(m[3])),
    ],
    [
      `${DATE_PREFIX}(\\d{1,2})/(\\d{1,2})(?:/((?:19|20)\\d{2}))?`,
      (m) => monthDay(today, Number(m[1]) - 1, Number(m[2]), parseYear(m[3])),
    ],
  ];
  for (const [source, resolve] of rules) {
    for (const match of scan(source, input)) add(match, resolve(match));
  }
  return found;
}

function priorityCandidates(input: string): Candidate[] {
  const found: Candidate[] = [];
  const add = (match: RegExpMatchArray, priority: Priority | undefined) => {
    if (priority === undefined || match.index === undefined) return;
    found.push({
      kind: "priority",
      start: match.index,
      end: match.index + match[0].length,
      value: priority,
    });
  };
  for (const match of scan("p([1-4])", input)) {
    add(match, PRIORITY_BY_RANK[Number(match[1])]);
  }
  for (const match of scan(
    "prio(?:rity)?\\s+([1-4]|one|two|three|four)",
    input,
  )) {
    const raw = match[1]!.toLowerCase();
    add(match, PRIORITY_BY_RANK[NUMBER_WORDS[raw] ?? Number(raw)]);
  }
  for (const match of scan("priority\\s+(urgent|high|medium|low)", input)) {
    add(match, match[1]!.toLowerCase() as Priority);
  }
  for (const match of scan("(urgent|high|medium|low)\\s+priority", input)) {
    add(match, match[1]!.toLowerCase() as Priority);
  }
  return found;
}

function statusCandidates(input: string): Candidate[] {
  const found: Candidate[] = [];
  for (const match of scan("status:(todo|done)", input)) {
    if (match.index === undefined) continue;
    found.push({
      kind: "status",
      start: match.index,
      end: match.index + match[0].length,
      value: match[1]!.toLowerCase(),
    });
  }
  return found;
}

function projectCandidates(
  input: string,
  projects: readonly QuickParseProject[],
): Candidate[] {
  const found: Candidate[] = [];
  for (const project of projects) {
    const spellings = new Set(
      [project.name, project.prefix]
        .map((value) => flexibleName(value))
        .filter((value) => value !== ""),
    );
    for (const spelling of spellings) {
      for (const match of scan(`(?:#|(?:in|for)\\s+)${spelling}`, input)) {
        if (match.index === undefined) continue;
        found.push({
          kind: "project",
          start: match.index,
          end: match.index + match[0].length,
          value: project.id,
        });
      }
    }
  }
  return found;
}

function labelCandidates(
  input: string,
  labels: readonly QuickParseLabel[],
): Candidate[] {
  const found: Candidate[] = [];
  for (const label of labels) {
    const spelling = flexibleName(label.name);
    if (spelling === "") continue;
    for (const match of scan(`@${spelling}`, input)) {
      if (match.index === undefined) continue;
      found.push({
        kind: "label",
        start: match.index,
        end: match.index + match[0].length,
        value: label.id,
      });
    }
  }
  return found;
}

function resolveOverlaps(candidates: Candidate[]): Candidate[] {
  const byLength = [...candidates].sort(
    (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  const accepted: Candidate[] = [];
  for (const candidate of byLength) {
    const clashes = accepted.some(
      (other) => candidate.start < other.end && other.start < candidate.end,
    );
    if (!clashes) accepted.push(candidate);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

function buildTitle(input: string, tokens: readonly Candidate[]): string {
  if (tokens.length === 0) return input.replace(/\s+/g, " ").trim();
  let cursor = 0;
  let text = "";
  for (const token of tokens) {
    text += `${input.slice(cursor, token.start)} `;
    cursor = token.end;
  }
  text += input.slice(cursor);
  const words = text
    .replace(/\s+,/g, ",")
    .split(/\s+/)
    .filter((word) => word !== "");
  const isConnector = (word: string) =>
    CONNECTORS.has(word.toLowerCase()) || /^[,;]+$/.test(word);
  while (words.length > 0 && isConnector(words[words.length - 1]!)) {
    words.pop();
  }
  while (words.length > 0 && /^[,;]+$/.test(words[0]!)) words.shift();
  const last = words[words.length - 1];
  if (last !== undefined) words[words.length - 1] = last.replace(/[,;]+$/, "");
  return words.join(" ").trim();
}

export function parseQuickTask(
  input: string,
  context: QuickParseContext,
): QuickParseResult {
  const today = startOfDay(context.today);
  const tokens = resolveOverlaps([
    ...priorityCandidates(input),
    ...dateCandidates(input, today),
    ...statusCandidates(input),
    ...projectCandidates(input, context.projects),
    ...labelCandidates(input, context.labels),
  ]);

  const ofKind = (kind: QuickTokenKind) =>
    tokens.filter((token) => token.kind === kind);
  const lastOf = (kind: QuickTokenKind) => ofKind(kind).at(-1)?.value ?? null;

  const labelIds: string[] = [];
  for (const token of ofKind("label")) {
    if (!labelIds.includes(token.value)) labelIds.push(token.value);
  }

  return {
    title: buildTitle(input, tokens),
    projectId: ofKind("project")[0]?.value ?? null,
    priority: lastOf("priority") as Priority | null,
    dueDate: lastOf("dueDate"),
    status: lastOf("status") as TaskStatus | null,
    labelIds,
    tokens: tokens.map(({ kind, start, end }) => ({
      kind,
      start,
      end,
      text: input.slice(start, end),
    })),
  };
}

const DISPLAY_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;
const DISPLAY_WEEKDAYS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export function formatDueDateChip(dueDate: string, today: Date): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
  if (match === null) return dueDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const target = validDate(year, month, day);
  if (target === null) return dueDate;
  const diffDays = Math.round(
    (Date.UTC(year, month, day) -
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
      86_400_000,
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays > 1 && diffDays < 7) return DISPLAY_WEEKDAYS[target.getDay()]!;
  const label = `${DISPLAY_MONTHS[month]} ${day}`;
  return year === today.getFullYear() ? label : `${label}, ${year}`;
}
