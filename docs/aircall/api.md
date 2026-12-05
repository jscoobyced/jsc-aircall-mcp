# Aircall Public API — Notes

Source: https://developers.aircall.io/api-references (`#authentication`, `#call`)

Base URL: `https://api.aircall.io/v1` — HTTPS only.

## Authentication

Two methods: **OAuth** (for Technology Partners building an app for multiple Aircall companies) and **Basic Auth** (for an Aircall customer building for their own account). All endpoints behave the same under both.

### OAuth — Technology Partners

OAuth 2.0. Requires `client_id` and `client_secret` provided by Aircall (via the partner signup form), plus a partner-defined `install_uri` (HTTPS) and `redirect_uri` (HTTPS).

Key terms:

| Term                          | Description                                                                                                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `install_uri`                 | Loaded when an Admin starts installing the app. Must eventually forward to `https://dashboard.aircall.io/oauth/authorize?client_id=XX&redirect_uri=YY&response_type=code&scope=public_api&state=ZZ`. HTTPS. |
| `redirect_uri`                | Aircall sends the authorization `code` (or an error) here. HTTPS.                                                                                                                                           |
| `client_id` / `client_secret` | Provided by Aircall. Used in `/oauth/authorize` and in the `POST /v1/oauth/token` request.                                                                                                                  |
| `code`                        | Auth code from Aircall, **valid for 10 minutes**. Must be exchanged for an `access_token`.                                                                                                                  |
| `access_token`                | Bearer token for all Public API requests. **Does not expire** (see below).                                                                                                                                  |
| `state`                       | Optional, echoed back unchanged in `redirect_uri`; use it to prevent CSRF.                                                                                                                                  |

OAuth flow (partner steps):

1. Admin installs the app → popup loads `install_uri`.
2. Partner web server receives the `GET` on `install_uri` (settings page, etc.).
3. Server redirects to `https://dashboard.aircall.io/oauth/authorize?client_id=XX&redirect_uri=YY&response_type=code&scope=public_api&state=ZZ`.
4. Aircall shows the authorization window (only **Admin** users can install the integration; others are redirected to the download page). On consent, Aircall loads `redirect_uri` with a `code` param.
5. Partner server receives the `GET` on `redirect_uri` with `code`.
6. Partner sends `POST https://api.aircall.io/v1/oauth/token` (see below).
7. Aircall authenticates the request and returns an `access_token`.
8. Partner stores the `access_token` for later use.

#### Exchange the code for an access token

`POST https://api.aircall.io/v1/oauth/token`

Body params (all mandatory):

| Param           | Description                       |
| --------------- | --------------------------------- |
| `client_id`     | Aircall-provided `client_id`.     |
| `client_secret` | Aircall-provided `client_secret`. |
| `code`          | Authorization code from step 5.   |
| `redirect_uri`  | Your `redirect_uri`.              |
| `grant_type`    | Must be `authorization_code`.     |

```
Request
POST https://api.aircall.io/v1/oauth/token
{
  "client_id": YOUR_AIRCALL_CLIENT_ID,
  "client_secret": YOUR_AIRCALL_CLIENT_SECRET,
  "code": TMP_AUTHORIZATION_CODE,
  "redirect_uri": YOUR_REDIRECT_URI,
  "grant_type": "authorization_code"
}
```

```
Response
Status: 200 OK
{
  "access_token": "2d492d492d492d492d492d492d492d",
  "token_type": "Bearer",
  "created_at": 1585868617
}
```

Use it as a Bearer token in the `Authorization` header of every request:

```sh
curl -X GET https://api.aircall.io/v1/ping \
     -H "Authorization: Bearer {YOUR_ACCESS_TOKEN}"
```

```
Status: 200 OK
{ "ping": "pong" }
```

#### Renewing the token

The docs state the OAuth `access_token` **does not expire**, and there is **no refresh-token endpoint** documented. There is nothing to renew: exchange a fresh `code` (valid 10 minutes) via `POST /v1/oauth/token` only when starting a new authorization, and reuse the stored `access_token` indefinitely afterwards.

### Basic Auth — Aircall customers

Credentials: an `api_id` and an `api_token`. Create them in the Aircall Dashboard → Company **Settings** → **API Keys** → **Add a new API key**. Copy the `api_token` somewhere safe immediately: Aircall does not store it in plain text and it cannot be retrieved again.

Requests are authenticated with HTTP Basic Authentication:

1. Concatenate `api_id` and `api_token` with a single colon: `api_id:api_token`.
2. Base64-encode the result.
3. Send header `Authorization: Basic {ENCODED_STRING}`.

