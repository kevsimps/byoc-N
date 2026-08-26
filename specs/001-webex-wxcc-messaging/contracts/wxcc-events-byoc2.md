# Contract: WxCC BYOC2 Events

**Official source**: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
**Guide**: https://developer.webex.com/docs/api/guides/webhooks-cc
**Business guide**: [bring-your-own-custom-messaging-channel.md](../../../docs/bring-your-own-custom-messaging-channel.md)

## Event validation and direction

Validate the complete event against the official BYOC2 schema before reading business fields.
For task lifecycle events, classify direction from `data.direction`. For task-message events,
classify direction from `data.messageDirection`.

Only `INBOUND` events may mutate task state, create or append tasks, or trigger Webex ingest.
`OUTBOUND` events are ignored and never sent to the Webex conversation.

Relevant event families include `task:new`, `task:failed`, `task:ended`,
`task-message:appended`, and `task-message:append-failed`. Preserve official event IDs and
task IDs for idempotency and structured logs.

## Post-Implementation Audit (2026-08-26)

Implemented in `src/messaging/wxcc-events.ts`: `validateByoc2Event()`
(`src/contracts/validator.ts`) validates the full envelope before any business field is read,
then classifies direction from `data.direction` (task lifecycle) or `data.messageDirection`
(task-message), exactly as specified. `OUTBOUND` events are logged and ignored; only `INBOUND`
events mutate `ConversationStore` state. No discrepancies found. Note: the official BYOC2
schema provides no structured field for the pre-existing open task ID referenced in a
`CONVERSATION_ALREADY_OPEN` `task:failed` `errorMessage`; the implementation intentionally does
not parse that free-text field (see the code comment in `wxcc-events.ts`) rather than invent a
non-contract field.

## Convergence Update (T053/T055)

`validateByoc2Event()` now validates the complete nested `data` shape for each event family --
not only the base envelope plus `data.taskId` -- before any business field, including direction,
is read: `BYOC2_LIFECYCLE_DATA_SCHEMA` covers `task:new`/`task:failed`/`task:ended` (`origin`,
`destination`, `direction`, `channel`, `channelType`, `createdTime`, optional `reason`/
`errorMessage`), and `BYOC2_TASK_MESSAGE_DATA_SCHEMA` covers `task-message:appended`/
`task-message:append-failed` (`messageDirection`, optional `direction`, `channelType`,
`channel`, `origin`, `destination`, `createdTime`, optional nullable `eventDetails`/
`channelParams`/`reason`/`errorMessage`, and nested `channelParams.type`/
`channelParams.message.{aliasId,text,timestamp}`), per the representative payloads in
`docs/bring-your-own-custom-messaging-channel.md`. `data.direction` is declared optional on
task-message events because it is present on inbound subscription-webhook deliveries but absent
on outbound asset-webhook deliveries in the published examples.

`processInboundWxccEvent()` now deduplicates inbound events using the official BYOC2 event `id`
field (not the hook-to-socket bridge's own envelope `eventId`), matching data-model.md
"Idempotency" ("Use bridge event ID, Webex event/message ID, and WxCC event ID as stable
deduplication keys"). The bridge's `eventId` is still recorded on every structured log line as
`bridgeEventId` for delivery-path correlation, but it is no longer used as the dedup key.
