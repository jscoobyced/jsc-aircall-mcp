import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AircallClient } from "../src/client.js";
import { AircallConfig } from "../src/config.js";
import { AircallError, MissingCredentialsError } from "../src/errors.js";

const basicConfig: AircallConfig = {
  apiId: "my-id",
  apiToken: "my-token",
  recordingDir: "/tmp/recs",
  baseUrl: "https://api.aircall.io",
};
const basicAuth = `Basic ${Buffer.from("my-id:my-token").toString("base64")}`;

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("auth + URLs", () => {
  it("sends Basic base64(api_id:api_token) and appends /v1 to the default host", async () => {
    fetchMock.mockResolvedValueOnce(json({ ping: "pong" }));
    const out = await new AircallClient(basicConfig).getJson(
      "/calls/search?page=1",
    );
    expect(out).toEqual({ ping: "pong" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.aircall.io/v1/calls/search?page=1");
    expect((init as RequestInit).headers).toEqual({ Authorization: basicAuth });
  });

  it("sends Bearer when an access token is set (even alongside Basic creds)", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    await new AircallClient({ ...basicConfig, accessToken: "tok-123" }).getJson(
      "/calls",
    );
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.headers).toEqual({ Authorization: "Bearer tok-123" });
  });

  it("honors AIRCALL_BASE_URL overrides and normalizes trailing slashes / bare paths", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    const client = new AircallClient({
      ...basicConfig,
      baseUrl: "http://127.0.0.1:4100/",
    });
    await client.getJson("calls/812");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://127.0.0.1:4100/v1/calls/812",
    );
  });

  it("fetches absolute URLs as-is without an auth header (signed recording URL)", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    fetchMock.mockResolvedValueOnce(new Response(bytes, { status: 200 }));
    const buf = await new AircallClient(basicConfig).getBuffer(
      "http://127.0.0.1:4100/recording/812.mp3",
    );
    expect(new Uint8Array(buf)).toEqual(bytes);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:4100/recording/812.mp3");
    expect((init as RequestInit).headers).toEqual({});
  });
});

describe("failures", () => {
  it.each([
    [400, /invalid request/],
    [401, /invalid credentials/],
    [403, /forbidden/],
    [404, /not found/],
    [500, /server error \(500\)/],
    [503, /server error \(503\)/],
    [418, /status 418/],
  ] as [number, RegExp][])(
    "maps status %i to the plain-text error",
    async (status, pattern) => {
      fetchMock.mockResolvedValueOnce(json({ error: "x" }, status));
      const err = (await new AircallClient(basicConfig)
        .getJson("/calls")
        .catch((e) => e)) as AircallError;
      expect(err).toBeInstanceOf(AircallError);
      expect(err.status).toBe(status);
      expect(err.message).toMatch(pattern);
    },
  );

  it("throws MissingCredentialsError with the exact message and never calls fetch", async () => {
    const client = new AircallClient({
      recordingDir: "/tmp/recs",
      baseUrl: "https://api.aircall.io",
    });
    await expect(client.getJson("/calls")).rejects.toThrow(
      "Aircall credentials not configured — set AIRCALL_API_ID and AIRCALL_API_TOKEN",
    );
    await expect(client.getBuffer("http://x/y.mp3")).rejects.toBeInstanceOf(
      MissingCredentialsError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("times out after 30 s and reports Aircall unreachable", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    );
    const pending = new AircallClient(basicConfig).getJson("/calls");
    void pending.catch(() => {}); // handle rejection early; asserted below
    await vi.advanceTimersByTimeAsync(29_999);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).rejects.toThrow(
      "Aircall unreachable — request timed out after 30 s",
    );
  });

  it("maps network/DNS failures to unreachable without retrying", async () => {
    fetchMock.mockRejectedValueOnce(
      new Error("getaddrinfo ENOTFOUND api.aircall.io"),
    );
    const err = (await new AircallClient(basicConfig)
      .getJson("/calls")
      .catch((e) => e)) as AircallError;
    expect(err.message).toBe(
      "Aircall unreachable — getaddrinfo ENOTFOUND api.aircall.io",
    );
    expect(err.status).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("appends the underlying undici cause to 'fetch failed' (Windows/corporate networks)", async () => {
    const err = new TypeError("fetch failed");
    err.cause = new Error("connect ECONNREFUSED 127.0.0.1:4100");
    fetchMock.mockRejectedValueOnce(err);
    await expect(
      new AircallClient(basicConfig).getJson("/calls"),
    ).rejects.toThrow(
      "Aircall unreachable — fetch failed (cause: connect ECONNREFUSED 127.0.0.1:4100)",
    );
  });

  it("reports non-Error rejections as unreachable", async () => {
    fetchMock.mockRejectedValueOnce("boom-string");
    await expect(
      new AircallClient(basicConfig).getJson("/calls"),
    ).rejects.toThrow("Aircall unreachable — boom-string");
  });

  it("reports Errors with an empty message as unreachable", async () => {
    fetchMock.mockRejectedValueOnce(new Error(""));
    await expect(
      new AircallClient(basicConfig).getJson("/calls"),
    ).rejects.toThrow("Aircall unreachable — Error");
  });
});

describe("429 retries", () => {
  it("retries up to 2 extra times with 1s then 2s exponential backoff", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({}, 429))
      .mockResolvedValueOnce(json({}, 429))
      .mockResolvedValueOnce(json({ ok: true }));
    const pending = new AircallClient(basicConfig).getJson("/calls");
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1); // first backoff (1s) not done yet
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledTimes(2); // second backoff (2s) not done yet
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await expect(pending).resolves.toEqual({ ok: true });
  });

  it("fails after 2 extra attempts when 429 keeps coming", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({}, 429))
      .mockResolvedValueOnce(json({}, 429))
      .mockResolvedValueOnce(json({}, 429));
    const pending = new AircallClient(basicConfig).getJson("/calls");
    void pending.catch(() => {}); // handle rejection early; asserted below
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(2_000);
    const err = (await pending.catch((e) => e)) as AircallError;
    expect(err).toBeInstanceOf(AircallError);
    expect(err.status).toBe(429);
    expect(err.message).toMatch(/rate limited/);
    expect(fetchMock).toHaveBeenCalledTimes(3); // initial + 2 extra, no more
  });

  it("honors Retry-After seconds over exponential backoff", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({}, 429, { "retry-after": "7" }))
      .mockResolvedValueOnce(json({ ok: true }));
    const pending = new AircallClient(basicConfig).getJson("/calls");
    await vi.advanceTimersByTimeAsync(6_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await expect(pending).resolves.toEqual({ ok: true });
  });

  it("honors Retry-After as an HTTP date", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
    fetchMock
      .mockResolvedValueOnce(
        json({}, 429, { "retry-after": "Fri, 05 Dec 2026 12:00:10 GMT" }),
      )
      .mockResolvedValueOnce(json({ ok: true }));
    const pending = new AircallClient(basicConfig).getJson("/calls");
    await vi.advanceTimersByTimeAsync(9_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await expect(pending).resolves.toEqual({ ok: true });
  });

  it("falls back to exponential backoff for an unparsable Retry-After", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({}, 429, { "retry-after": "soon" }))
      .mockResolvedValueOnce(json({ ok: true }));
    const pending = new AircallClient(basicConfig).getJson("/calls");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await expect(pending).resolves.toEqual({ ok: true });
  });
});
