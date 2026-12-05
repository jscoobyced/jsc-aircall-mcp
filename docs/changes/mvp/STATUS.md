# STATUS — Aircall MCP Server

Tracker for implementing [`plan/intent.md`](./intent.md). Read order for any worker: `plan/intent.md` → `docs/TECH_STACK.md` (versions/commands, single source of truth) → `docs/aircall/api.md` → this file.

## How to resume

1. A task is **claimable** when its Status is **todo** and every dep is **done**.
2. Dispatch one sub-agent per claimable task, all at once per group — tasks in the same **Group** are independent. Give each: this file (its row + its detail section), `plan/intent.md`, `AGENTS.md`, `docs/TECH_STACK.md`, `docs/aircall/api.md`. Sub-agents own their listed files only; they must not rewrite files owned by other tasks.
3. **Claim**: the orchestrator sets each claimable row **todo → in progress** (one targeted row edit at a time, verified) before launching the batch. Sub-agents never edit this file — they report.
4. **Done**: each sub-agent runs its task's own checks (see task detail) and reports each command with its outcome; the orchestrator sets the row **done** (date + one-line result in **Notes**) or **blocked** with the reason.
5. Only the orchestrator writes to this file — rows and the Change log (one line per batch). G6 and G7 are rows like any other: they become claimable when their deps are **done**; G7 is manual.

## Statuses

| Status        | Meaning                                                                  |
| ------------- | ------------------------------------------------------------------------ |
| `todo`        | claimable                                                                 |
| `in progress` | claimed — the orchestrator set this before dispatching the batch          |
| `done`        | the task's own checks pass; Notes holds date + one-line result            |
| `blocked`     | cannot proceed; Notes says why                                            |

Environment (verified 2026-12-05): Node v26.14.0, pnpm 12.26.0, git 2.47.3 — all match `docs/TECH_STACK.md` pins. Workspace is greenfield: no source files exist yet.

## Task table

| ID  | Task                              | Files (owned)                                                                                                  | Deps     | Group (parallel batch) | Status | Notes |
| --- | --------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------- | ---------------------- | ------ | ----- |
| S1  | Scaffold project                  | `package.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc`, `vitest.config.ts`, `.gitignore`, `pnpm install` → lockfile | —        | G1                     | done        | 2026-12-05 — install/build/lint/format:check all green; pnpm-workspace.yaml created by pnpm (build approval) |
| S2  | Config + HTTP client + errors     | `src/config.ts`, `src/client.ts`, `src/errors.ts`, tests                                                        | S1       | G2                     | done        | 2026-12-05 — 34 tests green (fetch stubbed, fake timers), 100% coverage all metrics; client API documented in `src/client.ts` header |
| S3  | Stub Aircall server               | `scripts/stub-server.ts`                                                                                       | S1       | G2                     | done        | 2026-12-05 — runs directly via `node scripts/stub-server.ts` (Node 26 type stripping); all 4 canned endpoints + 404s verified with curl; calls 812/813/814 cover recording/voicemail/neither |
| S4  | README                            | `README.md`                                                                                                    | S1       | G2                     | done        | 2026-12-05 — covers tools, all five env vars, run, Inspector, tests, stub-based manual testing; commands verified against package.json/TECH_STACK |
| S5  | CI workflow                       | `.github/workflows/ci.yml`                                                                                     | S1       | G2                     | done        | 2026-12-05 — YAML valid (prettier parse check exit 0); single job: pnpm 12.26.0 + Node 26, frozen-lockfile install, `pnpm check` |
| S6  | `search_calls` tool               | `src/tools/search-calls.ts`, tests                                                                             | S2       | G3                     | done        | 2026-12-05 — 11 tests green (59 total); from/to both formats + defaults + ranges verified via captured fetch URL; 100% file coverage |
| S7  | `get_recording` tool              | `src/tools/get-recording.ts`, tests                                                                            | S2       | G3                     | done        | 2026-12-05 — 8 tests green (59 total); 403→re-fetch→retry paths + file name/size verified; full `pnpm check` already exit 0 |
| S8  | `get_transcript` tool             | `src/tools/get-transcript.ts`, tests                                                                           | S2       | G3                     | done        | 2026-12-05 — 5 tests green (39 total); mode=async hardcoded, passthrough + 404/403/missing-creds covered, 100% file coverage |
| S9  | MCP server wiring                 | `src/index.ts`                                                                                                 | S6, S7, S8 | G4                   | done        | 2026-12-05 — stdio server, 3 tools registered; handshake + tools/list (exactly 3) + missing-creds isError verified via SDK client; re-verified after orchestrator refactor |
| S10 | Protocol (E2E) tests              | `test/protocol.test.ts`                                                                                        | S9       | G5                     | done        | 2026-12-05 — 8 protocol tests (67 total); coverage 98.4–100% all metrics; `pnpm check` exit 0 |
| S11 | Full quality gate                 | any file needed to make `pnpm check` pass (fix pass only)                                                      | S10      | G6                     | done        | 2026-12-05 — no-op pass; orchestrator re-ran `pnpm check` independently: exit 0, 67/67 tests, coverage 98.4–100% all metrics |
| S12 | Manual: Inspector vs stub         | *(no files — record outcome in Notes)*                                                                          | S3, S9, S11 | G7 (manual)          | done        | 2026-12-05 — all 3 tools + error cases verified end-to-end against the live stub via real `dist/index.js` over stdio (SDK client): 3 tools listed, canned search + meta, mp3 written to disk (512 B, recording + voicemail fallback), clean no-recording/no-transcription/missing-creds errors |

