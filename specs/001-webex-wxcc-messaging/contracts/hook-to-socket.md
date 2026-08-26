# Contract: Hook-to-Socket Bridge

**Governing source**: [hook-to-socket-spec.md](../../../docs/hook-to-socket-spec.md)

## Socket

`{BRIDGE_WS_BASE_URL}/v1/pairs/{PAIR_ID}/socket`

The service validates `PAIR_ID` against `[a-zA-Z0-9_-]{1,64}`, connects before readiness,
accepts only matching envelope `pairId`, processes FIFO per pair, and reconnects with bounded
backoff. The bridge does not replay rejected or disconnected events.

## Webhook

`POST {BRIDGE_HTTP_BASE_URL}/v1/pairs/{PAIR_ID}/webhook`

Send `application/json` payloads. A successful response is `202` with `result: accepted`,
matching `pairId`, and bridge `eventId`. Handle documented rejection codes without silent
failure or unsafe unchanged retries.

The envelope preserves `pairId`, `eventId`, `receivedAt`, `contentType`, and `payload`.
