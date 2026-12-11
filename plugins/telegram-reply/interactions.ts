import { createHash } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type {
  InteractionHandler,
  InteractionPrompt,
  InteractionReply,
  InteractionResolution,
  PendingInteraction,
  TelegramButton,
} from "./contract.js";

type InteractionsArea = BbPluginApi["sdk"]["threads"]["interactions"];

export type InteractionSdk = Pick<
  InteractionsArea,
  "get" | "resolve"
>;

type Resolution = Parameters<InteractionsArea["resolve"]>[0]["resolution"];

export type CallbackChoice =
  | { kind: "approve" }
  | { kind: "deny" }
  | { kind: "option"; index: number };

export interface DecodedCallback {
  code: string;
  choice: CallbackChoice;
}

const CALLBACK_PREFIX = "i";
const MAX_CODE_LENGTH = 16;
const TEXT_LIMIT = 3500;
const DETAIL_LIMIT = 1200;
const OPEN_BB_NOTE = "Open bb to answer.";

const APPROVE_WORDS = new Set([
  "approve",
  "approved",
  "yes",
  "y",
  "ok",
  "okay",
  "allow",
  "grant",
]);
const DENY_WORDS = new Set(["deny", "denied", "no", "n", "reject"]);

export function interactionShortCode(interactionId: string): string {
  return createHash("sha256").update(interactionId).digest("hex").slice(0, 10);
}

function choiceToken(choice: CallbackChoice): string {
  switch (choice.kind) {
    case "approve":
      return "a";
    case "deny":
      return "d";
    case "option":
      return `o${choice.index}`;
  }
}

export function encodeCallback(args: DecodedCallback): string {
  if (args.code.length === 0 || args.code.length > MAX_CODE_LENGTH) {
    throw new Error("Callback code must be 1-16 characters");
  }
  if (args.code.includes(":")) {
    throw new Error("Callback code must not contain ':'");
  }
  return `${CALLBACK_PREFIX}:${args.code}:${choiceToken(args.choice)}`;
}

export function decodeCallback(data: string): DecodedCallback | null {
  const match = /^i:([^:]{1,16}):(a|d|o(\d{1,3}))$/.exec(data);
  if (!match) {
    return null;
  }
  const code = match[1];
  const token = match[2];
  if (code === undefined || token === undefined) {
    return null;
  }
  if (token === "a") {
    return { code, choice: { kind: "approve" } };
  }
  if (token === "d") {
    return { code, choice: { kind: "deny" } };
  }
  const index = Number(match[3]);
  return { code, choice: { kind: "option", index } };
}

function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

function button(
  interaction: PendingInteraction,
  text: string,
  choice: CallbackChoice,
): TelegramButton {
  return {
    text,
    callbackData: encodeCallback({
      code: interactionShortCode(interaction.id),
      choice,
    }),
  };
}

type Payload = PendingInteraction["payload"];

function isApprovalPayload(
  payload: Payload,
): payload is Extract<Payload, { kind: "approval" }> {
  return payload.kind === "approval";
}

function isUserQuestionPayload(
  payload: Payload,
): payload is Extract<Payload, { kind: "user_question" }> {
  return payload.kind === "user_question";
}

type ApprovalPayload = Extract<Payload, { kind: "approval" }>;
type QuestionPayload = Extract<Payload, { kind: "user_question" }>;

function describeSubject(payload: ApprovalPayload): {
  heading: string;
  detail: string;
} {
  const subject = payload.subject;
  switch (subject.kind) {
    case "command":
      return {
        heading: "Run command?",
        detail: [subject.command, subject.cwd ? `in ${subject.cwd}` : null]
          .filter((part) => part !== null)
          .join("\n"),
      };
    case "file_change":
      return {
        heading: "Apply file changes?",
        detail: subject.writeScope ? `Write root: ${subject.writeScope}` : "",
      };
    case "permission_grant": {
      const lines: string[] = [];
      if (subject.toolName) {
        lines.push(`Tool: ${subject.toolName}`);
      }
      if (subject.permissions.network?.enabled === true) {
        lines.push("Network access");
      }
      const fileSystem = subject.permissions.fileSystem;
      if (fileSystem) {
        if (fileSystem.read.length > 0) {
          lines.push(`Read: ${fileSystem.read.join(", ")}`);
        }
        if (fileSystem.write.length > 0) {
          lines.push(`Write: ${fileSystem.write.join(", ")}`);
        }
      }
      return { heading: "Grant permissions?", detail: lines.join("\n") };
    }
    case "plan":
      return { heading: "Approve plan?", detail: subject.plan };
    case "tool_use":
      return {
        heading: `Allow tool ${subject.tool}?`,
        detail: [subject.presentation.title, subject.presentation.detail]
          .filter((part): part is string => Boolean(part))
          .join("\n"),
      };
  }
}

