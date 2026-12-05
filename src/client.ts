/// <reference types="node" />
import { AircallConfig, isConfigured, loadConfig } from "./config.js";
import {
  AircallError,
  MissingCredentialsError,
  describeError,
  mapStatusToMessage,
} from "./errors.js";

/**
 * Minimal HTTP client for the Aircall Public API (global `fetch`, no HTTP deps).
 *
 * Public API:
 * - `new AircallClient(config?)` — `config` defaults to `loadConfig()` (env vars).
 * - `client.getJson<T>(path)` — GET `<baseUrl>/v1<path>` with auth; resolves the parsed JSON body.
 * - `client.getBuffer(url)` — GET an absolute URL (e.g. a signed recording URL) without an
 *   Authorization header (the signed URL is self-authenticating; S3 rejects header + query auth);
 *   resolves an ArrayBuffer.
 *
 * Every API request sends `Authorization: Basic base64(api_id:api_token)`, or
 * `Bearer <token>` when `accessToken` is set, times out after 30 s (AbortController),
 * and on 429 retries up to 2 extra times with exponential backoff (honoring
 * `Retry-After` when present) before failing.
 *
 * Failures throw `AircallError` — plain-text `message`, `status` set for HTTP errors —
 * or `MissingCredentialsError` (distinguishable subclass, thrown before any network
 * I/O when no credentials are configured). Retries are logged to stderr only
 * (stdout is the MCP wire).
 */

const TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2; // extra attempts after the initial 429
const BASE_BACKOFF_MS = 1_000;

export class AircallClient {
  private readonly config: AircallConfig;

  constructor(config: AircallConfig = loadConfig()) {
    this.config = config;
  }

  getJson<T = unknown>(path: string): Promise<T> {
    return this.request(this.endpoint(path), "json") as Promise<T>;
  }

  getBuffer(url: string): Promise<ArrayBuffer> {
    return this.request(url, "buffer", false) as Promise<ArrayBuffer>;
  }

  private endpoint(path: string): string {
    const base = this.config.baseUrl.replace(/\/+$/, "");
    return `${base}/v1${path.startsWith("/") ? path : `/${path}`}`;
  }

  private authHeader(): string {
    const { apiId, apiToken, accessToken } = this.config;
    if (accessToken) return `Bearer ${accessToken}`;
    return `Basic ${Buffer.from(`${apiId}:${apiToken}`).toString("base64")}`;
  }

  private async request(
    url: string,
    kind: "json" | "buffer",
    withAuth = true,
  ): Promise<unknown> {
    if (!isConfigured(this.config)) throw new MissingCredentialsError();
    const headers: Record<string, string> = withAuth
      ? { Authorization: this.authHeader() }
      : {};
    let attempt = 0;
    for (;;) {
      attempt += 1;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetch(url, { headers, signal: controller.signal });
      } catch (err) {
        throw new AircallError(this.networkMessage(err, controller.signal));
      } finally {
        clearTimeout(timer);
      }
      if (res.status === 429 && attempt <= MAX_RETRIES) {
        const delay = this.retryDelay(res, attempt);
        console.error(
          `[aircall-mcp] 429 rate limited; retry ${attempt}/${MAX_RETRIES} in ${delay} ms`,
        );
        await new Promise<void>((resolve) => {
          setTimeout(resolve, delay);
        });
        continue;
      }
      if (!res.ok)
        throw new AircallError(mapStatusToMessage(res.status), res.status);
      return kind === "json" ? await res.json() : await res.arrayBuffer();
    }
  }

  private networkMessage(err: unknown, signal: AbortSignal): string {
    if (signal.aborted)
      return `Aircall unreachable — request timed out after ${TIMEOUT_MS / 1000} s`;
    const reason =
      err instanceof Error && err.message ? err.message : String(err);
    // undici hides the real failure (ECONNREFUSED/DNS/TLS) in err.cause
    const cause = err instanceof Error ? err.cause : undefined;
    const causeText = cause === undefined ? "" : describeError(cause);
    if (causeText)
      return `Aircall unreachable — ${reason} (cause: ${causeText})`;
    return `Aircall unreachable — ${reason}`;
  }

  private retryDelay(res: Response, attempt: number): number {
    const header = res.headers.get("retry-after");
    if (header !== null) {
      const seconds = Number(header);
      if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
      const date = Date.parse(header);
      if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
    }
    return BASE_BACKOFF_MS * 2 ** (attempt - 1);
  }
}
