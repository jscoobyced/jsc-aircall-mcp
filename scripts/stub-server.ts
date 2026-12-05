import http from "node:http";

// Dev-only stub of the Aircall Public API for manually exercising the MCP server
// (see plan/intent.md "Manual testing"). Point AIRCALL_BASE_URL at http://127.0.0.1:4100.
// No dependencies; run with `node scripts/stub-server.ts` (Node 26 strips the types
// natively). Not part of `pnpm build` and excluded from coverage.

const PORT = 4100;
const BASE = `http://127.0.0.1:${PORT}`;

// Three canned calls so every get_recording branch is exercisable:
// 812 has a recording, 813 has only a voicemail, 814 has neither.
// recording/voicemail URLs point at this stub itself, never at assets.aircall.io.
const CALLS: Record<number, object> = {
  812: {
    id: 812,
    sid: "CA1234567890",
    direct_link: "https://api.aircall.io/v1/calls/812",
    direction: "outbound",
    status: "done",
    missed_call_reason: null,
    started_at: 1584998199,
    answered_at: 1584998205,
    ended_at: 1584998210,
    duration: 11,
    voicemail: null,
    recording: `${BASE}/recording/812.mp3`,
    recording_short_url: "https://short-urls.aircall.io/v1/812",
    asset: null,
    raw_digits: "+1 800-123-4567",
    user: { id: 456, name: "John Doe", email: "john.doe@aircall.io" },
    contact: null,
    archived: false,
    number: { id: 1234, name: "French Office", digits: "+33 1 76 11 11 11" },
    comments: [],
    tags: [],
    teams: [],
  },
  813: {
    id: 813,
    sid: "CA1234567891",
    direct_link: "https://api.aircall.io/v1/calls/813",
    direction: "inbound",
    status: "done",
    missed_call_reason: "voicemail",
    started_at: 1584998300,
    answered_at: null,
    ended_at: 1584998330,
    duration: 30,
    voicemail: `${BASE}/voicemail/813.mp3`,
    voicemail_short_url: "https://short-urls.aircall.io/v1/813",
    asset: null,
    raw_digits: "+33 6 79 19 89 15",
    user: { id: 456, name: "John Doe", email: "john.doe@aircall.io" },
    contact: null,
    archived: false,
    number: { id: 1234, name: "French Office", digits: "+33 1 76 11 11 11" },
    comments: [],
    tags: [],
    teams: [],
  },
  814: {
    id: 814,
    sid: "CA1234567892",
    direct_link: "https://api.aircall.io/v1/calls/814",
    direction: "outbound",
    status: "done",
    missed_call_reason: null,
    started_at: 1584998400,
    answered_at: 1584998402,
    ended_at: 1584998409,
    duration: 7,
    voicemail: null,
    recording: null,
    asset: null,
    raw_digits: "+33 6 12 34 56 78",
    user: { id: 456, name: "John Doe", email: "john.doe@aircall.io" },
    contact: null,
    archived: false,
    number: { id: 1234, name: "French Office", digits: "+33 1 76 11 11 11" },
    comments: [],
    tags: [],
    teams: [],
  },
};

const SEARCH_RESPONSE = {
  meta: {
    count: 3,
    total: 3,
    current_page: 1,
    per_page: 20,
    next_page_link: null,
    previous_page_link: null,
  },
  calls: [CALLS[812], CALLS[813], CALLS[814]],
};

// Shape mirrors the api.md example (transcription only exists for the recorded call 812;
// other call ids 404, which exercises the "no transcription available" branch).
const TRANSCRIPTION_812 = {
  transcription: {
    id: 68271,
    call_id: 812,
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
  },
};

// Arbitrary binary stands in for the mp3 (a real frame is not needed).
const MP3_BYTES = new Uint8Array(512).map((_, i) => (i * 31 + 17) & 0xff);

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: object,
): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function sendMp3(res: http.ServerResponse): void {
  res.writeHead(200, {
    "content-type": "audio/mpeg",
    "content-length": MP3_BYTES.byteLength,
  });
  res.end(Buffer.from(MP3_BYTES));
}

const server = http.createServer((req, res) => {
  const path = new URL(req.url ?? "/", BASE).pathname;
  console.log(`${req.method} ${path}`);

  if (req.method !== "GET") {
    sendJson(res, 405, { error: "method not allowed" });
    return;
  }

  if (path === "/v1/calls/search") {
    sendJson(res, 200, SEARCH_RESPONSE);
    return;
  }

  const callMatch = /^\/v1\/calls\/(\d+)$/.exec(path);
  if (callMatch) {
    const call = CALLS[Number(callMatch[1])];
    if (call) {
      sendJson(res, 200, { call });
    } else {
      sendJson(res, 404, { error: "call not found" });
    }
    return;
  }

  const transMatch = /^\/v1\/calls\/(\d+)\/transcription$/.exec(path);
  if (transMatch) {
    if (Number(transMatch[1]) === 812) {
      sendJson(res, 200, TRANSCRIPTION_812);
    } else {
      sendJson(res, 404, { error: "transcription not found" });
    }
    return;
  }

  if (path === "/recording/812.mp3" || path === "/voicemail/813.mp3") {
    sendMp3(res);
    return;
  }

  sendJson(res, 404, { error: "not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Aircall stub listening on ${BASE}`);
});
