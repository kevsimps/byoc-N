# Contract: Webex Messaging

**Official OpenAPI source**: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
**Documentation**: https://developer.webex.com/messaging/docs/api/v1/messages

## Retrieve inbound message

`GET https://webexapis.com/v1/messages/{messageId}`

The path parameter `messageId` is required. The response is the official `ListMessage`
schema. The implementation reads the returned message ID, room/conversation ID, sender
identity, `text`, and `created` fields; it rejects missing or non-text content.

## Send end-of-chat notice

`POST https://webexapis.com/v1/messages`

Use only the official Message request fields needed to address the Webex conversation and
send fixed text. The official request supports destination fields such as `roomId`,
`toPersonId`, or `toPersonEmail`, plus `text` or `markdown`; this lab uses text only.
The response is the official `Message` schema.

All endpoint URLs and this source link MUST appear in the corresponding source-code comments.

## Post-Implementation Audit (2026-08-26)

Implemented exactly as specified above in `src/integrations/webex/messages.ts`:
`getMessage()` calls `GET {apiRootUrl}/v1/messages/{messageId}` and reads only `id`, `roomId`,
`personEmail`, `text`, and `created`; `sendMessage()` calls `POST {apiRootUrl}/v1/messages` with
only `roomId` and `text`. No discrepancies found; no `deviations.md` entry required.
