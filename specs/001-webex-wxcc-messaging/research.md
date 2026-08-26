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

## Decision: Validate registrable HTTPS root domains only

**Rationale**: The planning input tightens the earlier clarification to top-level domain
values only. Configuration accepts an HTTPS registrable domain such as
`https://example.com`, with no service subdomain, path, query, or fragment. Bridge websocket
roots use the secure websocket equivalent as required by the bridge deployment.

**Alternatives considered**: Allowing arbitrary service subdomains was rejected as broader
than the current configuration requirement.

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

## Deviations requiring record

1. The lab guide links to older `/v1/...` WxCC documentation while the published contract
   exposes `/v2/tasks` and `/v2/tasks/{taskId}/messages`; record this documentation-version
   difference in `deviations.md`.
2. The lab's `origin.id = personEmail` and `origin.name = displayName` are application
   mapping rules, not Webex Message schema fields; record them as an approved mapping.
3. The prior spec clarification allowed service subdomains, while this planning input
   requires registrable top-level-domain roots only; record the narrowed configuration rule.
