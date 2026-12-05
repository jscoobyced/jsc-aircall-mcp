import { z } from "zod";
import { AircallClient } from "../client.js";

/**
 * `search_calls` MCP tool — wraps `GET /v1/calls/search`.
 *
 * The `handler` receives already-parsed, validated args (the MCP SDK parses
 * them against `inputSchema` before calling) and resolves the API response
 * object `{ calls, meta }` **unmodified**. S9 serializes that object into the
 * MCP `tools/call` result content. On failure the client throws an
 * `AircallError` (or `MissingCredentialsError`) whose plain-text `message`
 * becomes the `isError` payload.
 */

/**
 * Accept a unix-seconds number or an ISO 8601 date-time string; normalize both
 * to unix seconds for the API. Unparseable strings and non-integer numbers are
 * rejected here (schema validation), never sent to the API.
 */
const unixSeconds = z.union([
  z.number().int(),
  z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "must be an ISO 8601 date-time string or unix seconds",
    })
    .transform((value) => Math.floor(Date.parse(value) / 1000)),
]);

export const searchCallsInput = z.object({
  from: unixSeconds.optional(),
  to: unixSeconds.optional(),
  order: z.enum(["asc", "desc"]).default("desc"),
  direction: z.enum(["inbound", "outbound"]).optional(),
  user_id: z.number().int().optional(),
  phone_number: z.string().min(1).optional(),
  tags: z.array(z.number().int()).optional(),
  page: z.number().int().min(1).default(1),
  per_page: z.number().int().min(1).max(50).default(50),
});

export type SearchCallsArgs = z.infer<typeof searchCallsInput>;

/** The `GET /v1/calls/search` response shape (see docs/aircall/api.md). */
export type SearchCallsResult = {
  calls: unknown[];
  meta: Record<string, unknown>;
};

/** Omitted optional params are not sent; defaults are always present. */
function buildQuery(args: SearchCallsArgs): string {
  const params = new URLSearchParams();
  if (args.from !== undefined) params.set("from", String(args.from));
  if (args.to !== undefined) params.set("to", String(args.to));
  params.set("order", args.order);
  if (args.direction !== undefined) params.set("direction", args.direction);
  if (args.user_id !== undefined) params.set("user_id", String(args.user_id));
  if (args.phone_number !== undefined)
    params.set("phone_number", args.phone_number);
  for (const tag of args.tags ?? []) params.append("tags[]", String(tag));
  params.set("page", String(args.page));
  params.set("per_page", String(args.per_page));
  return params.toString();
}

export const searchCallsTool = {
  name: "search_calls",
  description:
    "Search Aircall calls. Filter by creation date (from/to), direction (inbound/outbound), " +
    "user_id, phone_number, and tags (AND-matched: a call must carry every listed tag). " +
    "from/to accept ISO 8601 date-time strings or unix seconds. Results are ordered by created_at " +
    "(newest first by default) and paginated. Only six months of call history is searchable. " +
    "Returns the matching call objects plus the API's pagination meta " +
    "(count, total, current_page, per_page, next_page_link, previous_page_link).",
  inputSchema: searchCallsInput,
  handler: async (args: SearchCallsArgs): Promise<SearchCallsResult> => {
    const client = new AircallClient();
    return client.getJson<SearchCallsResult>(
      `/calls/search?${buildQuery(args)}`,
    );
  },
};
