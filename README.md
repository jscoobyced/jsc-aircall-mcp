# jsc-aircall-mcp

Model Context Protocol (MCP) server exposing Aircall call data over **stdio**. It wraps the Aircall Public API behind three tools and is driven by an MCP client — it opens no port of its own. Requires Node 26 LTS and pnpm 12.26.0.

## Tools

| Tool             | What it does                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_calls`   | Search calls by `from`/`to`/`order`/`direction`/`user_id`/`phone_number`/`tags`/`page`/`per_page`; returns the matching call objects + pagination `meta`. |
| `get_recording`  | Given a call ID, downloads the call's recording (or voicemail) mp3 locally and returns the file path + byte size.                                         |
| `get_transcript` | Given a call ID, returns the AI transcription object — language plus timestamped utterances with speaker info.                                            |

## Install in your MCP client

Published to npm as `jsc-aircall-mcp` — the clients below launch it via `npx`, so there is no clone or build step. Requires Node 26+ and the credentials from [Setup](#setup).

### Windows (Claude Desktop)

1. Open a Command Prompt as administrator: press the **Windows** key, type `cmd`, right-click **Command Prompt** and choose **Run as administrator**.
2. Run `npx --version` and make sure the version is at least `11.20`. If you get a "command not found" type of error, type `winget install OpenJS.NodeJS` to install Node.js, then open a new Command Prompt as administrator and check the version again.
3. In Claude Desktop, go to **Settings → Desktop App**, scroll down to the bottom and at **Extensions** click the **Manage** button.
4. Click **Edit config** — the config file opens in Notepad. After the first `{` curly bracket, paste the following, making sure to not delete any character:

   ```json
   "mcpServers": {
       "aircall": {
         "command": "cmd",
         "args": [
           "/c",
           "npx",
           "-y",
           "jsc-aircall-mcp"
         ],
         "env": {
           "AIRCALL_API_ID": "YOUR ID",
           "AIRCALL_API_TOKEN": "YOUR TOKEN",
           "AIRCALL_BASE_URL": "https://api.aircall.io"
         }
       }
     },
   ```

Use your own Aircall API Id and API Token in the configuration above.

5. Save the file and restart the computer.
6. The next time you open Claude Desktop, go to **Settings → Desktop App** — the aircall MCP should be listed with status **Running**.

### Linux

#### Claude Code

```sh
claude mcp add aircall \
  -e AIRCALL_API_ID=<your id> -e AIRCALL_API_TOKEN=<your token> \
  -- npx -y jsc-aircall-mcp
```

Stored in Claude Code's user config; verify with `claude mcp list` or `/mcp` in a session.

#### Codex CLI

```sh
codex mcp add aircall \
  --env AIRCALL_API_ID=<your id> --env AIRCALL_API_TOKEN=<your token> \
  -- npx -y jsc-aircall-mcp
```

Writes a `[mcp_servers.aircall]` table to `~/.codex/config.toml` (a project `.codex/config.toml` works too). Codex does not forward your shell environment to stdio servers — either pass `--env` as above, or export the variables and forward them by name in the table with `env_vars = ["AIRCALL_API_ID", "AIRCALL_API_TOKEN"]`. Verify with `codex mcp list` or `/mcp` in the TUI.

#### OpenCode

```sh
opencode mcp add aircall --global \
  --env AIRCALL_API_ID=<your id> --env AIRCALL_API_TOKEN=<your token> \
  -- npx -y jsc-aircall-mcp
```

`--global` writes to `~/.config/opencode/opencode.json`; omit it for a project-local `opencode.json`. Verify with `opencode mcp list` or `/mcps`.

Note: the `-e`/`--env` values above are stored in the client's config file in plain text. On a shared machine, prefer forwarding the variables from your shell environment instead (Codex `env_vars`, OpenCode `"{env:AIRCALL_API_ID}"` entries in the `environment` block).

## Setup

Configuration is environment variables only — no config file.

| Variable                | Required | Default                     | Purpose                                                                                                  |
| ----------------------- | -------- | --------------------------- | -------------------------------------------------------------------------------------------------------- |
| `AIRCALL_API_ID`        | yes\*    | —                           | Aircall API key ID (Basic Auth). Create keys in Aircall Dashboard → Settings → API Keys.                 |
| `AIRCALL_API_TOKEN`     | yes\*    | —                           | Aircall API token.                                                                                       |
| `AIRCALL_ACCESS_TOKEN`  | no       | —                           | When set, sends `Authorization: Bearer <token>` instead of Basic Auth (partner/OAuth token).             |
| `AIRCALL_RECORDING_DIR` | no       | `<os.tmpdir()>/aircall-mcp` | Where `get_recording` writes `call-<id>.mp3`.                                                            |
| `AIRCALL_BASE_URL`      | no       | `https://api.aircall.io`    | Host only — `/v1` is appended by the server. Override to point at the local stub (Manual testing below). |

\* Configured = `AIRCALL_API_ID` + `AIRCALL_API_TOKEN` both set, **or** `AIRCALL_ACCESS_TOKEN` set. Without credentials the server still starts, but every tool call returns a "credentials not configured" error.

## Run

```sh
pnpm install
pnpm build && pnpm start
```

The server speaks MCP on stdio — connect it to an MCP client (e.g. the Inspector below).

## MCP Inspector

```sh
pnpm build
npx @modelcontextprotocol/inspector pnpm start \
  -e AIRCALL_API_ID=<your id> -e AIRCALL_API_TOKEN=<your token>
# then open the printed URL to exercise `search_calls` / `get_recording` / `get_transcript`
# (the Inspector does not pass your shell environment through to the spawned server —
# pass env via -e KEY=VALUE flags, or add the server with env vars in a writable catalog)
```

## Tests

```sh
pnpm test            # unit tests (Vitest; the Aircall API is mocked — no test hits the real API)
pnpm test:coverage   # same, with the coverage gate: > 95% on lines/functions/branches/statements
pnpm check           # the gate: build + lint + format:check + test:coverage
```

## Manual testing without real credentials

1. Start the stub Aircall server (canned responses on port 4100) in one terminal:

   ```sh
   node scripts/stub-server.ts
   ```

2. In another terminal, run the Inspector, passing the stub + dummy credentials as `-e KEY=VALUE` flags:

   ```sh
   pnpm build
   npx @modelcontextprotocol/inspector pnpm start \
     -e AIRCALL_API_ID=dummy \
     -e AIRCALL_API_TOKEN=dummy \
     -e AIRCALL_BASE_URL=http://127.0.0.1:4100
   ```

   The Inspector spawns the server with a restricted environment, so shell env vars (including a `VAR=x npx ...` prefix) are **not** passed through — use the `-e` flags. The "read-only session" banner in the UI is expected with this ad-hoc launch.

3. Open the printed URL and call all three tools: `search_calls` returns the canned calls + `meta`, `get_recording` downloads the canned mp3 and returns its local path + size, `get_transcript` returns the canned transcription.
