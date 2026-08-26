# Contract: WxCC BYOC2 Events

**Official source**: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
**Guide**: https://developer.webex.com/docs/api/guides/webhooks-cc
**Business guide**: [bring-your-own-custom-messaging-channel.md](../../../docs/bring-your-own-custom-messaging-channel.md)
**Webhook detail source**: `C:\Users\kevsimps\Downloads\webhooks-cc.md`

## Event validation and direction

Validate the complete event against the applicable BYOC2 event-family shape before reading
business fields. The supplied Webex Contact Center webhook detail document is the authoritative
shape source for these events; the Contact Center OpenAPI file remains authoritative for task API
requests and responses. For task lifecycle events, classify direction from `data.direction`. For
task-message events, classify direction from `data.messageDirection`.

Only `INBOUND` events may create or append WxCC tasks. Outbound lifecycle events are ignored.
An outbound `task-message:appended` event with valid text is delivered to the mapped Webex
conversation and is never echoed back to WxCC.
An inbound `task:ended` event also triggers the fixed end-of-chat notice immediately.

Relevant event families include `task:new`, `task:connect`, `task:connected`, `task:ended`,
`task:failed`, `task-message:appended`, and `task-message:append-failed`. Preserve official event
IDs and task IDs for idempotency and structured logs.

## Confirmed shape matrix

| Event family | Direction field | Required routing fields | Conditional fields |
|---|---|---|---|
| `task:new`, `task:connect`, `task:connected`, `task:ended` | `data.direction` | `data.taskId`, `data.origin`, `data.destination`, `data.direction`, `data.channelType`, `data.createdTime` | `outboundType`, event-specific lifecycle fields |
| `task:failed` | `data.direction` | `data.taskId`, `data.createdTime` | `origin`, `destination`, `direction`, `channelType`, `mediaMgr`, `reason`, `errorMessage`, `failureType` |
| `task-message:appended` | `data.messageDirection` | `data.taskId`, `data.messageDirection` | `direction`, `channelType`, `channel`, `origin`, `destination`, `createdTime`, `eventDetails`, `channelParams`, message, attachments |
| `task-message:append-failed` | `data.messageDirection` | `data.taskId`, `data.messageDirection` | `direction`, `channelType`, `channel`, `origin`, `destination`, `createdTime`, `channelParams`, `reason`, `errorMessage` |

The CloudEvents envelope fields remain required. The supplied webhook detail document declares
`comciscotimestamp` as a string containing epoch milliseconds; `createdTime` is an integer for
task lifecycle events and optional for task-message events. `channel` is not listed for the task
lifecycle payload and must not be made a universal lifecycle requirement. `channelParams` is
optional for task-message events and may be absent on append failure. The implementation must
reject empty or non-numeric timestamp values.

## Source Reconciliation (2026-08-26)

Implemented in `src/messaging/wxcc-events.ts`: `validateByoc2Event()`
(`src/contracts/validator.ts`) validates the full envelope before any business field is read,
then classifies direction from `data.direction` (task lifecycle) or `data.messageDirection`
(task-message), exactly as specified. `OUTBOUND` events are logged and ignored; only `INBOUND`
events mutate `ConversationStore` state. The supplied webhook detail document confirms that `channel` is not listed in the `task:new`
payload, while it is optional for task-message events. It also marks routing fields optional for
`task:failed` and `createdTime` optional for task-message events. Phase 9 must align validation
with this event-specific shape. The document also warns that webhook delivery may be duplicated
or out of order, so lifecycle ordering cannot be assumed.

The official webhook detail provides no structured existing-task field for
`CONVERSATION_ALREADY_OPEN`; the implementation must not invent one or parse untrusted prose as
a contract field.

## Implementation Status

Phase 9 tasks reconcile the current implementation with this source-backed matrix before runtime
acceptance. In particular, the current lifecycle validator must stop requiring `data.channel`.

`processInboundWxccEvent()` now deduplicates inbound events using the official BYOC2 event `id`
field (not the hook-to-socket bridge's own envelope `eventId`), matching data-model.md
"Idempotency" ("Use bridge event ID, Webex event/message ID, and WxCC event ID as stable
deduplication keys"). The bridge's `eventId` is still recorded on every structured log line as
`bridgeEventId` for delivery-path correlation, but it is no longer used as the dedup key.
