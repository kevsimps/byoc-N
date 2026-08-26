# Data Model: Webex to WxCC Messaging Middleware

## ConversationState

In-memory value stored in `Map<WebexConversationId, ConversationState>`.

| Field | Description | Validation |
|---|---|---|
| `conversationId` | Stable Webex conversation/room identifier | Non-empty string |
| `taskId` | Current WxCC task identifier, when one exists | UUID from official response/event |
| `status` | Current lifecycle state | `unknown`, `pending`, `open`, `closed`, `noticeSent`, `failed` |
| `closureNoticeSent` | Whether the fixed post-closure notice was sent | Boolean |
| `processedEventIds` | Recently handled bridge/Webex/WxCC IDs | Latest 1,000 IDs; FIFO eviction |
| `processedMessageIds` | Webex message IDs already mutated | Latest 1,000 IDs; FIFO eviction |
| `updatedAt` | Last state transition time | ISO timestamp |

Relationships: one Webex conversation has at most one open WxCC task in this process.
The fixed closure notice is exactly `This chat has ended. Send another message to start a new
chat.`.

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
unknown -> pending    accepted create request awaiting lifecycle acknowledgement
pending -> open      inbound task:new
pending -> failed    inbound task:failed
open -> closed       inbound task:ended or equivalent closed lifecycle event
closed -> noticeSent first valid post-closure message sends the fixed notice
noticeSent -> pending next valid message creates a new task

An inbound message received in `pending` or `failed` MUST not create a competing task until
the state is resolved by an inbound lifecycle event or explicit recovery handling.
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
outcome is recorded. Retain the latest 1,000 event IDs and latest 1,000 message IDs per
conversation with FIFO eviction. Since the state is in memory, replay protection lasts only
until eviction or process restart.

## Structured Log Record

Every record uses `timestamp`, `operation`, and `outcome`, plus applicable
`conversationId`, `messageId`, `taskId`, `eventId`, and redacted `error`.
