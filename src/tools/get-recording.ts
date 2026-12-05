import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { AircallClient } from "../client.js";
import { loadConfig } from "../config.js";
import { AircallError } from "../errors.js";

/**
 * `get_recording` — downloads a call's audio to a local mp3 file.
 *
 * Flow: `GET /v1/calls/:id` → `call.recording`, else `call.voicemail` → GET the
 * mp3 URL with no auth header (the signed URL is self-authenticating) → write
 * `<recordingDir>/call-<id>.mp3` → return the local path + byte size. A 403 on
 * the mp3 GET (expired signed URL)
 * re-fetches the call once for a fresh URL and retries the download once.
 */

const inputSchema = z.object({
  call_id: z.number().int().positive(),
});

export type GetRecordingInput = z.infer<typeof inputSchema>;

/** One MCP text content part (SDK `TextContent`). */
export interface TextContent {
  type: "text";
  text: string;
}

/** Fields of the Aircall `call` object relevant to downloading audio. */
interface CallAudio {
  recording?: string | null;
  voicemail?: string | null;
}

async function audioUrl(
  client: AircallClient,
  callId: number,
): Promise<string> {
  const { call } = await client.getJson<{ call: CallAudio }>(
    `/calls/${callId}`,
  );
  const url = call.recording ?? call.voicemail;
  if (!url) throw new Error(`No recording available for call ${callId}`);
  return url;
}

async function downloadMp3(
  client: AircallClient,
  callId: number,
): Promise<ArrayBuffer> {
  const url = await audioUrl(client, callId);
  try {
    return await client.getBuffer(url);
  } catch (err) {
    if (!(err instanceof AircallError && err.status === 403)) throw err;
    console.error(
      `[aircall-mcp] call ${callId}: signed URL expired (403); retrying with a fresh URL`,
    );
    return client.getBuffer(await audioUrl(client, callId));
  }
}

export const getRecordingTool = {
  name: "get_recording",
  description:
    "Download the audio of an Aircall call as a local mp3 file — the call's recording, or its voicemail when there is no recording. Returns the local file path and the number of bytes written. Re-fetches the call once and retries the download if the signed URL has expired (403). Fails cleanly when the call has no audio.",
  inputSchema,
  handler: async (args: GetRecordingInput): Promise<TextContent[]> => {
    const config = loadConfig();
    const client = new AircallClient(config);
    const buffer = await downloadMp3(client, args.call_id);
    const filePath = path.join(config.recordingDir, `call-${args.call_id}.mp3`);
    await mkdir(config.recordingDir, { recursive: true });
    await writeFile(filePath, new Uint8Array(buffer));
    return [
      {
        type: "text",
        text: JSON.stringify({ path: filePath, size: buffer.byteLength }),
      },
    ];
  },
};
