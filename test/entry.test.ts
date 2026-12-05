import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Launches the built stdio entry the way npm's npx runs a local package bin:
// `node <.bin symlink>`, where `process.argv[1]` is the symlink and
// `import.meta.url` the resolved real path. Regression: src/index.ts compared
// those without realpath, so under npx the stdio transport was never attached
// and the process exited 0 silently ("MCP server process exited with code 0").
// Skipped when dist/ has not been built (`pnpm check` builds first).
const distEntry = fileURLToPath(new URL("../dist/index.js", import.meta.url));

describe.runIf(fs.existsSync(distEntry))("stdio entry (built dist)", () => {
  it("serves MCP over stdio when launched via a bin symlink", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aircall-entry-"));
    const link = path.join(dir, "jsc-aircall-mcp");
    fs.symlinkSync(distEntry, link);
    const child = spawn(process.execPath, [link], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "entry-test", version: "0.0.0" },
        },
      }) + "\n",
    );
    child.stdin.end();
    const out = await new Promise<string>((resolve, reject) => {
      let data = "";
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error("server did not answer initialize in time"));
      }, 10_000);
      child.stdout.on("data", (chunk) => {
        data += String(chunk);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve(data);
        } else {
          reject(new Error(`exited with code ${code}`));
        }
      });
    });
    const messages = out
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { result?: { serverInfo?: unknown } });
    const initialize = messages.find((m) => m.result?.serverInfo);
    expect(initialize?.result?.serverInfo).toEqual(
      expect.objectContaining({ name: "aircall-mcp" }),
    );
    fs.rmSync(dir, { recursive: true, force: true });
  }, 15_000);
});
