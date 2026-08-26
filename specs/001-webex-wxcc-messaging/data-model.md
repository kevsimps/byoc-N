# Data Model: Webex to WxCC Messaging Middleware

## ConversationState

In-memory value stored in `Map<WebexConversationId, ConversationState>`.

| Field | Description | Validation |
|---|---|---|
| `conversationId` | Stable Webex conversation/room identifier | Non-empty string |
| `taskId` | Current WxCC task identifier, when one exists | UUID from official response/event |
| `status` | Current lifecycle state | `unknown`, `open`, `closed`, `failed` |
| `closureNoticeSent` | Whether the fixed post-closure notice was sent | Boolean |
| `processedEventIds` | Recently handled bridge/Webex/WxCC IDs | Stable IDs; bounded in-memory set |
| `processedMessageIds` | Webex message IDs already mutated | Stable IDs; bounded in-memory set |
| `updatedAt` | Last state transition time | ISO timestamp |

Relationships: one Webex conversation has at most one open WxCC task in this process.

## WebexMessage

Canonical message retrieved from `GET /v1/messages/{messageId}`.

Required business attributes are the message ID, conversation/room ID, sender person ID or
email, sender display name when available, text content, and creation timestamp. The
implementation MUST preserve only fields needed for routing, identity, idempotency, and logs;
it MUST not invent or send non-contract fields to WxCC.

Validation: inbound event ID and message ID are present; retrieved content is text and
non-empty; sender identity resolves to `personEmail` and `displayName`.

## WxCCTask

Created through the official `CreateTaskRequestV2` contract and identified by response
`data.id`. For this lab the request uses only official fields needed for text custom
messaging: `origin`, `destination`, `channelType`, `channel`, and `channelParams.message`.

Lifecycle transitions:

```text
unknown -> open       task:new / successful creation acknowledgement
unknown -> failed     task:failed
open -> closed        task:ended or equivalent inbound closed lifecycle event
closed -> open        next valid message creates a new task
```

An accepted `201` request is provisional until the corresponding lifecycle success event.

## TaskMessage

Appended through `POST /v2/tasks/{taskId}/messages` using official `TaskMessageRequest`:
`mediaType: customMessaging` and `channelParams` with text message `aliasId`, `text`, and
epoch-millisecond `timestamp`.

## BridgeEventEnvelope

The hook-to-socket bridge envelope contains `pairId`, `eventId`, `receivedAt`, `contentType`,
and the original `payload`. The configured pair ID must match exactly. Unknown payload fields
are preserved for forward compatibility; malformed envelopes are rejected.

## Idempotency

Use bridge event ID, Webex event/message ID, and WxCC event ID as stable deduplication keys.
Mark an ID processed only after the corresponding local validation and external mutation
outcome is recorded. Since the state is in memory, replay protection lasts only for the
process lifetime.
