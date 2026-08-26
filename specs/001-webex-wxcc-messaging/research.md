# Research: Webex to WxCC Messaging Middleware

## Decision: Official OpenAPI files govern external payloads

**Rationale**: The Webex OpenAPI repository is the project constitution's required source of
truth and contains endpoint definitions, request/response schemas, and auth declarations.
The raw files are:

- https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
- https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json

**Alternatives considered**: Using only rendered developer pages or the lab examples was
rejected because rendered pages can omit schema details and lab examples may be outdated.

## Decision: Use Node.js 26 and minimal direct integrations

**Rationale**: Node.js 26 is an explicit project constraint. Native `fetch` avoids an
unnecessary HTTP abstraction; a small WebSocket client and schema validator cover the bridge
and validation requirements without a plugin architecture.

**Alternatives considered**: A broad SDK or generated client was rejected for this POC until
the official schemas and generated surface are proven necessary.

## Decision: Use an in-memory conversation map

**Rationale**: Clarification selected single-process memory only. Key by Webex conversation ID
and retain task ID, lifecycle status, closure-notice state, and processed event/message IDs.
Restart recovery and multi-instance locking are explicitly out of scope.

**Alternatives considered**: A database or distributed lock would add complexity contrary to
the POC scope.

## Decision: Validate HTTPS service roots without URL paths

**Rationale**: The approved clarification allows hosted service endpoints such as
`https://api.example.com`, while rejecting paths, queries, fragments, and non-HTTPS roots.
Bridge websocket roots use the secure websocket equivalent as required by the bridge deployment.

**Alternatives considered**: Restricting roots to registrable domains only was rejected because
it would prevent valid service-specific hosts.

## Decision: Webex endpoints

The official Messaging specification defines `GET /messages/{messageId}` for retrieving one
message and `POST /messages` for sending a message. People lookup uses `GET /people` with
`email` or `displayName`, or `GET /people/{personId}`. The API host is
`https://webexapis.com/v1`.

**Rationale**: The inbound event supplies a message ID; retrieving the canonical message
before task mutation prevents relying on event shortcuts. People lookup supplies the
`personEmail` and `displayName` required by the lab mapping.

## Decision: WxCC task endpoints and schemas

The published Contact Center specification defines:

- `POST /v2/tasks` with `CreateTaskRequestV2`, returning `201` with task data.
- `POST /v2/tasks/{taskId}/messages` with `TaskMessageRequest`, returning `202`.
- `Authorization` is required on both operations.

For text-only custom messaging, use the official `channelType: customMessaging`,
`channelParams.type: text`, and message fields `aliasId`, `text`, and epoch-millisecond
`timestamp`. Append uses `mediaType: customMessaging` and the same official message shape.

**Rationale**: These schemas match the explicit `/v2/tasks` requirement without local DTO
fields.

**Alternatives considered**: The older rendered `/v1/...` documentation URLs were rejected
as the implementation contract when the published file provides `/v2` paths.

## Decision: Refresh-token authentication

Use `POST https://webexapis.com/v1/access_token` with
`grant_type=refresh_token`, `client_id`, `client_secret`, and `refresh_token` as
`application/x-www-form-urlencoded`. Securely retain any replacement refresh token returned.
The bot uses a separate static token.

## Decision: BYOC2 and bridge processing

Validate the complete WxCC event against the official BYOC2 schema before business logic.
Use `data.direction` for lifecycle events and `data.messageDirection` for task-message
events. Only inbound events mutate state or trigger Webex ingest. The bridge uses the
pair-scoped socket and webhook paths in `docs/hook-to-socket-spec.md`, preserves FIFO per
pair, and does not replay rejected events.

## Decision: Use event-family-specific BYOC2 webhook shapes

The supplied Webex webhook detail document `C:\Users\kevsimps\Downloads\webhooks-cc.md` is the
authoritative shape source for the BYOC2 webhook events used by this lab. The published Contact
Center OpenAPI file remains authoritative for task API request/response contracts. Each event
family must be validated independently rather than through one shared required-field list.

Confirmed families and rules:

- `task:new`, `task:connect`, `task:connected`, and `task:ended` use the common task lifecycle
  shape: `taskId`, `origin`, `destination`, `direction`, `channelType`, and integer
  `createdTime`; `outboundType` is optional. `channel` is not listed for these events.
- `task:failed` requires `taskId` and `createdTime`; `origin`, `destination`, `direction`,
  `channelType`, `mediaMgr`, `reason`, `errorMessage`, and `failureType` are optional.
- `task-message:appended` requires `taskId` and `messageDirection`; routing fields, `createdTime`,
  `eventDetails`, and `channelParams` are optional.
- `task-message:append-failed` requires `taskId` and `messageDirection`; routing fields,
  `createdTime`, `channelParams`, `reason`, and `errorMessage` are optional.
- Asset-level outbound `task-message:appended` events include `messageDirection: OUTBOUND` and
  may include `senderType`, `senderId`, and attachment fields. These must be accepted for
  direction filtering but never sent to Webex.
- `comciscotimestamp` is documented as a string containing epoch milliseconds. `createdTime` is
  documented as an integer where present. The boundary validator may accept the observed numeric
  string representation for `createdTime` only if it rejects empty/non-numeric values.

**Rationale**: A single overly broad required-field schema caused a valid `task:new` webhook to
be rejected for missing `data.channel`, leaving the conversation permanently pending. Per-family
schemas preserve strict validation of routing-critical fields without inventing requirements.

**Alternatives considered**: Requiring every field shown in the richest representative example
was rejected because examples cover different event sources and success/failure conditions, not a
single universal contract. Treating the payload as unvalidated was rejected by Constitution I and
FR-008.

## Deviations requiring record

1. The lab guide links to older `/v1/...` WxCC documentation while the published contract
   exposes `/v2/tasks` and `/v2/tasks/{taskId}/messages`; record this documentation-version
   difference in `deviations.md`.
2. The lab's `origin.id = personEmail` and `origin.name = displayName` are application
   mapping rules, not Webex Message schema fields; record them as an approved mapping.
3. An intermediate planning decision required registrable domains only, but the approved
   clarification allows HTTPS service subdomains; record the broader configuration rule.
