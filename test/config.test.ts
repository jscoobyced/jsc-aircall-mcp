import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BASE_URL, isConfigured, loadConfig } from "../src/config.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("loadConfig", () => {
  it("defaults: host-only base URL, tmpdir recording dir, no credentials", () => {
    const cfg = loadConfig({});
    expect(cfg.baseUrl).toBe("https://api.aircall.io");
    expect(DEFAULT_BASE_URL).toBe("https://api.aircall.io");
    expect(cfg.recordingDir).toBe(path.join(os.tmpdir(), "aircall-mcp"));
    expect(cfg.apiId).toBeUndefined();
    expect(cfg.apiToken).toBeUndefined();
    expect(cfg.accessToken).toBeUndefined();
  });

  it("reads all five env vars when set", () => {
    const cfg = loadConfig({
      AIRCALL_API_ID: "id",
      AIRCALL_API_TOKEN: "token",
      AIRCALL_ACCESS_TOKEN: "bearer",
      AIRCALL_RECORDING_DIR: "/tmp/recs",
      AIRCALL_BASE_URL: "http://127.0.0.1:4100",
    });
    expect(cfg).toEqual({
      apiId: "id",
      apiToken: "token",
      accessToken: "bearer",
      recordingDir: "/tmp/recs",
      baseUrl: "http://127.0.0.1:4100",
    });
  });

  it("treats empty-string values as unset", () => {
    const cfg = loadConfig({ AIRCALL_API_ID: "", AIRCALL_BASE_URL: "" });
    expect(cfg.apiId).toBeUndefined();
    expect(cfg.baseUrl).toBe("https://api.aircall.io");
  });

  it("reads process.env by default", () => {
    vi.stubEnv("AIRCALL_API_ID", "env-id");
    vi.stubEnv("AIRCALL_BASE_URL", "http://example.test");
    const cfg = loadConfig();
    expect(cfg.apiId).toBe("env-id");
    expect(cfg.baseUrl).toBe("http://example.test");
  });
});

describe("isConfigured", () => {
  it("true when both Basic credentials are set", () => {
    expect(
      isConfigured(loadConfig({ AIRCALL_API_ID: "a", AIRCALL_API_TOKEN: "b" })),
    ).toBe(true);
  });

  it("true when only an access token is set", () => {
    expect(isConfigured(loadConfig({ AIRCALL_ACCESS_TOKEN: "t" }))).toBe(true);
  });

  it("true for an access token even with a half Basic pair", () => {
    expect(
      isConfigured(
        loadConfig({ AIRCALL_API_ID: "a", AIRCALL_ACCESS_TOKEN: "t" }),
      ),
    ).toBe(true);
  });

  it("false with only half a Basic pair", () => {
    expect(isConfigured(loadConfig({ AIRCALL_API_ID: "a" }))).toBe(false);
    expect(isConfigured(loadConfig({ AIRCALL_API_TOKEN: "b" }))).toBe(false);
  });

  it("false with nothing set", () => {
    expect(isConfigured(loadConfig({}))).toBe(false);
  });
});