function describeApproval(
  interaction: PendingInteraction,
  payload: ApprovalPayload,
): InteractionPrompt {
  const { heading, detail } = describeSubject(payload);
  const isGrant = payload.subject.kind === "permission_grant";
  const lines = [heading];
  if (detail.length > 0) {
    lines.push(truncate(detail, DETAIL_LIMIT));
  }
  if (payload.reason) {
    lines.push(`Reason: ${truncate(payload.reason, DETAIL_LIMIT)}`);
  }
  const row: TelegramButton[] = [];
  if (
    payload.availableDecisions.includes("allow_once") ||
    payload.availableDecisions.includes("allow_for_session")
  ) {
    row.push(
      button(interaction, isGrant ? "Grant" : "Approve", { kind: "approve" }),
    );
  }
  if (payload.availableDecisions.includes("deny")) {
    row.push(button(interaction, "Deny", { kind: "deny" }));
  }
  return {
    text: truncate(lines.join("\n\n"), TEXT_LIMIT),
    buttons: row.length > 0 ? [row] : [],
    acceptsTextReply: row.length > 0,
  };
}

function describeQuestion(
  interaction: PendingInteraction,
  payload: QuestionPayload,
): InteractionPrompt {
  const single = payload.questions.length === 1 ? payload.questions[0] : null;
  const body = payload.questions
    .map((question) => {
      const label = question.shortLabel ? `${question.shortLabel}: ` : "";
      const options = (question.options ?? []).map(
        (option, index) =>
          `${index + 1}. ${option.label}${option.description ? ` - ${option.description}` : ""}`,
      );
      return [`${label}${question.prompt}`, ...options].join("\n");
    })
    .join("\n\n");
  if (!single) {
    return {
      text: truncate(`${body}\n\n${OPEN_BB_NOTE}`, TEXT_LIMIT),
      buttons: [],
      acceptsTextReply: false,
    };
  }
  const buttons = (single.options ?? []).map((option, index) => [
    button(interaction, option.label, { kind: "option", index }),
  ]);
  return {
    text: truncate(body, TEXT_LIMIT),
    buttons,
    acceptsTextReply: single.allowFreeText || buttons.length > 0,
  };
}

function describeForm(payload: Payload): string {
  const title = "title" in payload ? payload.title : payload.kind;
  return `${title}\n\n${OPEN_BB_NOTE}`;
}

function describe(interaction: PendingInteraction): InteractionPrompt {
  const payload = interaction.payload;
  if (isApprovalPayload(payload)) {
    return describeApproval(interaction, payload);
  }
  if (isUserQuestionPayload(payload)) {
    return describeQuestion(interaction, payload);
  }
  return {
    text: truncate(describeForm(payload), TEXT_LIMIT),
    buttons: [],
    acceptsTextReply: false,
  };
}

function isApprovalInteraction(
  interaction: PendingInteraction,
): interaction is PendingInteraction & { payload: ApprovalPayload } {
  return isApprovalPayload(interaction.payload);
}

function isQuestionInteraction(
  interaction: PendingInteraction,
): interaction is PendingInteraction & { payload: QuestionPayload } {
  return isUserQuestionPayload(interaction.payload);
}

function approvalResolution(
  interaction: PendingInteraction & { payload: ApprovalPayload },
  approve: boolean,
): { resolution: Resolution; summary: string } | { error: string } {
  const decisions = interaction.payload.availableDecisions;
  if (!approve) {
    if (!decisions.includes("deny")) {
      return { error: "This request cannot be denied." };
    }
    return { resolution: { decision: "deny" }, summary: "Denied" };
  }
  const decision = decisions.includes("allow_once")
    ? "allow_once"
    : decisions.includes("allow_for_session")
      ? "allow_for_session"
      : null;
  if (decision === null) {
    return { error: "This request cannot be approved." };
  }
  const subject = interaction.payload.subject;
  let grantedPermissions = null;
  if (subject.kind === "permission_grant") {
    grantedPermissions = {
      network:
        subject.permissions.network?.enabled === true
          ? { enabled: true }
          : null,
      fileSystem: subject.permissions.fileSystem
        ? {
            read: subject.permissions.fileSystem.read,
            write: subject.permissions.fileSystem.write,
          }
        : null,
    };
  } else if (
    decision === "allow_for_session" &&
    (subject.kind === "command" || subject.kind === "file_change")
  ) {
    grantedPermissions = subject.sessionGrant;
  }
  return {
    resolution: { decision, grantedPermissions },
    summary: subject.kind === "permission_grant" ? "Granted" : "Approved",
  };
}

function matchOptionIndex(
  question: QuestionPayload["questions"][number],
  text: string,
): number | null {
  const options = question.options ?? [];
  const needle = text.trim().toLowerCase();
  const byLabel = options.findIndex(
    (option) =>
      option.label.trim().toLowerCase() === needle ||
      option.value.trim().toLowerCase() === needle,
  );
  if (byLabel !== -1) {
    return byLabel;
  }
  if (/^\d+$/.test(needle)) {
    const position = Number(needle) - 1;
    if (position >= 0 && position < options.length) {
      return position;
    }
  }
  return null;
}

