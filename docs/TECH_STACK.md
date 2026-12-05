# Tech Stack

Single source of truth for tooling and versions. `plan/intent.md` describes **what** to build; this doc defines **how**. If a version below moves, update it here and nowhere else.

## Mandated stack

| Concern         | Choice                                                | Version / note                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package manager | **pnpm**                                              | **12.26.0** (latest, verified 2026-12-05). The only allowed package manager. Pin via the `packageManager` field in `package.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Runtime         | **Node.js 26 (LTS)**                                  | Latest LTS is **v26.14.0** (verified 2026-12-05; v27 is alpha, so 26 is the newest LTS). `engines.node: ">=26"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Language        | **TypeScript**                                        | Latest stable **7.0.2** (native compiler, verified 2026-12-05 on the npm `latest` tag). TypeScript has no LTS scheme — track the latest stable. `strict: true`, ESM (`"type": "module"`, NodeNext — the MCP SDK is ESM-first). Installed as the npm alias `@typescript/native` → `npm:typescript@7.0.2`; `pnpm build` runs its `tsc`. The `typescript` package is aliased to **`@typescript/typescript6@6.0.2`** (official compatibility package providing the classic JS API, binary `tsc6`) because typescript-eslint's parser needs the JS API and hard-fails on TS 7. |
| Unit testing    | **Vitest** + `@vitest/coverage-v8`                    | **5.1.2** (both, pinned 2026-12-05). Unit tests only; the Aircall API is always mocked, no test hits the real API. Coverage gate: **> 95%** on lines, functions, branches and statements; `scripts/` (dev-only stubs) excluded from coverage.                                                                                                                                                                                                                                                                                                                             |
| Linting         | **ESLint** (flat config) + `typescript-eslint`        | **ESLint 10.16.0**, **typescript-eslint 8.74.0**, **eslint-config-prettier 10.1.9** (pinned 2026-12-05). typescript-eslint resolves the `typescript` alias above (**6.0.2**) for its parser; the build compiler stays **7.0.2**. Must pass with 0 errors and 0 warnings.                                                                                                                                                                                                                                                                                                  |
| Formatting      | **Prettier**                                          | **3.10.2** (pinned 2026-12-05). `prettier --check` must pass. Use `eslint-config-prettier` so ESLint and Prettier never conflict.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| MCP             | `@modelcontextprotocol/sdk`                           | **1.32.2** (pinned 2026-12-05), with **zod 4.6.7** for tool input schemas (SDK peer range `^3.25 \|\| ^4.0`). MCP server, stdio transport.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Dev tooling     | **MCP Inspector** (`@modelcontextprotocol/inspector`) | **2.18.0** (pinned 2026-12-05). Manual dev/test against the running server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## Commands (pnpm scripts)

| Script                              | Purpose                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm build`                        | Compile TypeScript, zero errors.                                                       |
| `pnpm start`                        | Run the compiled server: `node dist/index.js` (build first).                           |
| `pnpm test`                         | Run unit tests (Vitest).                                                               |
| `pnpm test:coverage`                | Run tests with v8 coverage; **fails below 95%**.                                       |
| `pnpm lint`                         | ESLint, 0 errors / 0 warnings.                                                         |
| `pnpm format` / `pnpm format:check` | Prettier write / check.                                                                |
| `pnpm check`                        | One-shot gate: `build` + `lint` + `format:check` + `test:coverage`. CI runs only this. |

## Inspector

```sh
pnpm build
npx @modelcontextprotocol/inspector pnpm start \
  -e AIRCALL_API_ID=<your id> -e AIRCALL_API_TOKEN=<your token>
# then open the printed URL to exercise `search_calls` / `get_recording` / `get_transcript`
# env must go through -e KEY=VALUE: the Inspector spawns the server with a restricted
# environment and does not inherit your shell's env vars (ad-hoc UI mode is read-only)
```

## Rules

- pnpm only: no `npm`/`yarn` lockfiles or commands in scripts, docs or CI.
- Pin exact dependency versions; upgrade deliberately (newest stable) and record the change here.
- `package.json` carries `engines.node: ">=26"` and `packageManager: "pnpm@<version>"`.