Groups: G1 → G2 → G3 → G4 → G5 → G6 → G7. Within a group all tasks may run in parallel (G2: 4 sub-agents, G3: 3 sub-agents).

## Task details

### S1 — Scaffold project

- `package.json`: `"type": "module"`, `engines.node: ">=26"`, `packageManager: "pnpm@12.26.0"`.
- Dependencies (exact pins, see TECH_STACK.md): `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`; dev: `@typescript/native` → `npm:typescript@7.0.2` (build compiler, its `tsc` runs `pnpm build`), `typescript` → `npm:@typescript/typescript6@6.0.2` (JS API for the ESLint parser only), `vitest@5.1.2`, `@vitest/coverage-v8@5.1.2`, `eslint@10.16.0`, `typescript-eslint@8.74.0`, `eslint-config-prettier@10.1.9`, `prettier@3.10.2`, `@modelcontextprotocol/inspector@2.18.0`.
- Scripts (exact names): `build` (native tsc, outDir `dist`), `start` (`node dist/index.js`), `test`, `test:coverage`, `lint`, `format`, `format:check`, `check` = `build` + `lint` + `format:check` + `test:coverage`.
- `tsconfig.json`: `strict: true`, ESM, `module: "NodeNext"` (MCP SDK is ESM-first), `include: ["src"]` so `scripts/` and `test/` stay out of `pnpm build`.
- `eslint.config.js`: flat config, `typescript-eslint` (parser resolves the 6.0.2 alias), `eslint-config-prettier` last (0 errors/0 warnings must pass).
- `vitest.config.ts`: v8 coverage provider; thresholds **> 95%** on lines, functions, branches, statements; cover `src/**` only — exclude `scripts/` and test files.
- `.gitignore`: `node_modules/`, `dist/`, `coverage/`.
- Done when: `pnpm install` succeeds (lockfile created) and `pnpm build`, `pnpm lint`, `pnpm format:check` all pass on an empty stub (a placeholder `src/index.ts` is fine — S9 replaces it).

### S2 — Config + HTTP client + errors

- `src/config.ts`: read env only — `AIRCALL_API_ID`, `AIRCALL_API_TOKEN`, optional `AIRCALL_ACCESS_TOKEN`, `AIRCALL_RECORDING_DIR` (default `<os.tmpdir()>/aircall-mcp`), `AIRCALL_BASE_URL` (default `https://api.aircall.io`; host-only, `/v1` is appended by the client). Missing credentials must not prevent server start.
- `src/client.ts`: Node global `fetch` (no HTTP deps); auth header `Authorization: Basic base64(api_id:api_token)`, or `Bearer <AIRCALL_ACCESS_TOKEN>` when set; 30 s timeout per request (`AbortController`); on 429 retry up to 2 extra attempts with exponential backoff, honoring `Retry-After` when present, then fail.
- `src/errors.ts`: map failures to plain-text messages — 400 invalid request · 401 invalid credentials · 403 forbidden (AI package / expired URL after retry) · 404 not found · 429 rate limited (after retries) · 5xx Aircall server error · network/DNS/timeout unreachable. Missing credentials → exact message: `Aircall credentials not configured — set AIRCALL_API_ID and AIRCALL_API_TOKEN`.
- Configured = both `AIRCALL_API_ID` + `AIRCALL_API_TOKEN` set, **or** `AIRCALL_ACCESS_TOKEN` set; only otherwise does the missing-credentials error apply.
- All logging to **stderr** (stdout is MCP traffic).
- Tests (stub `fetch` with `vi.stubGlobal`): header for Basic and Bearer, base URL + `/v1` append and override, timeout path, 429 retry count + backoff + `Retry-After`, each error mapping, missing-credentials message.
- Done when: its tests pass via `pnpm test` and the file compiles under `pnpm build`.

