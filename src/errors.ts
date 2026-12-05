/**
 * Error types and plain-text messages for Aircall API failures.
 * Every message is safe to surface verbatim to MCP clients (`isError: true`).
 */

export const MISSING_CREDENTIALS_MESSAGE =
  "Aircall credentials not configured — set AIRCALL_API_ID and AIRCALL_API_TOKEN";

export class AircallError extends Error {
  /** HTTP status for API responses; `undefined` for network/timeout failures. */
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "AircallError";
    this.status = status;
  }
}

/** Distinguishable subclass thrown before any network I/O when no credentials are configured. */
export class MissingCredentialsError extends AircallError {
  constructor() {
    super(MISSING_CREDENTIALS_MESSAGE);
    this.name = "MissingCredentialsError";
  }
}

/** Plain-text message for a non-OK HTTP status (429 only reaches here after retries). */
export function mapStatusToMessage(status: number): string {
  if (status === 400) return "Aircall: invalid request (400)";
  if (status === 401)
    return "Aircall: invalid credentials (401) — check AIRCALL_API_ID and AIRCALL_API_TOKEN";
  if (status === 403)
    return "Aircall: forbidden (403) — the feature may need an AI package, or a signed URL may have expired";
  if (status === 404) return "Aircall: not found (404)";
  if (status === 429) return "Aircall: rate limited (429) — retries exhausted";
  if (status >= 500) return `Aircall: server error (${status})`;
  return `Aircall: request failed (status ${status})`;
}

/** Plain-text message for any thrown value. */
export function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