Prefer the `Authorization` header over putting credentials in the URL (`https://api_id:api_token@api.aircall.io`); the latter is not recommended (security) and not supported by some languages/platforms.

```sh
curl -X GET https://api.aircall.io/v1/ping \
     -H "Authorization: Basic {YOUR_ENCODED_STRING}"
```

```
Status: 200 OK
{ "ping": "pong" }
```

## Calls

Call object attributes relevant to downloading audio (full object also has `id`, `sid`/`call_uuid`, `direct_link`, `started_at`, `answered_at`, `ended_at`, `duration`, `status`, `direction`, `raw_digits`, `user`, `number`, `contact`, `tags`, `comments`, etc.):

| Attribute             | Description                                                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recording`           | If present, the **direct URL of the live recording (mp3)**. Valid for **1 hour only**. Live recording must be enabled per Number in the Aircall Dashboard. |
| `recording_short_url` | When `recording` is present, a short URL redirecting to it (`https://short-urls.aircall.io/v1/:uuid`). Valid for **3 hours only**.                         |
| `voicemail`           | If a voicemail was left (inbound calls only), the direct URL of the voicemail (mp3). Valid for **1 hour only**.                                            |
| `voicemail_short_url` | Short URL for the voicemail, valid for **3 hours only**.                                                                                                   |

So the download flow is: search/retrieve the call → take `recording` (or `voicemail`) → GET that mp3 URL within its validity window (it expires, so fetch the call fresh and download quickly).

### Search Calls

`GET https://api.aircall.io/v1/calls/search`

Search calls by query params. Only **six months** of history is available (contact Aircall support for a one-time export beyond that). Up to **10,000 calls** are retrievable via pagination; beyond that, narrow the window with `from`. Note: for a call transferred between numbers A and B, the call appears when filtering by B, not by A.

Query params:

| Param                 | Type    | Description                                                                |
| --------------------- | ------- | -------------------------------------------------------------------------- |
| `from`                | String  | Minimal creation date (UNIX timestamp).                                    |
| `to`                  | String  | Maximal creation date (UNIX timestamp).                                    |
| `order`               | String  | Order by `created_at`: `asc` (default) or `desc`.                          |
| `direction`           | String  | `inbound` or `outbound`.                                                   |
| `user_id`             | Integer | ID of the User who made or received the calls.                             |
| `phone_number`        | String  | The calling or receiving phone number.                                     |
| `tags`                | Array   | Array of Tag IDs; matched with `AND` (call must have **all** listed tags). |
| `fetch_contact`       | Boolean | When `true`, adds contact details in the response.                         |
| `fetch_short_urls`    | Boolean | When `true`, adds short URLs in the response.                              |
| `fetch_call_timeline` | Boolean | When `true`, returns `ivr_options_selected` at the call level.             |
| `fetch_aiva_conv`     | Boolean | When `true`, returns `ai_voice_agents` at the call level.                  |

Plus standard pagination params: `page` (default 1) and `per_page` (default 20, max 50); page info is in the `meta` object (`count`, `total`, `current_page`, `per_page`, `next_page_link`, `previous_page_link`).

Example:

```
Request
GET https://api.aircall.io/v1/calls/search?from=1584998199&to=1585598199&direction=outbound&user_id=456&order=desc
```

```
Response
Status: 200 OK
{
  "meta": {
    "count": 3,
    "total": 2,
    "current_page": 1,
    "per_page": 20,
    "next_page_link": null,
    "previous_page_link": null
  },
  "calls": [
    {
      "id": 812,
      "sid": "CA1234567890",
      "direct_link": "https://api.aircall.io/v1/calls/812",
      "direction": "outbound",
      "status": "done",
      "missed_call_reason": null,
      "started_at": 1584998199,
      "answered_at": 1584998205,
      "ended_at": 1584998210,
      "duration": 11,
      "voicemail": null,
      "recording": "https://assets.aircall.io/recording/812.mp3?signature=...",
      "recording_short_url": "https://short-urls.aircall.io/v1/:uuid",
      "asset": null,
      "raw_digits": "+1 800-123-4567",
      "user": { "id": 456, "name": "John Doe", "email": "john.doe@aircall.io", "...": "..." },
      "contact": null,
      "archived": false,
      "number": { "id": 1234, "name": "French Office", "digits": "+33 1 76 11 11 11", "...": "..." },
      "comments": [...],
      "tags": [...],
      "teams": [...]
    },
    { "...": "..." }
  ]
}
```

### Retrieve a Call

`GET https://api.aircall.io/v1/calls/:id`

Retrieves one call by its ID (duration, direction, status, timestamps, comments, tags, recording URLs, …). For real-time call data, Aircall recommends the `call.*` Webhook events instead.

