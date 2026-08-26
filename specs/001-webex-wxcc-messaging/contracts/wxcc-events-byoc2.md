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
