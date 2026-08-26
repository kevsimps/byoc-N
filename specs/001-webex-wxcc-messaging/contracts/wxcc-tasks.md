# Contract: WxCC Tasks

**Official OpenAPI source**: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
**Documentation**: https://developer.webex.com/webex-contact-center/docs/api/v1/tasks-call-control/create-task

## Create task

`POST https://<wxcc-root>/v2/tasks`

Authorization is required. The request body is the official `CreateTaskRequestV2` schema.
For text-only custom messaging, the documented shape is:

```json
{
  "origin": { "id": "<personEmail>", "name": "<displayName>" },
  "destination": { "id": "<businessAddress>", "type": "businessAddress" },
  "channelType": "customMessaging",
  "channel": "<configured-channel>",
  "channelParams": {
    "type": "text",
    "message": {
      "aliasId": "<message-id>",
      "text": "<message-text>",
      "timestamp": 0
    }
  }
}
```

Do not add fields not defined by `CreateTaskRequestV2`. The published response is `201`, but the
lab WxCC runtime has been observed returning `202` with the same response body; both accepted
statuses use the official response `data.id` as the provisional task identifier until lifecycle
success is observed.

## Append task message

`POST https://<wxcc-root>/v2/tasks/{taskId}/messages`

The path parameter is an official UUID. The request body is the official `TaskMessageRequest`:

```json
{
  "mediaType": "customMessaging",
  "channelParams": {
    "type": "text",
    "message": {
      "aliasId": "<message-id>",
      "text": "<message-text>",
      "timestamp": 0
    }
  }
}
```

Successful acceptance is `202`; failure responses include `400`, `401`, `403`, `429`, and
`500`. Exact field constraints must be read from the pinned OpenAPI source before coding.

## Post-Implementation Audit (2026-08-26)

Implemented in `src/integrations/wxcc/tasks.ts`: `createTask()` sends exactly the documented
`CreateTaskRequestV2` shape (`origin`, `destination`, `channelType`, `channel`,
`channelParams.type: "text"`, `channelParams.message`) and accepts the published `201` or the
observed lab `202` before reading `data.id`; `appendTaskMessage()` sends exactly the documented
`TaskMessageRequest` shape and requires a `202`. No local or lab-only fields were added.

## Convergence Update (T056)

The published `CreateTaskResponse`/`TaskMessageResponse` schemas (in
`webex-contact-center.json`) declare `required: ["meta", "data"]` with `meta.required: ["orgId"]`
and `data.required: ["id"]`. `WXCC_CREATE_TASK_RESPONSE_SCHEMA` and
`WXCC_TASK_MESSAGE_RESPONSE_SCHEMA` (`src/contracts/validator.ts`) now also require `meta.orgId`
in addition to `data.id`, so a response missing the organization envelope is rejected the same
way a response missing the task/append ID already was. The existing fixtures already included
`meta.orgId`, so no fixture changes were required for this alignment.