Params:

| Param                 | Type           | Description                                                    |
| --------------------- | -------------- | -------------------------------------------------------------- |
| `id`                  | Integer (path) | Unique identifier for the Call.                                |
| `fetch_contact`       | Boolean        | When `true`, adds contact details in the response.             |
| `fetch_short_urls`    | Boolean        | When `true`, adds short URLs in the response.                  |
| `fetch_call_timeline` | Boolean        | When `true`, returns `ivr_options_selected` at the call level. |
| `fetch_aiva_conv`     | Boolean        | When `true`, returns `ai_voice_agents` at the call level.      |

Example:

```
Request
GET https://api.aircall.io/v1/calls/812
```

```
Response
Status: 200 OK
{
  "call": {
    "id": 812,
    "sid": "CA1234567890",
    "direct_link": "https://api.aircall.io/v1/calls/812",
    "direction": "outbound",
    "status": "done",
    "missed_call_reason": null,
    "started_at": 1584998199,
    "answered_at": 1584998205,
    "ended_at": 1584998210,
    "duration": 11,
    "voicemail": null,
    "recording": "https://assets.aircall.io/recording/812.mp3?signature=...",
    "recording_short_url": "https://short-urls.aircall.io/v1/:uuid",
    "asset": null,
    "raw_digits": "+1 800-123-4567",
    "user": { "id": 456, "name": "John Doe", "email": "john.doe@aircall.io", "...": "..." },
    "contact": null,
    "archived": false,
    "number": { "id": 1234, "name": "French Office", "digits": "+33 1 76 11 11 11", "...": "..." },
    "comments": [...],
    "tags": [...],
    "teams": [...]
  }
}
```

### Downloading a call recording (mp3)

1. Find the call ID with [Search Calls](#search-calls) (e.g. by `phone_number` + `from`/`to`), or use an ID from a Webhook event.
2. `GET /v1/calls/:id` (or use the call object from the search response).
3. Read `recording` (live-call recording mp3) or `voicemail` (voicemail mp3, inbound only). If `recording` is `null`, the call has no recording (recording must be enabled on the Number, and the call may predate it).
4. `GET` that mp3 URL directly **without** an `Authorization` header — the link is signed and self-authenticating, and S3 returns 400 when an auth header accompanies the query-string signature. The link is also **time-limited** (1 hour for the direct URL, 3 hours for the short URL), so retrieve the call and download in the same run — if the URL has expired, re-fetch the call to get a fresh signed URL.

```sh
# e.g. after GET /v1/calls/812 returns call.recording
curl -X GET "https://assets.aircall.io/recording/812.mp3?signature=..." \
     -o call-812.mp3
```

### Retrieve a Transcription

`GET https://api.aircall.io/v1/calls/:call_id/transcription`

Retrieves the transcription of a call **after the call has ended**. The response contains only the transcription — no call details (use the Calls endpoints for those). Transcription is an AI feature: only calls for which a transcription has been generated return data, and the `transcription.created` webhook event (only sent to companies on an Aircall AI package) notifies when one becomes available.

Params:

| Param     | Type           | Description                                                                                                                                                                                   |
| --------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `call_id` | Integer (path) | Unique identifier for the Call.                                                                                                                                                               |
| `mode`    | String         | Transcription mode: `async` or `realtime`. `realtime` returns, at the end of the call, the transcription generated for the agent during the call, and requires the **AI Assist Pro** package. |

Status codes: `200` success · `400` validation error (invalid `call_id`) · `403` company not active / not verified · `404` transcription not found · `500` internal server error.

Example:

```
Request
GET https://api.aircall.io/v1/calls/5237603/transcription
```

```
Response
Status: 200 OK
{
  "transcription": {
    "id": 68271,
    "call_id": 5237603,
    "call_created_at": "2024-07-26T13:30:54.000Z",
    "type": "call",
    "content": {
      "language": "en",
      "utterances": [
        {
          "start_time": 12.54,
          "end_time": 13.8,
          "text": "Okay,",
          "participant_type": "external",
          "phone_number": "+33679198915"
        },
        {
          "start_time": 238.08,
          "end_time": 239.48,
          "text": "Okay, I guess that's enough.",
          "participant_type": "internal",
          "user_id": 123
        }
      ]
    }
  }
}
```

Notes:

- `type` is `call` or `voicemail`.
- `utterances[].participant_type` is `internal` (carries `user_id`), `external` (carries `phone_number`), or `ai_voice_agent`.
- The former dedicated endpoint `GET /v1/calls/:call_id/realtime_transcription` is deprecated (deadline 31-03-2026); use `mode=realtime` on this endpoint instead.
