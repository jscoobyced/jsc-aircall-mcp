# Install in your MCP client

Published to npm as `jsc-aircall-mcp` — the clients below launch it via `npx`, so there is no clone or build step. Requires Node 26+ and the credentials from [Setup](../README.md#setup).

## Windows (Claude Desktop)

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

## Linux

### Claude Code

```sh
claude mcp add aircall \
  -e AIRCALL_API_ID=<your id> -e AIRCALL_API_TOKEN=<your token> \
  -- npx -y jsc-aircall-mcp
```

Stored in Claude Code's user config; verify with `claude mcp list` or `/mcp` in a session.

### Codex CLI

```sh
codex mcp add aircall \
  --env AIRCALL_API_ID=<your id> --env AIRCALL_API_TOKEN=<your token> \
  -- npx -y jsc-aircall-mcp
```

Writes a `[mcp_servers.aircall]` table to `~/.codex/config.toml` (a project `.codex/config.toml` works too). Codex does not forward your shell environment to stdio servers — either pass `--env` as above, or export the variables and forward them by name in the table with `env_vars = ["AIRCALL_API_ID", "AIRCALL_API_TOKEN"]`. Verify with `codex mcp list` or `/mcp` in the TUI.

### OpenCode

```sh
opencode mcp add aircall --global \
  --env AIRCALL_API_ID=<your id> --env AIRCALL_API_TOKEN=<your token> \
  -- npx -y jsc-aircall-mcp
```

`--global` writes to `~/.config/opencode/opencode.json`; omit it for a project-local `opencode.json`. Verify with `opencode mcp list` or `/mcps`.

Note: the `-e`/`--env` values above are stored in the client's config file in plain text. On a shared machine, prefer forwarding the variables from your shell environment instead (Codex `env_vars`, OpenCode `"{env:AIRCALL_API_ID}"` entries in the `environment` block).