### S3 — Stub Aircall server

- `scripts/stub-server.ts`: plain Node `http` server on **fixed port 4100**, no deps.
- Canned 200 responses for: `GET /v1/calls/search` (meta + a few call objects, one with `recording` set), `GET /v1/calls/:id`, `GET /v1/calls/:id/transcription` (shape per api.md example), and a small mp3 body at the recording URL path. Canned call objects' `recording`/`voicemail` URLs must point at the stub itself (e.g. `http://127.0.0.1:4100/recording/812.mp3`) — not `assets.aircall.io`.
- Done when: `node scripts/stub-server.ts` serves all four and a curl to each returns the canned body. (Excluded from coverage; not compiled by `pnpm build` — run with node directly, e.g. via a tsx-free `node --experimental-strip-types` or a small build step — pick whichever the scaffold's TS setup makes easiest and note it.)

### S4 — README

- Root `README.md`: what the server is + the three tools; credential setup (all five env vars: `AIRCALL_API_ID`, `AIRCALL_API_TOKEN`, optional `AIRCALL_ACCESS_TOKEN`, `AIRCALL_RECORDING_DIR`, `AIRCALL_BASE_URL`); run the server (`pnpm build && pnpm start`); run the MCP Inspector against it (per TECH_STACK.md §Inspector); run tests (`pnpm test` / `pnpm test:coverage` / `pnpm check`); manual-testing note about `scripts/stub-server.ts` + `AIRCALL_BASE_URL=http://127.0.0.1:4100`.
- Done when: a fresh reader can set up, run, and test without reading intent.md.

### S5 — CI workflow

- `.github/workflows/ci.yml`: on `push` and `pull_request`; set up pnpm 12.26.0 + Node 26; `pnpm install --frozen-lockfile` (or `pnpm i --frozen-lockfile`); run `pnpm check` only. pnpm-only — no npm/yarn.
- Done when: YAML is valid and the job list matches the spec (cannot be run here; no repo/remote).

### S6 — `search_calls` tool

- Zod input schema: `from`/`to` (ISO 8601 string **or** unix seconds — validated, converted to unix seconds for the API), `order` enum `asc|desc` default `desc` when omitted, `direction` enum `inbound|outbound`, `user_id` integer, `phone_number` string, `tags` array of integer tag IDs, `page` integer ≥ 1 default 1, `per_page` integer 1–50 default 50. Invalid input rejected before any network call (schema validation only). `fetch_contact` & co. are out of scope.
- Call `GET /v1/calls/search` via the S2 client; return the full call objects unmodified plus the API `meta` object.
- Clear description for `tools/list`.
- Tests: param mapping (incl. from/to conversion both formats, defaults, ranges), result passthrough, meta passthrough, error propagation.
- Done when: tests pass and the tool compiles.

### S7 — `get_recording` tool

- Input: `call_id` integer. Flow: `GET /v1/calls/:id` → use `call.recording`, else `call.voicemail` → if neither, clean "no recording available" error → `GET` the mp3 URL **with the same auth header** → write to `<storage dir>/call-<id>.mp3` (create dir if missing) → return local file path + byte size (not base64, not the URL).
- If the mp3 GET returns 403 (expired signed URL): re-fetch the call once for a fresh URL, retry the download once, then error.
- Tests: recording path, voicemail fallback, no-recording error, 403 → re-fetch → retry success, 403 → re-fetch → 403 again → error, file written with correct name/size.
- Done when: tests pass and the tool compiles.

### S8 — `get_transcript` tool

- Input: `call_id` integer. `GET /v1/calls/:id/transcription` with `mode=async` hardcoded (no `mode` input). Return the transcription object as-is (language, `type`, utterances with `start_time`/`end_time`, `text`, speaker info).
- 404 → clean "no transcription available" error (AI transcription not enabled or not yet generated).
- Tests: success passthrough, 404 error, 403 error.
- Done when: tests pass and the tool compiles.

### S9 — MCP server wiring

- `src/index.ts`: `@modelcontextprotocol/sdk` server over **stdio** transport; `ServerInfo` name `aircall-mcp`, version read from `package.json`; register exactly the three tools (S6–S8) with their zod schemas and descriptions; all tool failures returned as `isError: true` with the plain-text message from S2/S6–S8; all logging to stderr.
- Done when: `pnpm build` produces `dist/index.js` and `node dist/index.js` speaks MCP on stdio (handshake + `tools/list` returns exactly the 3 tools).

### S10 — Protocol (E2E) tests

- `test/protocol.test.ts`: SDK `Client` over the **in-memory transport** against the S9 server. Assert `tools/list` returns exactly `search_calls`, `get_recording`, `get_transcript`; drive `tools/call` for each tool (stub the global `fetch`): valid results for the happy path and `isError: true` with clean messages for at least one failure case per tool (e.g. missing credentials, call not found (404), no recording, no transcription).
- Done when: tests pass and coverage of `src/` stays on track for > 95%.

### S11 — Full quality gate

- Run `pnpm check` (build + lint + format:check + test:coverage). Fix whatever blocks it: lint/format nits, missing branches, coverage below 95% on any metric (add focused tests, do not weaken thresholds).
- Done when: `pnpm check` exits 0 with coverage > 95% on lines, functions, branches, statements.

### S12 — Manual: Inspector vs stub

- Start `scripts/stub-server.ts`; `pnpm build`; run the Inspector per TECH_STACK.md §Inspector with `AIRCALL_BASE_URL=http://127.0.0.1:4100` (and dummy Basic-Auth env vars) pointed at `pnpm start`.
- Exercise all three tools in the Inspector: `search_calls` (returns canned calls + meta), `get_recording` (returns local mp3 path + size), `get_transcript` (returns canned transcription). Also confirm a clean error with no credentials.
- Done when: all three tools work through the Inspector; record the outcome (one line) in this task's Notes.

## Change log

- 2026-12-05 — Plan created; all tasks todo.
- 2026-12-05 — Coverage review vs intent.md: S1 tsconfig `include: ["src"]`, S2 configured-credentials rule, S3 stub self-referencing mp3 URL, S4 five env vars spelled out, S10 404 failure case; fixed stale links in intent.md / TECH_STACK.md. All tasks still todo.
- 2026-12-05 — Claim protocol per `intent-to-status` skill: `todo → in progress → done/blocked`, Statuses table, sub-agents edit only their own row, orchestrator owns the change log. All tasks still todo.
- 2026-12-05 — Single-writer tracker per `implement-intent` skill: orchestrator claims (`in progress`) before dispatch and closes rows (`done`/`blocked`) from verified reports; sub-agents never edit this file. All tasks still todo.
- 2026-12-05 — G1: S1 done (scaffold; install/build/lint/format:check green). Orchestrator fix: added `@types/node@26.6.11` devDep to `package.json` (node globals like `process`/`fetch` would have failed `pnpm build` in S2); reinstalled, build/lint/format re-verified green.
- 2026-12-05 — G2 claimed (S2, S3, S4, S5 → in progress) and dispatched as 4 parallel sub-agents. Unit tests go in `test/` (vitest default discovery; stays out of `pnpm build`).
- 2026-12-05 — G2: S2, S3, S4, S5 done (config/client/errors 100% coverage; stub server curl-verified; README; CI workflow). Orchestrator fix: `"types": ["node"]` added to `tsconfig.json` (TS7 native compiler doesn't auto-include `@types/node`; S2 had worked around it with triple-slash refs); build/test/lint re-verified green.
- 2026-12-05 — G3 claimed (S6, S7, S8 → in progress) and dispatched as 3 parallel sub-agents.
- 2026-12-05 — G3: S6, S7, S8 done (all three tools + 24 tests; suite 59/59; `pnpm check` already exit 0 at S7). G4 claimed (S9 → in progress) and dispatched.
- 2026-12-05 — G4: S9 done (stdio server; handshake + tools/list + isError verified via SDK client). Orchestrator fix to `src/index.ts` for S10 testability: extracted `createServer()` export, stdio connect guarded behind a main-module check (top-level `connect` on import would hijack vitest's stdio); build + protocol re-check + lint + format:check all re-verified green. G5 claimed (S10 → in progress) and dispatched.
- 2026-12-05 — G5: S10 done (67 tests, coverage > 95% all metrics, `pnpm check` exit 0). G6 claimed (S11 → in progress) and dispatched.
- 2026-12-05 — G6: S11 done (no-op; gate already green). Orchestrator ran the final integrated `pnpm check` independently: exit 0, 67/67 tests, coverage > 95% all four metrics. All non-manual rows closed.
- 2026-12-05 — G7: S12 done (manual step, run by the orchestrator). Live stub + real `dist/index.js` over stdio driven by an SDK client (throwaway script, deleted after): 8/8 checks passed — tools/list (3), search_calls canned calls + meta, get_recording 812/813 wrote 512 B mp3s to the recording dir (recording + voicemail fallback), 814 → "No recording available", get_transcript 812 canned utterances, 813 → "No transcription available", no-creds → exact missing-credentials message; server stderr clean. All rows done.
