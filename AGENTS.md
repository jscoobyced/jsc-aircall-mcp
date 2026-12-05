# AGENTS.md

Greenfield: an MCP server in TypeScript (stdio) exposing Aircall call data via three tools — `search_calls`, `get_recording`, `get_transcript`. No source files exist yet; the plan docs below drive all work.

## Read order

1. `plan/intent.md` — what to build, success criteria, decisions
2. `docs/TECH_STACK.md` — versions, pnpm scripts, rules (single source of truth)
3. `docs/aircall/api.md` — Aircall Public API notes (auth, endpoints, shapes)
4. `plan/STATUS.md` — task table + per-task detail; resume per its "How to resume"

## Ground rules

- pnpm only, Node 26 LTS, strict TypeScript. Pins live in `docs/TECH_STACK.md`, not here.
- `pnpm check` is the gate: build + lint + format:check + test:coverage (> 95%, all metrics).
- stdout is the MCP wire — log to **stderr** only.
- Tests stub the global `fetch` (`vi.stubGlobal`); no test hits the real Aircall API.
- No new dependencies for a few lines — Node built-ins and global `fetch` are enough.
- Config is env vars only; no config file.
- Sub-agents own only the files listed in their `plan/STATUS.md` task row; never rewrite another task's files.
