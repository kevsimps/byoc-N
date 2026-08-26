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

## Convergence Update (T054/T056)

`sendMessage()` now validates the `POST /v1/messages` response body against
`WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA` (`src/contracts/validator.ts`) before treating the send as
successful, mirroring the existing `getMessage()` response validation; a non-2xx status or a
schema-invalid body both raise `WebexMessageError` so a malformed/incomplete response is never
silently treated as a delivered end-of-chat notice (FR-019). `tests/contract/webex-send-message.test.ts`
covers both the accepted-response and invalid-response-schema paths.

`WEBEX_MESSAGE_SCHEMA` and `WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA` were also expanded to recognize
every property of the published `ListMessage`/`Message` schemas (e.g. `roomType`, `markdown`,
`files`, `attachments`, `mentionedPeople`, `mentionedGroups`, `toPersonId`/`toPersonEmail`,
`created`), each declared optional and type-checked when present. The published schemas declare
no `required` properties at all; `id`/`roomId`/`personEmail`/`created` (`WEBEX_MESSAGE_SCHEMA`)
and `id`/`roomId`/`text` (`WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA`) remain enforced as required
because they are this project's business-required subset (data-model.md WebexMessage), not
because the official contract requires them. This is the accepted validation boundary for this
project's flat field-list validator (see `src/contracts/validator.ts` module header and inline
schema comments): it recognizes and type-checks the complete published property set but cannot
express "no properties are required" together with per-property JSON Schema semantics (formats,
`oneOf`, etc.) without introducing a full JSON Schema engine.
