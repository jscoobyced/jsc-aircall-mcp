# Spec — jsc-aircall-mcp (MCP Server)

Normative specification of the MCP server in this repository, as implemented in `src/`. Background, motivation and design decisions: [`docs/changes/mvp/intent.md`](changes/mvp/intent.md). Tooling, versions and commands: [`docs/TECH_STACK.md`](TECH_STACK.md). Aircall API details (auth mechanics, endpoint shapes, URL validity): [`docs/aircall/api.md`](aircall/api.md).

## Server identity and transport

- **Package**: `jsc-aircall-mcp` on npm. MCP `ServerInfo` name **`aircall-mcp`** (distinct from the package name), version from `package.json`.
- Speaks MCP over **stdio** (the `StdioServerTransport` in `src/index.ts`). The server opens no port; it runs as a child process of an MCP client.
- **stdout is the MCP wire.** All logging goes to stderr, prefixed `[aircall-mcp]`.
- `tools/list` exposes exactly the three tools in the [Tools](#tools) section.

## Configuration

Environment variables only — no config file. Setup and usage: [`README.md`](../README.md).

| Variable | Required | Default | Effect |
| --- | --- | --- | --- |
| `AIRCALL_API_ID` | see below | — | Basic Auth id. |
| `AIRCALL_API_TOKEN` | see below | — | Basic Auth token. |
| `AIRCALL_ACCESS_TOKEN` | no | — | When set, switches auth to `Bearer <token>` (partner/OAuth token; no OAuth flow is implemented). |
| `AIRCALL_RECORDING_DIR` | no | `<os.tmpdir()>/aircall-mcp` | Where `get_recording` writes files. |
| `AIRCALL_BASE_URL` | no | `https://api.aircall.io` | Host only — the server always appends `/v1`. Override for the stub server (see [Verification](#verification)). |

Configured = `AIRCALL_API_ID` **and** `AIRCALL_API_TOKEN` both set, **or** `AIRCALL_ACCESS_TOKEN` set. Without credentials the server still starts; every tool call returns the missing-credentials error (see [Errors](#errors)).

## Authentication

Every outbound request sends exactly one `Authorization` header:

- `Bearer <AIRCALL_ACCESS_TOKEN>` when that variable is set;
- otherwise `Basic base64(AIRCALL_API_ID:API_TOKEN)`.

How to obtain keys and the full Aircall auth options: [`docs/aircall/api.md`](aircall/api.md#authentication).

## Tools

All inputs are validated by zod schemas **before any network call**; invalid input is rejected by the SDK and never sent to Aircall. Failures return `isError: true` with a single plain-text part (see [Errors](#errors)).

### `search_calls`

Wraps `GET /v1/calls/search`.

| Input | Type | Required | Constraints / default |
| --- | --- | --- | --- |
| `from` | integer or string | no | unix seconds, or ISO 8601 date-time string (normalized to unix seconds). |
| `to` | integer or string | no | same as `from`. |
| `order` | `"asc" \| "desc"` | no | default `desc` (the API's own default `asc` would return the oldest calls first). |
| `direction` | `"inbound" \| "outbound"` | no | — |
| `user_id` | integer | no | — |
| **`phone_number`** | string | no | min length 1. |
| `tags` | array of integers | no | Aircall AND-matches them: a call must carry **every** listed tag. Sent as repeated `tags[]` params. |
| `page` | integer | no | ≥ 1, default 1. |
| `per_page` | integer | no | 1–50, default 50. |

Behavior:

- Omitted optional params are not sent; `order`, `page`, `per_page` always are.
- Returns **exactly one page**: the API's `{ calls, meta }` response object passed through unmodified, as a single JSON text content part. No auto-pagination. The call object and `meta` shapes: [`docs/aircall/api.md`](aircall/api.md#search-calls).
- Aircall limits: only six months of history is searchable, up to 10,000 calls per search window — [`docs/aircall/api.md`](aircall/api.md#search-calls).

Out of scope: the API's `fetch_contact`, `fetch_short_urls`, `fetch_call_timeline`, `fetch_aiva_conv` params.

### `get_recording`

Downloads a call's audio to a local mp3 and returns its path + size.

| Input | Type | Required | Constraints |
| --- | --- | --- | --- |
| `call_id` | integer | yes | positive. |

Flow:

1. `GET /v1/calls/:id`.
2. Use `call.recording`, else `call.voicemail`. If neither is present → error: `No recording available for call <id>`.
3. `GET` the mp3 URL **with no Authorization header** (the URLs are signed and self-authenticating; S3 returns 400 when an auth header is sent alongside the query-string signature. They also expire — 1 h direct; see [`docs/aircall/api.md`](aircall/api.md#downloading-a-call-recording-mp3)).
4. Write `<recordingDir>/call-<id>.mp3` (directory created if needed).
5. Return a JSON text content part: `{"path": "<absolute file path>", "size": <bytes written>}`.

Retry: if the mp3 `GET` returns 403 (expired signed URL), re-fetch the call **once** for a fresh URL and retry the download **once**; then surface the 403.

Storage: `<os.tmpdir()>/aircall-mcp/` by default, override `AIRCALL_RECORDING_DIR`. No cleanup daemon — the OS reclaims the temp dir. A later `get_recording` always re-fetches a fresh signed URL, so a cached file never needs expiry handling.

### `get_transcript`

Returns the AI-generated transcription of a call.

| Input | Type | Required | Constraints |
| --- | --- | --- | --- |
| `call_id` | integer | yes | positive. |

Flow:

1. `GET /v1/calls/:id/transcription?mode=async` — `mode=async` is hardcoded; `mode=realtime` needs the AI Assist Pro package and is out of scope.
2. Return the `transcription` object as-is as a JSON text content part: `language`, `type` (`call` or `voicemail`) and timestamped utterances with speaker info — shape in [`docs/aircall/api.md`](aircall/api.md#retrieve-a-transcription).
3. On 404 → error: `No transcription available for call <id> — AI transcription may not be enabled for this company, or it may not have been generated yet`.

## HTTP client

`src/client.ts` — Node's global `fetch`, no HTTP dependency.

- 30 s per-request timeout (`AbortController`) on every outbound request.
- On **429**: up to 2 extra retries with exponential backoff (1 s base, doubling), honoring `Retry-After` (seconds or HTTP-date) when present; then the 429 is surfaced.
- Non-OK responses and network failures throw typed errors consumed by the [Errors](#errors) section.

## Errors

Every failure returns `isError: true` with one plain-text content part (the SDK maps thrown handler errors to that shape). Conditions:

| Condition | Surfaced as |
| --- | --- |
| Missing credentials (checked before any I/O) | "credentials not configured — set `AIRCALL_API_ID` and `AIRCALL_API_TOKEN`" |
| HTTP 400 | invalid request |
| HTTP 401 | invalid credentials |
| HTTP 403 | forbidden (e.g. company not on an AI package; expired recording URL after the one retry) |
| HTTP 404 | call or transcription not found |
| HTTP 429 after retries | rate limited |
| HTTP 5xx | Aircall server error (with status) |
| DNS / connection / 30 s timeout | Aircall unreachable (timeout noted when aborted; other failures append the underlying cause, e.g. undici's `fetch failed` → `connect ECONNREFUSED …`) |
| No `recording`/`voicemail` on the call | `No recording available for call <id>` |

Exact message strings: [`src/errors.ts`](../src/errors.ts).

## Logging

stderr only (`stdout` is the MCP wire). Emitted at startup (version) and on 429 retries and expired-URL retries.

## Verification

- **Gate**: `pnpm check` = build + lint + format:check + test:coverage, coverage **> 95 %** on all metrics — commands in [`docs/TECH_STACK.md`](TECH_STACK.md#commands-pnpm-scripts).
- **Unit tests**: the Aircall API is mocked by stubbing the global `fetch` (`vi.stubGlobal`); no test hits the real API.
- **Protocol tests**: at least one test per tool drives the real MCP protocol — SDK client over the in-memory transport asserting `tools/list` and `tools/call` (`test/protocol.test.ts`).
- **Manual**: `scripts/stub-server.ts` — a dependency-free stub of the Aircall API on `127.0.0.1:4100` with canned calls (812 recorded, 813 voicemail-only, 814 no audio) and a transcription for 812; point `AIRCALL_BASE_URL` at it and drive all three tools through the MCP Inspector. Setup: [`README.md`](../README.md#manual-testing-without-real-credentials).
