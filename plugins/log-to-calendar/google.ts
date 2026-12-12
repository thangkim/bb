import { z } from "zod";
import type { Lane } from "./blocks.js";

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export const SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const LOOPBACK_PORT = 53682;
export const REDIRECT_URI = `http://127.0.0.1:${LOOPBACK_PORT}/callback`;

const COLOR_IDS: Record<Lane, string> = {
  P1: "11",
  P2: "6",
  other: "7",
  scrolling: "8",
  dance: "5",
};

export function colorIdFor(lane: Lane): string {
  return COLOR_IDS[lane];
}

export class GoogleApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export function buildAuthUrl(client: OAuthClient, state: string): string {
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

const tokenSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
});

async function postToken(
  fetcher: FetchLike,
  body: Record<string, string>,
): Promise<z.infer<typeof tokenSchema>> {
  const response = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  if (!response.ok) {
    throw new GoogleApiError(
      `Google token request failed: ${await response.text()}`,
      response.status,
    );
  }
  return tokenSchema.parse(await response.json());
}

export async function exchangeCode(
  fetcher: FetchLike,
  client: OAuthClient,
  code: string,
): Promise<{ accessToken: string; refreshToken: string }> {
  const token = await postToken(fetcher, {
    code,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uri: REDIRECT_URI,
    grant_type: "authorization_code",
  });
  if (token.refresh_token === undefined) {
    throw new GoogleApiError(
      "Google returned no refresh token. Remove the app at myaccount.google.com/permissions and authorize again.",
      400,
    );
  }
  return { accessToken: token.access_token, refreshToken: token.refresh_token };
}

export async function refreshAccessToken(
  fetcher: FetchLike,
  client: OAuthClient,
  refreshToken: string,
): Promise<string> {
  const token = await postToken(fetcher, {
    refresh_token: refreshToken,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    grant_type: "refresh_token",
  });
  return token.access_token;
}

export interface CalendarEventInput {
  title: string;
  start: number;
  end: number;
  lane: Lane;
  batchId: string;
}

const insertedSchema = z.object({ id: z.string() });

function eventsUrl(calendarId: string): string {
  return `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
}

export async function insertEvent(
  fetcher: FetchLike,
  accessToken: string,
  calendarId: string,
  event: CalendarEventInput,
): Promise<string> {
  const response = await fetcher(eventsUrl(calendarId), {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      summary: event.title,
      start: { dateTime: new Date(event.start).toISOString() },
      end: { dateTime: new Date(event.end).toISOString() },
      colorId: colorIdFor(event.lane),
      extendedProperties: {
        private: { logToCalendarBatch: event.batchId },
      },
    }),
  });
  if (!response.ok) {
    throw new GoogleApiError(
      `Google event insert failed: ${await response.text()}`,
      response.status,
    );
  }
  return insertedSchema.parse(await response.json()).id;
}

export async function deleteEvent(
  fetcher: FetchLike,
  accessToken: string,
  calendarId: string,
  eventId: string,
): Promise<"deleted" | "missing"> {
  const response = await fetcher(
    `${eventsUrl(calendarId)}/${encodeURIComponent(eventId)}`,
    {
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}` },
    },
  );
  if (response.status === 404 || response.status === 410) return "missing";
  if (!response.ok) {
    throw new GoogleApiError(
      `Google event delete failed: ${await response.text()}`,
      response.status,
    );
  }
  return "deleted";
}
