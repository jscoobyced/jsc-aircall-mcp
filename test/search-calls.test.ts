import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  searchCallsInput,
  searchCallsTool,
  SearchCallsArgs,
} from "../src/tools/search-calls.js";
import { AircallError, MissingCredentialsError } from "../src/errors.js";

// Canned response mirroring docs/aircall/api.md (Search Calls example).
const CANNED = {
  meta: {
    count: 2,
    total: 2,
    current_page: 1,
    per_page: 50,
    next_page_link: null,
    previous_page_link: null,
  },
  calls: [
    {
      id: 812,
      sid: "CA1234567890",
      direction: "outbound",
      status: "done",
      started_at: 1584998199,
      ended_at: 1584998210,
      duration: 11,
      voicemail: null,
      recording: "https://assets.aircall.io/recording/812.mp3?signature=x",
      raw_digits: "+1 800-123-4567",
      user: { id: 456, name: "John Doe" },
      contact: null,
      tags: [],
    },
    {
      id: 813,
      sid: "CA1234567891",
      direction: "inbound",
      status: "done",
      started_at: 1584998300,
      ended_at: 1584998330,
      duration: 30,
      voicemail: "https://assets.aircall.io/voicemail/813.mp3?signature=y",
      recording: null,
      raw_digits: "+33 6 79 19 89 15",
      user: { id: 456, name: "John Doe" },
      contact: null,
      tags: [{ id: 7 }],
    },
  ],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const ENV_KEYS = [
  "AIRCALL_API_ID",
  "AIRCALL_API_TOKEN",
  "AIRCALL_ACCESS_TOKEN",
  "AIRCALL_BASE_URL",
  "AIRCALL_RECORDING_DIR",
];

let savedEnv: Record<string, string | undefined>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  process.env.AIRCALL_API_ID = "my-id";
  process.env.AIRCALL_API_TOKEN = "my-token";
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

/** Parsed-args shape as the MCP SDK would hand it to the handler. */
const DEFAULT_ARGS: SearchCallsArgs = { order: "desc", page: 1, per_page: 50 };

describe("input schema", () => {
  it("accepts unix-seconds numbers and applies defaults (order=desc, page=1, per_page=50)", () => {
    const out = searchCallsInput.parse({ from: 1699999999, to: 1700000000 });
    expect(out.from).toBe(1699999999);
    expect(out.to).toBe(1700000000);
    expect(out.order).toBe("desc");
    expect(out.page).toBe(1);
    expect(out.per_page).toBe(50);
  });

  it("converts ISO 8601 from/to (full datetime and date-only) to unix seconds", () => {
    const out = searchCallsInput.parse({
      from: "2026-01-01T00:00:00Z",
      to: "2026-12-05T12:00:00Z",
    });
    expect(out.from).toBe(1767225600);
    expect(out.to).toBe(1796472000);
    expect(searchCallsInput.parse({ from: "2026-01-01" }).from).toBe(
      1767225600,
    );
  });

  it("rejects unparseable date strings, numeric strings and non-integer numbers", () => {
    for (const bad of ["not-a-date", "1699999999", 1.5, ""]) {
      const res = searchCallsInput.safeParse({ from: bad });
      expect(res.success, JSON.stringify(bad)).toBe(false);
      if (!res.success) expect(res.error.issues[0].path).toEqual(["from"]);
    }
  });

  it("validates order (enum, default desc) and direction (enum, optional)", () => {
    expect(searchCallsInput.parse({}).order).toBe("desc");
    expect(searchCallsInput.parse({ order: "asc" }).order).toBe("asc");
    expect(searchCallsInput.safeParse({ order: "sideways" }).success).toBe(
      false,
    );
    expect(searchCallsInput.parse({ direction: "inbound" }).direction).toBe(
      "inbound",
    );
    expect(searchCallsInput.parse({ direction: "outbound" }).direction).toBe(
      "outbound",
    );
    expect(searchCallsInput.safeParse({ direction: "internal" }).success).toBe(
      false,
    );
  });

  it("validates user_id (integer), phone_number (non-empty string), tags (integer array)", () => {
    expect(searchCallsInput.parse({ user_id: 456 }).user_id).toBe(456);
    expect(searchCallsInput.safeParse({ user_id: 4.5 }).success).toBe(false);
    expect(
      searchCallsInput.parse({ phone_number: "+1 800-123-4567" }).phone_number,
    ).toBe("+1 800-123-4567");
    expect(searchCallsInput.safeParse({ phone_number: "" }).success).toBe(
      false,
    );
    expect(searchCallsInput.parse({ tags: [7, 42] }).tags).toEqual([7, 42]);
    expect(searchCallsInput.safeParse({ tags: [1.5] }).success).toBe(false);
    expect(searchCallsInput.safeParse({ tags: ["x"] }).success).toBe(false);
  });

  it("enforces page >= 1 and per_page 1-50", () => {
    expect(searchCallsInput.parse({ page: 1 }).page).toBe(1);
    expect(searchCallsInput.safeParse({ page: 0 }).success).toBe(false);
    expect(searchCallsInput.safeParse({ page: 1.5 }).success).toBe(false);
    expect(searchCallsInput.parse({ per_page: 1 }).per_page).toBe(1);
    expect(searchCallsInput.parse({ per_page: 50 }).per_page).toBe(50);
    expect(searchCallsInput.safeParse({ per_page: 0 }).success).toBe(false);
    expect(searchCallsInput.safeParse({ per_page: 51 }).success).toBe(false);
  });
});

describe("search_calls handler", () => {
  it("exposes the MCP tool contract (name, description, schema)", () => {
    expect(searchCallsTool.name).toBe("search_calls");
    expect(searchCallsTool.description.length).toBeGreaterThan(20);
    expect(searchCallsInput.safeParse(DEFAULT_ARGS).success).toBe(true);
  });

  it("sends GET /v1/calls/search with defaults and omits unset filters", async () => {
    fetchMock.mockResolvedValueOnce(json(CANNED));
    const res = await searchCallsTool.handler(DEFAULT_ARGS);
    expect(res).toEqual(CANNED);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe(
      "https://api.aircall.io/v1/calls/search",
    );
    expect(url.searchParams.get("order")).toBe("desc");
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("per_page")).toBe("50");
    for (const key of ["from", "to", "direction", "user_id", "phone_number"]) {
      expect(url.searchParams.get(key)).toBeNull();
    }
    expect(url.searchParams.getAll("tags[]")).toEqual([]);
  });

  it("maps every supported filter to query params (unix seconds from/to, tags[] repeated)", async () => {
    fetchMock.mockResolvedValueOnce(json(CANNED));
    const args: SearchCallsArgs = {
      from: 1767225600,
      to: 1796472000,
      order: "asc",
      direction: "inbound",
      user_id: 456,
      phone_number: "+1 800-123-4567",
      tags: [7, 42],
      page: 2,
      per_page: 10,
    };
    await searchCallsTool.handler(args);
    const params = new URL(fetchMock.mock.calls[0][0]).searchParams;
    expect(params.get("from")).toBe("1767225600");
    expect(params.get("to")).toBe("1796472000");
    expect(params.get("order")).toBe("asc");
    expect(params.get("direction")).toBe("inbound");
    expect(params.get("user_id")).toBe("456");
    expect(params.get("phone_number")).toBe("+1 800-123-4567");
    expect(params.getAll("tags[]")).toEqual(["7", "42"]);
    expect(params.get("page")).toBe("2");
    expect(params.get("per_page")).toBe("10");
  });

  it("passes the response calls and meta through unmodified", async () => {
    fetchMock.mockResolvedValueOnce(json(CANNED));
    const res = await searchCallsTool.handler(DEFAULT_ARGS);
    expect(res.calls).toEqual(CANNED.calls);
    expect(res.meta).toEqual(CANNED.meta);
    expect(res.calls[0]).toMatchObject({
      id: 812,
      direction: "outbound",
      status: "done",
      started_at: 1584998199,
      recording: "https://assets.aircall.io/recording/812.mp3?signature=x",
    });
    expect(res.meta).toMatchObject({ count: 2, total: 2, current_page: 1 });
  });

  it("propagates API errors as AircallError (404)", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Not Found" }, 404));
    const err = (await searchCallsTool
      .handler(DEFAULT_ARGS)
      .catch((e) => e)) as AircallError;
    expect(err).toBeInstanceOf(AircallError);
    expect(err.status).toBe(404);
    expect(err.message).toMatch(/not found/);
  });

  it("propagates missing credentials before any network call", async () => {
    delete process.env.AIRCALL_API_ID;
    delete process.env.AIRCALL_API_TOKEN;
    const err = (await searchCallsTool
      .handler(DEFAULT_ARGS)
      .catch((e) => e)) as MissingCredentialsError;
    expect(err).toBeInstanceOf(MissingCredentialsError);
    expect(err.message).toBe(
      "Aircall credentials not configured — set AIRCALL_API_ID and AIRCALL_API_TOKEN",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
