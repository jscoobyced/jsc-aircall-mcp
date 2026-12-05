/// <reference types="node" />
import os from "node:os";
import path from "node:path";

/**
 * Runtime configuration, read from environment variables only (no config file).
 * Missing credentials are allowed: the server must still start, and tool calls
 * surface `MissingCredentialsError` instead.
 */
export interface AircallConfig {
  /** `AIRCALL_API_ID` — Basic Auth id; unset when missing or empty. */
  apiId?: string;
  /** `AIRCALL_API_TOKEN` — Basic Auth token; unset when missing or empty. */
  apiToken?: string;
  /** `AIRCALL_ACCESS_TOKEN` — optional; switches auth to `Bearer <token>`. */
  accessToken?: string;
  /** `AIRCALL_RECORDING_DIR` — where downloaded recordings are stored. */
  recordingDir: string;
  /** `AIRCALL_BASE_URL` — host-only; the client appends `/v1`. */
  baseUrl: string;
}

export const DEFAULT_BASE_URL = "https://api.aircall.io";

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): AircallConfig {
  return {
    apiId: env.AIRCALL_API_ID || undefined,
    apiToken: env.AIRCALL_API_TOKEN || undefined,
    accessToken: env.AIRCALL_ACCESS_TOKEN || undefined,
    recordingDir:
      env.AIRCALL_RECORDING_DIR || path.join(os.tmpdir(), "aircall-mcp"),
    baseUrl: env.AIRCALL_BASE_URL || DEFAULT_BASE_URL,
  };
}

/** Configured = Basic pair (both set) or a Bearer access token. */
export function isConfigured(config: AircallConfig): boolean {
  return (
    Boolean(config.apiId && config.apiToken) || Boolean(config.accessToken)
  );
}
