# Quickstart: Webex to WxCC Messaging Middleware

## Prerequisites

- Node.js 26
- A configured Webex bot static token
- WxCC service-account client ID, client secret, and refresh token
- A configured Custom Messaging asset, business address, channel, flow, and subscriptions
- An externally hosted hook-to-socket bridge pair
- Contract sources reviewed and any differences recorded in `deviations.md`

## Configuration

Copy `.env.example` to `.env` and fill tenant-specific values. Organize variables by service:
Webex Messaging, WxCC, hook-to-socket bridge, and runtime. Root URL values must be
registrable HTTPS domains only, with no path, query, fragment, or service subdomain.

Never commit `.env` or print its values.

## Validation scenarios

1. Start with valid configuration and an active bridge socket. Verify readiness is false until
   the socket connects, then true.
2. Deliver one inbound Webex event containing a message ID. Verify message retrieval, person
   identity mapping, one `POST /v2/tasks`, and a structured success log.
3. Deliver a second valid message for the same conversation. Verify one
   `POST /v2/tasks/{taskId}/messages` and no second task.
4. Replay the first or second event. Verify no additional external mutation.
5. Deliver an inbound closed-task event, then a message. Verify the fixed end-of-chat notice
   and no task mutation; send the next message and verify a distinct task.
6. Deliver outbound lifecycle and task-message events. Verify they are ignored and no Webex
   message is sent.
7. Deliver empty, non-text, malformed, or BYOC2-invalid events. Verify rejection before task
   mutation and a structured failure log.
8. Stop and reconnect the bridge. Verify disconnect/reconnect logs and no assumption of replay.
9. Run `npm audit --audit-level=moderate`; expected result is zero findings.

See [data-model.md](./data-model.md) and the [contracts](./contracts/) for authoritative
payload and state details.
