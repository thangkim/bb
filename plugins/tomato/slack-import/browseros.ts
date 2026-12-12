import { z } from "zod";

const ENDPOINT = "http://127.0.0.1:9010/mcp";
const REQUEST_TIMEOUT_MS = 50_000;
const RUN_TIMEOUT_MS = 45_000;
const MARKER_LINE = /^\[(?:END_)?UNTRUSTED_PAGE_CONTENT[^\n]*\]?\s*/gmu;

const SLACK_URL =
  /^https:\/\/([a-z0-9-]+\.slack\.com)\/archives\/([A-Z0-9]+)\/p(\d{16,})(?:\?(.*))?$/iu;

export interface SlackMessageRef {
  host: string;
  channel: string;
  messageTs: string;
  threadTs: string;
}

export class SlackReadError extends Error {}

function toTs(digits: string): string {
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`;
}

export function parseSlackLink(url: string): SlackMessageRef | null {
  const match = SLACK_URL.exec(url.trim());
  if (match === null) return null;
  const [, host, channel, digits, query] = match;
  const messageTs = toTs(digits!);
  const threadTs = new URLSearchParams(query ?? "").get("thread_ts");
  return {
    host: host!,
    channel: channel!,
    messageTs,
    threadTs: threadTs !== null && /^\d+\.\d+$/u.test(threadTs) ? threadTs : messageTs,
  };
}

export function readScript(ref: SlackMessageRef): string {
  const digits = ref.messageTs.replace(".", "");
  const input = JSON.stringify({
    entry: `https://${ref.host}/messages/${ref.channel}/p${digits}`,
    channel: ref.channel,
    threadTs: ref.threadTs,
  });
  return `
const input = ${input};
const page = await browser.open(input.entry);
try {
  const team = /client\\/([A-Z0-9]+)\\//.exec((await page.info()).url)?.[1];
  if (!team) return { ok: false, reason: "not-signed-in" };
  await page.goto("https://app.slack.com/client/" + team + "/" + input.channel + "/thread/" + input.channel + "-" + input.threadTs);
  const pane = '[data-qa="threads_flexpane"]';
  const waited = await page.waitForSelector(pane, { timeout: 15000 });
  if (!waited.matched) return { ok: false, reason: "no-thread" };
  return { ok: true, text: await page.read(pane) };
} finally {
  await page.close();
}
`;
}

const runResultSchema = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    structuredContent: z
      .object({
        ok: z.boolean(),
        value: z.unknown().optional(),
      })
      .optional(),
  }),
});

const pageReadSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), text: z.string() }),
  z.object({ ok: z.literal(false), reason: z.string() }),
]);

async function post(
  body: unknown,
  sessionId: string | null,
): Promise<{ sessionId: string | null; message: unknown }> {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(sessionId === null ? {} : { "mcp-session-id": sessionId }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  const dataLines = text
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => line.slice(6));
  const raw = dataLines.length > 0 ? dataLines.at(-1)! : text;
  let message: unknown = null;
  try {
    message = raw.trim() === "" ? null : JSON.parse(raw);
  } catch {
    message = null;
  }
  return { sessionId: response.headers.get("mcp-session-id"), message };
}

export async function readSlackThread(ref: SlackMessageRef): Promise<string> {
  let sessionId: string | null;
  try {
    const init = await post(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "tomato", version: "0" },
        },
      },
      null,
    );
    sessionId = init.sessionId;
    await post({ jsonrpc: "2.0", method: "notifications/initialized" }, sessionId);
  } catch {
    throw new SlackReadError("BrowserOS neo is not running. Start it and try again.");
  }
  const call = await post(
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "run",
        arguments: { code: readScript(ref), timeout: RUN_TIMEOUT_MS },
      },
    },
    sessionId,
  );
  const parsed = runResultSchema.safeParse(call.message);
  const value = parsed.success ? parsed.data.result.structuredContent : undefined;
  if (value === undefined || !value.ok) {
    throw new SlackReadError("BrowserOS neo could not open the Slack page.");
  }
  const page = pageReadSchema.safeParse(value.value);
  if (!page.success) {
    throw new SlackReadError("BrowserOS neo returned an unexpected result.");
  }
  if (!page.data.ok) {
    throw new SlackReadError(
      page.data.reason === "not-signed-in"
        ? "Sign in to Slack in BrowserOS neo, then try again."
        : "Could not find that Slack message or thread.",
    );
  }
  return page.data.text.replace(MARKER_LINE, "").trim();
}
