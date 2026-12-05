# Intent — Aircall MCP Server

## What we're building

A Model Context Protocol (MCP) server, written in **TypeScript**, that exposes Aircall's call data to MCP clients. It wraps the Aircall Public API (see `docs/aircall/api.md`) behind three tools:

| Tool             | Purpose                                                                                                                                                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_calls`   | Search Aircall calls by the supported query params (`from`, `to`, `order`, `direction`, `user_id`, `phone_number`, `tags`, `page`, `per_page`) and return the matching call objects plus pagination `meta`. Backed by `GET /v1/calls/search`.                                             |
| `get_recording`  | Given a call ID, fetch the call, download its recording mp3 (`call.recording`, falling back to `call.voicemail`) with the same auth, and return the local file path and byte size. Backed by `GET /v1/calls/:id` + an authenticated GET of the mp3 URL.                                   |
| `get_transcript` | Given a call ID, fetch its AI-generated transcription (always async mode; `mode=realtime` needs the AI Assist Pro package and is out of scope) and return the transcription object — language plus timestamped utterances with speaker info. Backed by `GET /v1/calls/:id/transcription`. |

### Requirements

- **Tooling**: pnpm, Node.js 26 LTS, strict TypeScript, Vitest, ESLint, Prettier — see [TECH_STACK.md](../docs/TECH_STACK.md) (single source of truth for versions and commands).
- **Tools**: exactly the three tools above; each with a clear description and typed input schema (MCP `tools/list` / `tools/call`).
- **Authentication**: Aircall Basic Auth — `api_id` + `api_token`, sent as `Authorization: Basic base64(api_id:api_token)` (see `docs/aircall/api.md`). Credentials from environment variables: `AIRCALL_API_ID`, `AIRCALL_API_TOKEN`; optional `AIRCALL_ACCESS_TOKEN` switches the header to Bearer (partner tokens, no OAuth flow); `AIRCALL_BASE_URL` overrides the base (default `https://api.aircall.io`, host-only — the server always appends `/v1`; needed for the stub endpoint below).
- **Development/testing**: the MCP Inspector must be installable and usable to manually exercise the server (setup in [TECH_STACK.md](../docs/TECH_STACK.md#inspector)).
- **Test coverage**: **> 95%** (gate per [TECH_STACK.md](../docs/TECH_STACK.md#commands-pnpm-scripts)). API calls are mocked in tests; no test hits the real Aircall API.

## Success Criteria

- `pnpm build` compiles TypeScript with zero errors.
- `pnpm lint` (ESLint) passes with 0 errors and 0 warnings; `pnpm format:check` (Prettier) passes.
- `pnpm test:coverage` passes with **coverage > 95%** on all metrics (lines, functions, branches, statements) — gate defined in [TECH_STACK.md](../docs/TECH_STACK.md).
- The server speaks MCP over stdio: `tools/list` returns exactly the three tools; `tools/call` for each returns valid, well-formed results (and a clean error message on failure, e.g. missing credentials, call not found, no recording available, expired URL, no transcription available).
- `search_calls` maps our query params to `GET /v1/calls/search` correctly and returns call objects (id, direction, status, timestamps, `recording`/`voicemail` presence, etc.).
- `get_recording` returns the mp3 for a recorded call and a clear error when the call has no recording/voicemail.
- `get_transcript` returns the transcription object (language, `type`, utterances with `start_time`/`end_time`, `text` and speaker info) for a call that has one, and a clear error when no transcription exists (404 — AI transcription not enabled, or not yet generated).
- MCP Inspector launches against the server and all three tools can be invoked successfully through it (manually verified against a mocked/stubbed Aircall endpoint).
- A root `README.md` documents how to configure credentials, run the server, run the Inspector, and run tests.

## Decisions

1. **Auth scope**: Basic Auth, plus a Bearer passthrough — if `AIRCALL_ACCESS_TOKEN` is set, send `Authorization: Bearer <token>` instead of Basic. No OAuth flow (it needs install/redirect web servers, and the token never expires).
2. **Tool naming**: snake_case — `search_calls`, `get_recording`, `get_transcript`.
3. **Recording delivery**: the server downloads the mp3 and returns the local file path and byte size. Not base64 in the result (LLM context bloat), not the signed URL alone (it expires after 1h). A later `get_recording` call always re-fetches a fresh signed URL, so the local file needs no expiry.
4. **Recording storage**: `<os.tmpdir()>/aircall-mcp/` (override: `AIRCALL_RECORDING_DIR`), file name `call-<id>.mp3`. No cleanup daemon; the OS reclaims the temp dir.
5. **Config surface**: env vars only — `AIRCALL_API_ID`, `AIRCALL_API_TOKEN`, optional `AIRCALL_ACCESS_TOKEN`, `AIRCALL_RECORDING_DIR`, `AIRCALL_BASE_URL`. No config file.
6. **Search result size**: optional `page` (default 1) and `per_page` (default 50, max 50) inputs; the tool returns exactly one page plus the API `meta` object — no auto-pagination. `order` defaults to `desc` when the client omits it (the API's own default `asc` would return the oldest calls first).
7. **Retries**: on 429 (120 req/min rate limit), retry up to 2 extra times with exponential backoff, honoring `Retry-After` when present; then surface the error.

## Spec details

- **Tool inputs**: `from`/`to` accept ISO 8601 strings or unix seconds (validated, converted to unix seconds for the API). `user_id` is an integer, `phone_number` a string, `direction` an enum `inbound` | `outbound`, `tags` an array of integer tag IDs (Aircall AND-matches them), call IDs are integers. All inputs are validated in the tool schemas (types plus ranges: `page` ≥ 1, `per_page` 1–50); invalid input is rejected before any network call. The API's `fetch_contact`, `fetch_short_urls`, `fetch_call_timeline`, `fetch_aiva_conv` params are out of scope.
- **Search results**: full call objects passed through unmodified, plus the API `meta` object.
- **Get Recording flow**: `GET /v1/calls/:id` → use `recording`, else `voicemail` → if neither, a clean "no recording available" error → GET the mp3 URL **with the same auth header** → write to the storage dir → return path + size. If the mp3 GET returns 403 (expired signed URL), re-fetch the call once for a fresh URL and retry the download once; then error.
- **Get Transcript flow**: `mode=async` hardcoded — no `mode` input. Return the transcription object as-is.
- **HTTP client**: Node's global `fetch` (no extra dependency); 30 s per-request timeout on every outbound request.
- **Errors**: every failure returns `isError: true` with a plain-text message — 400 invalid request · 401 invalid credentials · 403 forbidden (e.g. company not on an AI package, expired recording URL after retry) · 404 call or transcription not found · 429 rate limited (after retries) · 5xx Aircall server error · network/DNS/timeout Aircall unreachable. Missing credentials: the server still starts; every tool call returns "Aircall credentials not configured — set `AIRCALL_API_ID` and `AIRCALL_API_TOKEN`".
- **Logging**: MCP traffic owns stdout; all logging goes to stderr.
- **Server identity**: MCP `ServerInfo` name `aircall-mcp`, version from `package.json`.
- **Manual testing**: `scripts/stub-server.ts` — a small node http server on fixed port 4100 with canned 200 responses for `/v1/calls/search`, `/v1/calls/:id`, `/v1/calls/:id/transcription`, and the recording mp3 path; point `AIRCALL_BASE_URL` at `http://127.0.0.1:4100` so the MCP Inspector can exercise all three tools.
- **Tests**: mock the API by stubbing the global `fetch` (`vi.stubGlobal`) — no extra test dependency, no test hits the real API. Beyond unit tests, at least one test per tool drives the real MCP protocol: SDK client over the in-memory transport asserting `tools/list` and `tools/call`.
- **CI**: a GitHub Actions workflow runs `pnpm check` on push and PR.