function replyToChoice(
  reply: InteractionReply,
): CallbackChoice | { text: string } | null {
  if (reply.kind === "button") {
    return decodeCallback(reply.callbackData)?.choice ?? null;
  }
  const word = reply.text.trim().toLowerCase();
  if (APPROVE_WORDS.has(word)) {
    return { kind: "approve" };
  }
  if (DENY_WORDS.has(word)) {
    return { kind: "deny" };
  }
  return { text: reply.text.trim() };
}

function isChoice(value: CallbackChoice | { text: string }): value is CallbackChoice {
  return "kind" in value;
}

function stale(reason: string): InteractionResolution {
  return { kind: "stale", reason };
}

export function createInteractionHandler(
  sdk: InteractionSdk,
): InteractionHandler {
  async function resolveQuestion(args: {
    threadId: string;
    interaction: PendingInteraction & { payload: QuestionPayload };
    reply: InteractionReply;
  }): Promise<InteractionResolution> {
    const questions = args.interaction.payload.questions;
    const question = questions.length === 1 ? questions[0] : undefined;
    if (!question) {
      return {
        kind: "unsupported",
        reason: "Multi-question prompts must be answered in bb.",
      };
    }
    const parsed = replyToChoice(args.reply);
    let answer: { selected: string[]; freeText?: string };
    let label: string;
    if (parsed !== null && isChoice(parsed)) {
      if (parsed.kind !== "option") {
        if (args.reply.kind === "button") {
          return { kind: "unsupported", reason: "Unknown option." };
        }
        return resolveQuestionText(args, question);
      }
      const option = question.options?.[parsed.index];
      if (!option) {
        return { kind: "unsupported", reason: "Unknown option." };
      }
      answer = { selected: [option.value] };
      label = option.label;
    } else if (parsed !== null) {
      return resolveQuestionText(args, question);
    } else {
      return { kind: "unsupported", reason: "Unrecognized reply." };
    }
    return submitAnswer(args, question.id, answer, label);
  }

  async function resolveQuestionText(
    args: {
      threadId: string;
      interaction: PendingInteraction & { payload: QuestionPayload };
      reply: InteractionReply;
    },
    question: QuestionPayload["questions"][number],
  ): Promise<InteractionResolution> {
    if (args.reply.kind !== "text") {
      return { kind: "unsupported", reason: "Unknown option." };
    }
    const text = args.reply.text.trim();
    if (text.length === 0) {
      return { kind: "unsupported", reason: "Empty reply." };
    }
    const index = matchOptionIndex(question, text);
    const option = index === null ? undefined : question.options?.[index];
    if (option) {
      return submitAnswer(args, question.id, { selected: [option.value] }, option.label);
    }
    if (!question.allowFreeText) {
      const labels = (question.options ?? []).map((o) => o.label).join(", ");
      return {
        kind: "unsupported",
        reason: `Reply with one of: ${labels}`,
      };
    }
    return submitAnswer(args, question.id, { selected: [], freeText: text }, text);
  }

  async function submitAnswer(
    args: { threadId: string; interaction: PendingInteraction },
    questionId: string,
    answer: { selected: string[]; freeText?: string },
    label: string,
  ): Promise<InteractionResolution> {
    try {
      await sdk.resolve({
        threadId: args.threadId,
        interactionId: args.interaction.id,
        resolution: { kind: "user_answer", answers: { [questionId]: answer } },
      });
    } catch (error) {
      return stale(errorMessage(error));
    }
    return { kind: "resolved", summary: `Answered: ${truncate(label, 200)}` };
  }

  return {
    describe,
    async resolve({ threadId, interactionId, reply }) {
      let interaction: PendingInteraction;
      try {
        interaction = await sdk.get({ threadId, interactionId });
      } catch (error) {
        return stale(errorMessage(error));
      }
      if (interaction.status !== "pending") {
        return stale("This request was already answered.");
      }
      if (isQuestionInteraction(interaction)) {
        return resolveQuestion({ threadId, interaction, reply });
      }
      if (!isApprovalInteraction(interaction)) {
        return {
          kind: "unsupported",
          reason: "This request must be answered in bb.",
        };
      }
      const parsed = replyToChoice(reply);
      if (parsed === null || !isChoice(parsed) || parsed.kind === "option") {
        return {
          kind: "unsupported",
          reason: "Reply yes/approve or no/deny.",
        };
      }
      const built = approvalResolution(interaction, parsed.kind === "approve");
      if ("error" in built) {
        return { kind: "unsupported", reason: built.error };
      }
      try {
        await sdk.resolve({
          threadId,
          interactionId,
          resolution: built.resolution,
        });
      } catch (error) {
        return stale(errorMessage(error));
      }
      return { kind: "resolved", summary: built.summary };
    },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}
