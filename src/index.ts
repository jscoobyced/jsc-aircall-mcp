#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { getRecordingTool } from "./tools/get-recording.js";
import { getTranscriptTool } from "./tools/get-transcript.js";
import { searchCallsTool } from "./tools/search-calls.js";

/**
 * Aircall MCP server.
 *
 * `ServerInfo` name `aircall-mcp`, version read from `package.json`; speaks
 * MCP over stdio — stdout is the wire, so all logging goes to stderr.
 *
 * Registers exactly the three tools from `src/tools/`. Their handlers return
 * either MCP text content parts (get_recording, get_transcript) or the raw
 * API response object (search_calls); `toCallToolResult` normalizes both.
 * Handler failures are left to throw — the SDK maps them to
 * `{ content: [{ type: "text", text: err.message }], isError: true }`.
 *
 * `createServer()` builds a fresh, unconnected server (used by tests over the
 * SDK in-memory transport); the stdio transport is only attached when this
 * module is run directly (`node dist/index.js`), including through a bin
 * symlink — npm's npx runs the package's `.bin` symlink, whose `argv[1]`
 * differs from `import.meta.url` until resolved with `realpathSync`.
 */

/** Content parts pass through; a plain object becomes one JSON text part. */
function toCallToolResult(result: unknown): CallToolResult {
  if (Array.isArray(result)) {
    return { content: result as CallToolResult["content"] };
  }
  return { content: [{ type: "text", text: JSON.stringify(result) }] };
}

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

function buildServer(): McpServer {
  const server = new McpServer({ name: "aircall-mcp", version });

  server.registerTool(
    searchCallsTool.name,
    {
      description: searchCallsTool.description,
      inputSchema: searchCallsTool.inputSchema,
    },
    async (args) => toCallToolResult(await searchCallsTool.handler(args)),
  );

  server.registerTool(
    getRecordingTool.name,
    {
      description: getRecordingTool.description,
      inputSchema: getRecordingTool.inputSchema,
    },
    async (args) => toCallToolResult(await getRecordingTool.handler(args)),
  );

  server.registerTool(
    getTranscriptTool.name,
    {
      description: getTranscriptTool.description,
      inputSchema: getTranscriptTool.inputSchema,
    },
    async (args) => toCallToolResult(await getTranscriptTool.handler(args)),
  );

  return server;
}

/** Build a fresh, unconnected server instance. */
export function createServer(): McpServer {
  return buildServer();
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  await createServer().connect(new StdioServerTransport());
  console.error(`[aircall-mcp] ${version} listening on stdio`);
}
