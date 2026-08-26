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

Do not add fields not defined by `CreateTaskRequestV2`. A successful response is `201`; use
the official response `data.id` as the task identifier. `201` is provisional until lifecycle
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
