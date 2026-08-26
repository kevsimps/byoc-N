# Contract Fixture Sources (Pre-Implementation Gate)

These fixtures are pinned to the official Webex and Webex Contact Center specifications
identified in `specs/001-webex-wxcc-messaging/research.md` and
`specs/001-webex-wxcc-messaging/contracts/`. No endpoint implementation may begin until:

1. The fixture shapes below are validated against `src/contracts/validator.ts`, and
2. Any lab-vs-published difference is recorded and approved in `deviations.md`.

## Pinned sources

- Webex OpenAPI (Messaging): https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
- Webex OpenAPI (Contact Center): https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
- Webex Messages docs: https://developer.webex.com/messaging/docs/api/v1/messages
- Webex People docs: https://developer.webex.com/docs/api/v1/people
- Webex authentication: https://developer.webex.com/docs/authentication
- WxCC Create Task: https://developer.webex.com/webex-contact-center/docs/api/v1/tasks-call-control/create-task
- WxCC Task Messages: https://developer.webex.com/webex-contact-center/docs/api/v1/tasks-call-control/task-messages
- WxCC webhook guide (BYOC2 events): https://developer.webex.com/docs/api/guides/webhooks-cc
- Hook-to-socket bridge: `docs/hook-to-socket-spec.md`

## Fixture directories

| Directory | Contract | Fixtures |
|---|---|---|
| `webex-messaging/` | `GET /v1/messages/{messageId}` | valid text message, empty-text rejection, non-text rejection |
| `webex-people/` | `GET /v1/people?email=` | person collection response |
| `webex-send-message/` | `POST /v1/messages` | end-of-chat notice send response |
| `wxcc-create-task/` | `POST /v2/tasks` | `CreateTaskRequestV2` request/response |
| `wxcc-task-message/` | `POST /v2/tasks/{taskId}/messages` | `TaskMessageRequest` request/response |
| `wxcc-byoc2-events/` | BYOC2 lifecycle/task-message events | inbound/outbound/failed/invalid events |
| `hook-to-socket/` | Bridge envelope + webhook responses | envelopes, accepted/rejected webhook responses |

Each fixture below is used by the corresponding `tests/contract/*.test.ts` file, which loads and
validates it through `src/contracts/validator.ts` before any implementation module consumes it.
