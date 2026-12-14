import {
  PluginCliError,
  cliCommand,
  defineCli,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { z } from "zod";
import {
  DEFAULT_GAP_MS,
  buildBlocks,
  priorityFor,
  type Lane,
  type Priority,
  type ActivityPoint,
  type PriorityRule,
} from "./blocks.js";
import { readBravePoints } from "./brave.js";
import { readMacAppPoints } from "./macapps.js";
import { SLEEP_FILE, readSleepPoints } from "./sleep.js";
import {
  GoogleApiError,
  LOOPBACK_PORT,
  buildAuthUrl,
  deleteEvent,
  exchangeCode,
  insertEvent,
  parseServiceAccountKey,
  refreshAccessToken,
  serviceAccountAccessToken,
  type FetchLike,
  type OAuthClient,
} from "./google.js";
import { createLedger } from "./ledger.js";
import {
  loadProjectIndex,
  resolveThreadLink,
  type TomatoLink,
  type TomatoProject,
} from "./tomato.js";
import {
  askHaiku,
  fallbackTitle,
  titleForBlock,
  tomatoTitle,
  type TitleCache,
} from "./titles.js";

const PLUGIN_ID = "log-to-calendar";
const PAGE_SIZE = 100;
const ACTIVITY_TYPES = [
  "client/turn/requested",
  "turn/started",
  "turn/completed",
] as const;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

const rulesSchema = z.array(
  z.object({
    match: z.string().min(1),
    priority: z.enum(["P1", "P2", "other"]),
  }),
);

const DEFAULT_RULES: PriorityRule[] = [];

function parseDay(value: string): { start: number; end: number } {
  if (!DAY_PATTERN.test(value)) {
    throw new PluginCliError(`Invalid date "${value}"`, {
      code: "invalid_date",
      hint: "Use YYYY-MM-DD, for example 2026-12-11.",
    });
  }
  const [year, month, day] = value.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const start = new Date(year, month - 1, day).getTime();
  const end = new Date(year, month - 1, day + 1).getTime();
  return { start, end };
}

function formatTime(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

interface TitledBlock {
  start: number;
  end: number;
  lane: string;
  title: string;
}

export function formatBlocks(blocks: readonly TitledBlock[]): string {
  if (blocks.length === 0) return "No activity found for that day.";
  return blocks
    .map(
      (block) =>
        `${formatTime(block.start)}-${formatTime(block.end)}  [${block.lane}]  ${block.title}`,
    )
    .join("\n");
}

export default async function logToCalendarPlugin(
  bb: BbPluginApi,
): Promise<void> {
  const settings = bb.settings.define({
    rules: {
      type: "string",
      label: "Extra priority rules (JSON)",
      description:
        'Optional. Thread priority comes from the Tomato project: urgent is P1 (red), high is P2 (orange), the rest is other (blue). For threads outside Tomato, use JSON like [{"match":"qa skill","priority":"P2"}].',
    },
    googleClientId: {
      type: "string",
      label: "Google OAuth client ID",
      description: "From your Google Cloud OAuth client (Desktop app).",
    },
    googleClientSecret: {
      type: "string",
      label: "Google OAuth client secret",
      description: "From the same OAuth client. Stored as a secret.",
      secret: true,
    },
    googleServiceAccountKey: {
      type: "string",
      label: "Google service account key (JSON)",
      description:
        "Optional. The full key file of a service account that can edit your calendar. When set, it replaces the OAuth login and never expires. Set calendarId to your calendar email.",
      secret: true,
    },
    googleRefreshToken: {
      type: "string",
      label: "Google refresh token",
      description: "Set by `bb log-to-calendar auth`. Do not edit.",
      secret: true,
    },
    calendarId: {
      type: "string",
      label: "Google calendar ID",
      description: "Calendar that receives events. Use primary for your main calendar.",
      default: "primary",
    },
    sleepFile: {
      type: "string",
      label: "Sleep file path",
      description:
        "CSV written by the iOS Shortcut Log sleep. Leave empty for the default Shortcuts folder in iCloud Drive.",
    },
    gapMinutes: {
      type: "number",
      label: "Gap that starts a new block (minutes)",
      description:
        "Activity separated by more than this many minutes becomes a new calendar event.",
      default: DEFAULT_GAP_MS / 60_000,
    },
  });

  async function loadRules(): Promise<PriorityRule[]> {
    const { rules: raw } = await settings.get();
    if (typeof raw !== "string" || raw.trim() === "") return DEFAULT_RULES;
    try {
      return rulesSchema.parse(JSON.parse(raw));
    } catch {
      throw new PluginCliError("The priority rules setting is not valid", {
        code: "invalid_rules",
        hint: 'Set it to JSON like [{"match":"qa skill","priority":"P2"}].',
      });
    }
  }

  async function collectThreadPoints(
    day: { start: number; end: number },
    rules: readonly PriorityRule[],
    tomato: ReadonlyMap<string, TomatoProject>,
    signal: AbortSignal | undefined,
  ): Promise<ActivityPoint[]> {
    const points: ActivityPoint[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await bb.sdk.threads.list({
        limit: PAGE_SIZE,
        offset,
        includeHidden: false,
        signal,
      });
      const threads = page;
      for (const thread of threads) {
        if (thread.createdAt >= day.end || thread.updatedAt < day.start) {
          continue;
        }
        const threadTitle = thread.title ?? thread.titleFallback ?? thread.id;
        let link: TomatoLink | null = null;
        if (tomato.size > 0) {
          try {
            link = await resolveThreadLink(thread.id, tomato);
          } catch (error) {
            bb.log.warn(
              `Tomato link for ${thread.id} is unreadable (${error instanceof Error ? error.message : String(error)}).`,
            );
          }
        }
        const topic = link?.task ?? threadTitle;
        let beforeSeq: string | undefined;
        for (;;) {
          const events = await bb.sdk.threads.events.list({
            threadId: thread.id,
            types: ACTIVITY_TYPES,
            order: "desc",
            limit: String(PAGE_SIZE),
            ...(beforeSeq === undefined ? {} : { beforeSeq }),
            signal,
          });
          let reachedBefore = false;
          for (const event of events) {
            if (event.createdAt < day.start) {
              reachedBefore = true;
              break;
            }
            if (event.createdAt < day.end) {
              points.push({
                at: event.createdAt,
                lane: link?.priority ?? priorityFor(topic, rules),
                label: topic,
                fixed: false,
                threadId: thread.id,
                ...(link === null ? {} : { tomatoProject: link.project }),
              });
            }
          }
          const last = events[events.length - 1];
          if (reachedBefore || last === undefined || events.length < PAGE_SIZE) {
            break;
          }
          beforeSeq = String(last.seq);
        }
      }
      if (threads.length < PAGE_SIZE) break;
    }
    return points;
  }

  const ledger = createLedger({
    get: (key) => bb.storage.kv.get<unknown>(key),
    set: (key, value) => bb.storage.kv.set(key, value),
  });
  const googleFetch = fetch as unknown as FetchLike;

  async function computeBlocks(
    date: string,
    noAi: boolean,
    signal: AbortSignal | undefined,
  ): Promise<TitledBlock[]> {
    const day = parseDay(date);
    const rules = await loadRules();
    const { gapMinutes, sleepFile } = await settings.get();
    const gapMs =
      typeof gapMinutes === "number" && gapMinutes > 0
        ? gapMinutes * 60_000
        : DEFAULT_GAP_MS;
    let tomato = new Map<string, TomatoProject>();
    try {
      tomato = await loadProjectIndex();
    } catch (error) {
      bb.log.warn(
        `Tomato priorities are unreadable (${error instanceof Error ? error.message : String(error)}). Using the extra rules only.`,
      );
    }
    const points = [
      ...(await collectThreadPoints(day, rules, tomato, signal)),
      ...(await readBravePoints(day)),
      ...(await readMacAppPoints(day, (message) => bb.log.warn(message))),
      ...(await readSleepPoints(
        day,
        (message) => bb.log.warn(message),
        typeof sleepFile === "string" && sleepFile.trim() !== ""
          ? sleepFile.trim()
          : SLEEP_FILE,
      )),
    ];
    const cache: TitleCache = {
      get: async (key) => {
        const value = await bb.storage.kv.get<unknown>(`title:${key}`);
        return typeof value === "string" ? value : null;
      },
      set: (key, title) => bb.storage.kv.set(`title:${key}`, title),
    };
    const titled: TitledBlock[] = [];
    for (const block of buildBlocks(points, gapMs)) {
      const title = noAi
        ? [
            ...tomatoTitle(block.tomatoTopics),
            [fallbackTitle(block.topics), ...block.labels]
              .filter((part) => part !== "")
              .join(", "),
          ]
            .filter((part) => part !== "")
            .join("; ")
        : await titleForBlock(block, askHaiku, cache, signal);
      titled.push({
        start: block.start,
        end: block.end,
        lane: block.lane,
        title,
      });
    }
    return titled;
  }

  async function googleAccess(): Promise<{
    token: string;
    calendarId: string;
  }> {
    const values = await settings.get();
    const calendarId =
      typeof values.calendarId === "string" && values.calendarId !== ""
        ? values.calendarId
        : "primary";
    if (
      typeof values.googleServiceAccountKey === "string" &&
      values.googleServiceAccountKey.trim() !== ""
    ) {
      const token = await serviceAccountAccessToken(
        googleFetch,
        parseServiceAccountKey(values.googleServiceAccountKey),
        Date.now(),
      );
      return { token, calendarId };
    }
    const client = readClient(values);
    if (typeof values.googleRefreshToken !== "string" || values.googleRefreshToken === "") {
      throw new PluginCliError("Google is not connected", {
        code: "not_authorized",
        hint: "Run `bb log-to-calendar auth` and open the printed link.",
      });
    }
    const token = await refreshAccessToken(
      googleFetch,
      client,
      values.googleRefreshToken,
    );
    return { token, calendarId };
  }

  function readClient(values: {
    googleClientId?: unknown;
    googleClientSecret?: unknown;
  }): OAuthClient {
    if (
      typeof values.googleClientId !== "string" ||
      values.googleClientId === "" ||
      typeof values.googleClientSecret !== "string" ||
      values.googleClientSecret === ""
    ) {
      throw new PluginCliError("Google OAuth client is not set", {
        code: "client_missing",
        hint: "Run `bb plugin config log-to-calendar set googleClientId <id>` and the same for googleClientSecret.",
      });
    }
    return {
      clientId: values.googleClientId,
      clientSecret: values.googleClientSecret,
    };
  }

  let authServer: Server | null = null;
  let authTimer: ReturnType<typeof setTimeout> | null = null;
  function stopAuthServer(): void {
    if (authTimer !== null) clearTimeout(authTimer);
    authTimer = null;
    authServer?.close();
    authServer = null;
  }
  bb.onDispose(stopAuthServer);

  async function revertBatch(batchId: string, eventIds: readonly string[]) {
    const { token, calendarId } = await googleAccess();
    let deleted = 0;
    let missing = 0;
    for (const eventId of eventIds) {
      const result = await deleteEvent(googleFetch, token, calendarId, eventId);
      if (result === "deleted") deleted += 1;
      else missing += 1;
    }
    await ledger.markReverted(batchId, Date.now());
    return { deleted, missing };
  }

  const JSON_OPTION = {
    type: "boolean",
    description: "Emit machine-readable JSON",
  } as const;
  const NO_AI_OPTION = {
    type: "boolean",
    description: "Skip the model and shorten titles with a script",
  } as const;
  const DATE_POSITIONAL = {
    name: "date",
    description: "Day in YYYY-MM-DD form",
    required: true,
  } as const;

  bb.cli.register(
    defineCli({
      name: PLUGIN_ID,
      summary: "Turn a day of activity into calendar blocks and sync them to Google Calendar",
      description:
        "Groups activity into blocks rounded to 15 minutes. Different priorities make separate blocks. `sync` writes events and `revert` removes the last batch.",
      commands: {
        preview: cliCommand({
          summary: "Show the calendar blocks for one day without writing anything",
          positionals: [DATE_POSITIONAL],
          options: { json: JSON_OPTION, "no-ai": NO_AI_OPTION },
          async run(input, ctx) {
            const titled = await computeBlocks(
              input.positionals.date,
              input.options["no-ai"] === true,
              ctx.signal,
            );
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify(titled)
                : formatBlocks(titled),
            };
          },
        }),
        auth: cliCommand({
          summary: "Connect Google Calendar: prints a link to open in your browser",
          options: { json: JSON_OPTION },
          async run(input) {
            const client = readClient(await settings.get());
            stopAuthServer();
            const state = randomUUID();
            const server = createServer((request, response) => {
              const url = new URL(request.url ?? "/", `http://127.0.0.1:${LOOPBACK_PORT}`);
              if (url.pathname !== "/callback") {
                response.writeHead(404).end();
                return;
              }
              const code = url.searchParams.get("code");
              if (code === null || url.searchParams.get("state") !== state) {
                response.writeHead(400).end("Authorization failed. Run `bb log-to-calendar auth` again.");
                return;
              }
              exchangeCode(googleFetch, client, code)
                .then(async (tokens) => {
                  await settings.experimental_set({
                    googleRefreshToken: tokens.refreshToken,
                  });
                  response.writeHead(200, { "content-type": "text/plain" });
                  response.end("Google Calendar connected. You can close this tab.");
                })
                .catch((error: unknown) => {
                  bb.log.warn(`Google authorization failed: ${error instanceof Error ? error.message : String(error)}`);
                  response.writeHead(500).end("Authorization failed. See the BB log.");
                })
                .finally(stopAuthServer);
            });
            await new Promise<void>((resolve, reject) => {
              server.once("error", reject);
              server.listen(LOOPBACK_PORT, "127.0.0.1", resolve);
            }).catch((error: unknown) => {
              throw new PluginCliError(
                `Cannot listen on port ${LOOPBACK_PORT}: ${error instanceof Error ? error.message : String(error)}`,
                { code: "port_busy" },
              );
            });
            authServer = server;
            authTimer = setTimeout(stopAuthServer, 5 * 60_000);
            const link = buildAuthUrl(client, state);
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify({ url: link })
                : `Open this link within 5 minutes and approve access:\n${link}`,
            };
          },
        }),
        sync: cliCommand({
          summary: "Write the day's blocks to Google Calendar",
          description:
            "Creates one event per block and records them as a batch so `revert` can remove them. A day that already has an active batch needs --replace.",
          positionals: [DATE_POSITIONAL],
          options: {
            json: JSON_OPTION,
            "no-ai": NO_AI_OPTION,
            replace: {
              type: "boolean",
              description: "Remove the day's active batch first, then write a new one",
            },
          },
          async run(input, ctx) {
            const date = input.positionals.date;
            const existing = await ledger.activeForDate(date);
            if (existing !== null && input.options.replace !== true) {
              throw new PluginCliError(`${date} already has an active batch`, {
                code: "already_synced",
                hint: "Run with --replace, or `bb log-to-calendar revert` first.",
              });
            }
            const blocks = await computeBlocks(
              date,
              input.options["no-ai"] === true,
              ctx.signal,
            );
            if (blocks.length === 0) {
              return { exitCode: 0, stdout: "No activity found for that day." };
            }
            if (existing !== null) await revertBatch(existing.id, existing.eventIds);
            const { token, calendarId } = await googleAccess();
            const batchId = randomUUID();
            await ledger.add({
              id: batchId,
              date,
              createdAt: Date.now(),
              eventIds: [],
            });
            const eventIds: string[] = [];
            try {
              for (const block of blocks) {
                eventIds.push(
                  await insertEvent(googleFetch, token, calendarId, {
                    title: block.title,
                    start: block.start,
                    end: block.end,
                    lane: block.lane as Lane,
                    batchId,
                  }),
                );
                await ledger.recordProgress(batchId, eventIds);
              }
            } catch (error) {
              const detail = error instanceof GoogleApiError ? error.message : String(error);
              throw new PluginCliError(
                `Stopped after ${eventIds.length} of ${blocks.length} events: ${detail}`,
                {
                  code: "sync_partial",
                  hint: "Run `bb log-to-calendar revert` to remove the events written so far.",
                },
              );
            }
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify({ batchId, events: eventIds.length })
                : `Wrote ${eventIds.length} events for ${date}. Undo with \`bb log-to-calendar revert\`.\n${formatBlocks(blocks)}`,
            };
          },
        }),
        revert: cliCommand({
          summary: "Remove the events from the last sync batch",
          description:
            "Deletes only events this plugin wrote in the most recent active batch. Run it again to step back one more batch.",
          options: { json: JSON_OPTION },
          async run(input) {
            const batch = await ledger.lastActive();
            if (batch === null) {
              return { exitCode: 0, stdout: "Nothing to revert." };
            }
            const result = await revertBatch(batch.id, batch.eventIds);
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify({ batchId: batch.id, date: batch.date, ...result })
                : `Removed ${result.deleted} events for ${batch.date}${result.missing > 0 ? ` (${result.missing} were already gone)` : ""}.`,
            };
          },
        }),
      },
    }),
  );
}
