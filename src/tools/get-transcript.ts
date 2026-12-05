import { z } from "zod";
import { AircallClient } from "../client.js";
import { AircallError } from "../errors.js";

/**
 * `get_transcript` MCP tool — fetches the AI-generated transcription of a call
 * via `GET /v1/calls/:id/transcription?mode=async` (`mode=async` hardcoded;
 * `realtime` needs the AI Assist Pro package and is out of scope) and returns
 * the transcription object unmodified. See `docs/aircall/api.md`,
 * "Retrieve a Transcription".
 */

export const getTranscriptInputSchema = z.object({
  call_id: z.number().int().positive().describe("Aircall call ID"),
});

export type GetTranscriptArgs = z.infer<typeof getTranscriptInputSchema>;

type TextPart = { type: "text"; text: string };

export const getTranscriptTool = {
  name: "get_transcript",
  description:
    "Fetch the AI-generated transcription of an Aircall call (always async mode). Returns the transcription object as-is: language, type (call or voicemail), and timestamped utterances with speaker info. Only works after the call has ended and Aircall has generated a transcription.",
  inputSchema: getTranscriptInputSchema,
  handler: async (args: GetTranscriptArgs): Promise<TextPart[]> => {
    const { call_id } = args;
    let transcription: unknown;
    try {
      const body = await new AircallClient().getJson<{
        transcription: unknown;
      }>(`/calls/${call_id}/transcription?mode=async`);
      transcription = body.transcription;
    } catch (err) {
      if (err instanceof AircallError && err.status === 404) {
        throw new AircallError(
          `No transcription available for call ${call_id} — AI transcription may not be enabled for this company, or it may not have been generated yet`,
        );
      }
      throw err;
    }
    return [{ type: "text", text: JSON.stringify(transcription, null, 2) }];
  },
};
