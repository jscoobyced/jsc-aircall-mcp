import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AircallError, MissingCredentialsError } from "../src/errors.js";
import {
  getTranscriptInputSchema,
  getTranscriptTool,
} from "../src/tools/get-transcript.js";

// Mirrors the api.md example for GET /v1/calls/:id/transcription.
const transcription = {
  id: 68271,
  call_id: 5237603,
  call_created_at: "2024-07-26T13:30:54.000Z",
  type: "call",
  content: {
    language: "en",
    utterances: [
      {
        start_time: 12.54,
        end_time: 13.8,
        text: "Okay,",
        participant_type: "external",
        phone_number: "+33679198915",
      },
      {
        start_time: 238.08,
        end_time: 239.48,
        text: "Okay, I guess that's enough.",
        participant_type: "internal",
        user_id: 123,
      },
    ],
  },
};

const basicAuth = `Basic ${Buffer.from("my-id:my-token").toString("base64")}`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("AIRCALL_API_ID", "my-id");
  vi.stubEnv("AIRCALL_API_TOKEN", "my-token");
  vi.stubEnv("AIRCALL_ACCESS_TOKEN", "");
  vi.stubEnv("AIRCALL_BASE_URL", "https://api.aircall.io");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("get_transcript success", () => {
  it("requests the transcription endpoint with mode=async and Basic auth, and passes the transcription object through unmodified", async () => {
    fetchMock.mockResolvedValueOnce(json({ transcription }));
    const parts = await getTranscriptTool.handler({ call_id: 5237603 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://api.aircall.io/v1/calls/5237603/transcription?mode=async",
    );
    expect((init as RequestInit).headers).toEqual({
      Authorization: basicAuth,
    });
    expect(parts).toHaveLength(1);
    expect(parts[0].type).toBe("text");
    expect(JSON.parse(parts[0].text)).toEqual(transcription);
  });
});

describe("get_transcript failures", () => {
  it("maps a 404 to a clean no-transcription-available error", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Not Found" }, 404));
    const err = (await getTranscriptTool
      .handler({ call_id: 999 })
      .catch((e) => e)) as AircallError;
    expect(err).toBeInstanceOf(AircallError);
    expect(err.message).toBe(
      "No transcription available for call 999 — AI transcription may not be enabled for this company, or it may not have been generated yet",
    );
  });

  it("surfaces the S2 forbidden message for a 403 (no AI package / not active)", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Forbidden" }, 403));
    const err = (await getTranscriptTool
      .handler({ call_id: 5237603 })
      .catch((e) => e)) as AircallError;
    expect(err).toBeInstanceOf(AircallError);
    expect(err.status).toBe(403);
    expect(err.message).toBe(
      "Aircall: forbidden (403) — the feature may need an AI package, or a signed URL may have expired",
    );
  });

  it("propagates missing credentials before any network call", async () => {
    vi.stubEnv("AIRCALL_API_ID", "");
    vi.stubEnv("AIRCALL_API_TOKEN", "");
    vi.stubEnv("AIRCALL_ACCESS_TOKEN", "");
    await expect(
      getTranscriptTool.handler({ call_id: 1 }),
    ).rejects.toBeInstanceOf(MissingCredentialsError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("get_transcript tool object", () => {
  it("exposes the MCP name, a description and a schema that requires a positive-integer call_id", () => {
    expect(getTranscriptTool.name).toBe("get_transcript");
    expect(getTranscriptTool.description).toMatch(/transcription/i);
    expect(
      getTranscriptInputSchema.safeParse({ call_id: 5237603 }).success,
    ).toBe(true);
    for (const bad of [
      {},
      { call_id: "5237603" },
      { call_id: 1.5 },
      { call_id: -1 },
      { call_id: null },
    ]) {
      expect(getTranscriptInputSchema.safeParse(bad).success).toBe(false);
    }
  });
});
