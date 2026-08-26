# Quickstart: Webex to WxCC Messaging Middleware

## Prerequisites

- Node.js 26
- A configured Webex bot static token
- WxCC service-account client ID, client secret, and refresh token
- A configured Custom Messaging asset, business address, channel, flow, and subscriptions
- An externally hosted hook-to-socket bridge pair
- Contract sources reviewed and any differences recorded in `deviations.md`
- BYOC2 webhook shapes reviewed against the supplied `C:\Users\kevsimps\Downloads\webhooks-cc.md`

## Configuration

Copy `.env.example` to `.env` and fill tenant-specific values. Organize variables by service:
Webex Messaging, WxCC, hook-to-socket bridge, and runtime. Root URL values must be
HTTPS domains with optional service subdomains, with no path, query, or fragment.

Never commit `.env` or print its values.

## Validation scenarios

1. Start with valid configuration and an active bridge socket. Verify readiness is false until
   the socket connects, then true.
2. Deliver one inbound Webex event containing a message ID. Verify message retrieval, person
   identity mapping, one `POST /v2/tasks`, and a structured success log.
3. Deliver a second valid message for the same conversation. Verify one
   `POST /v2/tasks/{taskId}/messages` and no second task.
4. Replay the first or second event. Verify no additional external mutation.
5. Deliver an inbound `task:ended` event. Verify the fixed end-of-chat notice is sent immediately;
   send the next valid message and verify a distinct task is created.
6. Deliver outbound lifecycle and task-message events. Verify they are ignored and no Webex
   message is sent.
7. Deliver empty, non-text, malformed, or BYOC2-invalid events. Verify rejection before task
   mutation and a structured failure log.
8. Stop and reconnect the bridge. Verify disconnect/reconnect logs and no assumption of replay.
9. Run `npm audit --audit-level=moderate`; expected result is zero findings.

See [data-model.md](./data-model.md) and the [contracts](./contracts/) for authoritative
payload and state details.

## Release Evidence (verified 2026-08-26)

The lab has no live Webex/WxCC tenant or hosted bridge available in this environment, so every
scenario below was verified with the deterministic fake-external-response test suite specified
in plan.md ("Tests will use deterministic fake external responses and official-schema
fixtures"). All 118 automated tests pass (`npm test`) and `npm audit --audit-level=moderate`
reports zero findings.

| # | Scenario | Verified by | Outcome |
|---|---|---|---|
| 1 | Readiness false until the bridge socket connects, then true | `tests/integration/bridge.test.ts` ("connects before dispatching..."); `src/index.ts` `onReadyChange` wiring | PASS |
| 2 | Inbound message → retrieval, identity mapping, one `POST /v2/tasks`, structured success log | `tests/integration/create-task.test.ts` | PASS |
| 3 | Second message for the same conversation → one `POST /v2/tasks/{taskId}/messages`, no second task | `tests/integration/append-task-message.test.ts` | PASS |
| 4 | Replayed event → zero additional external mutation | `tests/integration/append-task-message.test.ts` ("a replayed webhook event produces zero additional append effects"); `tests/unit/state.test.ts` (1,000-ID FIFO dedup) | PASS |
| 5 | `task:ended` → immediate fixed notice; next message → distinct task | `tests/integration/closed-and-outbound.test.ts` | PASS |
| 6 | Outbound lifecycle/task-message events ignored, zero Webex sends | `tests/integration/closed-and-outbound.test.ts`; `tests/contract/wxcc-byoc2-events.test.ts` | PASS |
| 7 | Empty/non-text/malformed/BYOC2-invalid events rejected before mutation, structured failure log | `tests/integration/create-task.test.ts`; `tests/contract/wxcc-byoc2-events.test.ts` | PASS |
| 8 | Bridge disconnect/reconnect → logged, no assumed replay | `tests/integration/bridge.test.ts` ("marks readiness false on disconnect and reconnects with bounded backoff without assuming replay") | PASS |
| 9 | `npm audit --audit-level=moderate` → zero findings | `npm audit` run 2026-08-26 | PASS (0 vulnerabilities) |

Live-tenant validation (real Webex bot token, WxCC service app, and a hosted hook-to-socket
bridge pair) is still required before production sign-off; this evidence covers everything
verifiable without those provisioned lab resources.
