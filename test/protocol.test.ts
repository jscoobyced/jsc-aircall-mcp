import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "../src/index.js";
import { MISSING_CREDENTIALS_MESSAGE } from "../src/errors.js";

// E2E over the real MCP protocol: SDK `Client` on one end of an in-memory
// transport linked pair, `createServer()` from src/index.ts on the other.
// A fresh server + client + pair per test (an McpServer cannot be
// re-connected after close); the global `fetch` is stubbed so no test hits
// the real Aircall API.

const basicAuth = `Basic ${Buffer.from("my-id:my-token").toString("base64")}`;
const API = "https://api.aircall.io";
const MP3 = new Uint8Array(512); // zero-filled: content is irrelevant, size is the point

// Canned payloads mirroring docs/aircall/api.md examples.
const searchBody = {
  calls: [
    {
      id: 812,
      direction: "inbound",
      status: "done",
      recording: null,
      voicemail: null,
    },
  ],
  meta: {
    count: 1,
    total: 1,
    current_page: 1,
    per_page: 50,
    next_page_link: null,
    previous_page_link: null,
  },
};

const transcription = {
  id: 68271,
  call_id: 812,
  type: "call",
  content: {
    language: "en",
    utterances: [
      {
        start_time: 12.54,
        end_time: 13.8,
        text: "Okay,",
        participant_type: "external",
        phone_number: "+33679198915",
      },
      {
        start_time: 238.08,
        end_time: 239.48,
        text: "Okay, I guess that's enough.",
        participant_type: "internal",
        user_id: 123,
      },
    ],
  },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Extract the single text part of a tool result (both shapes use exactly one). */
function textOf(result: CallToolResult): string {
  expect(result.content).toHaveLength(1);
  const [part] = result.content as { type: string; text?: string }[];
  expect(part.type).toBe("text");
  return part.text as string;
}

const ENV_KEYS = [
  "AIRCALL_API_ID",
  "AIRCALL_API_TOKEN",
  "AIRCALL_ACCESS_TOKEN",
  "AIRCALL_BASE_URL",
  "AIRCALL_RECORDING_DIR",
];

let server: McpServer;
let client: Client;
let fetchMock: ReturnType<typeof vi.fn>;
let dir: string;

beforeEach(async () => {
  for (const key of ENV_KEYS) vi.stubEnv(key, "");
  vi.stubEnv("AIRCALL_API_ID", "my-id");
  vi.stubEnv("AIRCALL_API_TOKEN", "my-token");
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "aircall-protocol-"));
  vi.stubEnv("AIRCALL_RECORDING_DIR", dir);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});

  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  server = createServer();
  await server.connect(serverTransport);
  client = new Client({ name: "protocol-test-client", version: "0.0.0" });
  await client.connect(clientTransport);
});

afterEach(async () => {
  await client.close();
  await server.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("MCP protocol (SDK client over in-memory transport)", () => {
  it("tools/list returns exactly search_calls, get_recording, get_transcript", async () => {
    const res = await client.listTools();
    expect(res.tools.map((t) => t.name)).toEqual([
      "search_calls",
      "get_recording",
      "get_transcript",
    ]);
    for (const tool of res.tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema).toEqual(
        expect.objectContaining({ type: "object" }),
      );
    }
  });

  it("search_calls: happy path returns calls + meta as JSON text, with Basic auth on GET /v1/calls/search", async () => {
    fetchMock.mockResolvedValueOnce(json(searchBody));
    const res = await client.callTool({
      name: "search_calls",
      arguments: { direction: "inbound" },
    });
    expect(res.isError).toBeFalsy();
    const body = JSON.parse(textOf(res)) as {
      calls: unknown[];
      meta: Record<string, unknown>;
    };
    expect(body.calls).toEqual(searchBody.calls);
    expect(body.meta).toEqual(searchBody.meta);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe(`${API}/v1/calls/search`);
    expect(u.searchParams.get("direction")).toBe("inbound");
    expect(u.searchParams.get("order")).toBe("desc");
    expect(u.searchParams.get("page")).toBe("1");
    expect(u.searchParams.get("per_page")).toBe("50");
    expect((init as RequestInit).headers).toEqual({ Authorization: basicAuth });
  });

  it("search_calls without credentials: isError with the exact message, no network call", async () => {
    vi.stubEnv("AIRCALL_API_ID", "");
    vi.stubEnv("AIRCALL_API_TOKEN", "");
    const res = await client.callTool({ name: "search_calls", arguments: {} });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe(MISSING_CREDENTIALS_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("get_recording: downloads the mp3 (auth on the API GET only) and returns path + size", async () => {
    const mp3Url = "http://127.0.0.1:4100/recording/812.mp3?sig=abc";
    fetchMock
      .mockResolvedValueOnce(
        json({ call: { id: 812, recording: mp3Url, voicemail: null } }),
      )
      .mockResolvedValueOnce(new Response(MP3, { status: 200 }));
    const res = await client.callTool({
      name: "get_recording",
      arguments: { call_id: 812 },
    });
    expect(res.isError).toBeFalsy();
    const out = JSON.parse(textOf(res)) as { path: string; size: number };
    expect(out.path).toBe(path.join(dir, "call-812.mp3"));
    expect(out.size).toBe(512);
    expect(fs.statSync(out.path).size).toBe(512);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [apiUrl, apiInit] = fetchMock.mock.calls[0];
    const [dlUrl, dlInit] = fetchMock.mock.calls[1];
    expect(apiUrl).toBe(`${API}/v1/calls/812`);
    expect(dlUrl).toBe(mp3Url);
    // the signed mp3 URL is self-authenticating; S3 returns 400 when an
    // Authorization header is sent alongside the query-string signature
    expect((apiInit as RequestInit).headers).toEqual({
      Authorization: basicAuth,
    });
    expect((dlInit as RequestInit).headers).toEqual({});
  });

  it("get_recording with no audio: isError with a clean no-recording message", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ call: { id: 812, recording: null, voicemail: null } }),
    );
    const res = await client.callTool({
      name: "get_recording",
      arguments: { call_id: 812 },
    });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe("No recording available for call 812");
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("get_recording 404: isError with a clean not-found message", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Not Found" }, 404));
    const res = await client.callTool({
      name: "get_recording",
      arguments: { call_id: 424242 },
    });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe("Aircall: not found (404)");
  });

  it("get_transcript: happy path passes the transcription object through, utterances included", async () => {
    fetchMock.mockResolvedValueOnce(json({ transcription }));
    const res = await client.callTool({
      name: "get_transcript",
      arguments: { call_id: 812 },
    });
    expect(res.isError).toBeFalsy();
    const parsed = JSON.parse(textOf(res)) as {
      content: { language: string; utterances: unknown[] };
    };
    expect(parsed.content.utterances).toEqual(transcription.content.utterances);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API}/v1/calls/812/transcription?mode=async`);
    expect((init as RequestInit).headers).toEqual({ Authorization: basicAuth });
  });

  it("get_transcript 404: isError with a clean no-transcription message", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Not Found" }, 404));
    const res = await client.callTool({
      name: "get_transcript",
      arguments: { call_id: 999 },
    });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe(
      "No transcription available for call 999 — AI transcription may not be enabled for this company, or it may not have been generated yet",
    );
  });
});
