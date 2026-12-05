import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AircallError } from "../src/errors.js";
import { getRecordingTool } from "../src/tools/get-recording.js";

const MP3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x05, 0x06, 0x07, 0x08]);
const basicAuth = `Basic ${Buffer.from("my-id:my-token").toString("base64")}`;
const API = "https://api.aircall.io";

function callJson(
  recording: string | null,
  voicemail: string | null = null,
): Response {
  return new Response(
    JSON.stringify({ call: { id: 812, recording, voicemail } }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function mp3(status = 200): Response {
  return new Response(MP3, { status });
}

function resultOf(part: { text: string }): { path: string; size: number } {
  return JSON.parse(part.text) as { path: string; size: number };
}

let fetchMock: ReturnType<typeof vi.fn>;
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "aircall-rec-"));
  process.env.AIRCALL_API_ID = "my-id";
  process.env.AIRCALL_API_TOKEN = "my-token";
  process.env.AIRCALL_RECORDING_DIR = dir;
  delete process.env.AIRCALL_ACCESS_TOKEN;
  delete process.env.AIRCALL_BASE_URL;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.AIRCALL_API_ID;
  delete process.env.AIRCALL_API_TOKEN;
  delete process.env.AIRCALL_RECORDING_DIR;
  fs.rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("get_recording", () => {
  it("downloads the call recording with the same auth and returns path + size", async () => {
    const url = "http://127.0.0.1:4100/recording/812.mp3?sig=abc";
    fetchMock.mockResolvedValueOnce(callJson(url)).mockResolvedValueOnce(mp3());
    const [part] = await getRecordingTool.handler({ call_id: 812 });
    const out = resultOf(part);
    expect(out.path).toBe(path.join(dir, "call-812.mp3"));
    expect(out.size).toBe(MP3.byteLength);
    expect(fs.readFileSync(out.path)).toEqual(Buffer.from(MP3));
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/v1/calls/812`);
    const [dlUrl, dlInit] = fetchMock.mock.calls[1];
    expect(dlUrl).toBe(url);
    expect((dlInit as RequestInit).headers).toEqual({
      Authorization: basicAuth,
    });
  });

  it("falls back to the voicemail when the call has no recording", async () => {
    const vm = "http://127.0.0.1:4100/voicemail/812.mp3";
    fetchMock
      .mockResolvedValueOnce(callJson(null, vm))
      .mockResolvedValueOnce(mp3());
    const [part] = await getRecordingTool.handler({ call_id: 812 });
    const out = resultOf(part);
    expect(fs.readFileSync(out.path)).toEqual(Buffer.from(MP3));
    expect(fetchMock.mock.calls[1][0]).toBe(vm);
  });

  it("errors cleanly when the call has neither recording nor voicemail", async () => {
    fetchMock.mockResolvedValueOnce(callJson(null, null));
    const err = (await getRecordingTool
      .handler({ call_id: 812 })
      .catch((e: unknown) => e)) as Error;
    expect(err.message).toBe("No recording available for call 812");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("re-fetches the call and retries once when the mp3 URL is expired (403)", async () => {
    const old = "http://127.0.0.1:4100/recording/812.mp3?sig=old";
    const fresh = "http://127.0.0.1:4100/recording/812.mp3?sig=fresh";
    fetchMock
      .mockResolvedValueOnce(callJson(old))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(callJson(fresh))
      .mockResolvedValueOnce(mp3());
    const [part] = await getRecordingTool.handler({ call_id: 812 });
    const out = resultOf(part);
    expect(out.size).toBe(MP3.byteLength);
    expect(fs.readFileSync(out.path)).toEqual(Buffer.from(MP3));
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      `${API}/v1/calls/812`,
      old,
      `${API}/v1/calls/812`,
      fresh,
    ]);
  });

  it("errors when the retried download also gets 403 (no second retry)", async () => {
    const old = "http://127.0.0.1:4100/recording/812.mp3?sig=old";
    const fresh = "http://127.0.0.1:4100/recording/812.mp3?sig=fresh";
    fetchMock
      .mockResolvedValueOnce(callJson(old))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(callJson(fresh))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    const err = (await getRecordingTool
      .handler({ call_id: 812 })
      .catch((e: unknown) => e)) as AircallError;
    expect(err).toBeInstanceOf(AircallError);
    expect(err.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("prefers the recording over the voicemail and writes call-<id>.mp3 with the exact size", async () => {
    fetchMock
      .mockResolvedValueOnce(
        callJson(
          "http://127.0.0.1:4100/recording/900.mp3",
          "http://127.0.0.1:4100/voicemail/900.mp3",
        ),
      )
      .mockResolvedValueOnce(mp3());
    const [part] = await getRecordingTool.handler({ call_id: 900 });
    const out = resultOf(part);
    expect(path.isAbsolute(out.path)).toBe(true);
    expect(out.path).toBe(path.join(dir, "call-900.mp3"));
    expect(fs.statSync(out.path).size).toBe(MP3.byteLength);
    expect(out.size).toBe(fs.statSync(out.path).size);
  });

  it("re-throws non-403 download failures without retrying", async () => {
    fetchMock
      .mockResolvedValueOnce(
        callJson("http://127.0.0.1:4100/recording/812.mp3"),
      )
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    const err = (await getRecordingTool
      .handler({ call_id: 812 })
      .catch((e: unknown) => e)) as AircallError;
    expect(err).toBeInstanceOf(AircallError);
    expect(err.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("re-throws non-Aircall download failures (broken body) without retrying", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("connection reset"));
      },
    });
    fetchMock
      .mockResolvedValueOnce(
        callJson("http://127.0.0.1:4100/recording/812.mp3"),
      )
      .mockResolvedValueOnce(new Response(body, { status: 200 }));
    const err = (await getRecordingTool
      .handler({ call_id: 812 })
      .catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(AircallError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
