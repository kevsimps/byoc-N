# Implementation Plan: Webex to WxCC Messaging Middleware

**Branch**: `001-webex-wxcc-messaging` | **Date**: 2026-08-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-webex-wxcc-messaging/spec.md`

## Summary

Build a single-process Node.js 26 backend that consumes Webex Messaging and WxCC events
through the lab hook-to-socket bridge, validates inbound payloads against official contracts,
retrieves Webex message content, and creates or appends text-only WxCC tasks. An in-memory
`Map` keyed by Webex conversation ID tracks the current task and closure state. Official
OpenAPI schemas are the only source for external task payloads; contract artifacts and code
comments will record exact endpoints and source links before implementation.

## Technical Context

**Language/Version**: Node.js 26 with TypeScript

**Primary Dependencies**: Native `fetch`, a WebSocket client, dotenv-compatible configuration,
JSON schema validation, and the repository's existing test tooling; dependency selection MUST
remain minimal and pass `npm audit --audit-level=moderate`.

**Storage**: In-memory `Map<WebexConversationId, ConversationState>` only; state is lost on
restart and the lab runs as one process.

**Testing**: Existing repository test runner plus unit, contract, and integration tests. Tests
will use deterministic fake external responses and official-schema fixtures.

**Target Platform**: Node.js 26 server in the lab environment.

**Project Type**: Backend web service / integration middleware.

**Performance Goals**: Process each accepted bridge event once, preserve bridge FIFO ordering,
and begin external processing promptly after validation; exact latency targets are deferred
because the lab provides no throughput or SLA requirement. Retain the latest 1,000 event IDs
and 1,000 message IDs per conversation for in-memory idempotency.

**Constraints**: Text-only messaging; one process; no durable restart recovery; no invented
DTO fields; secrets only from environment; root URL values use HTTPS with optional service
subdomains but no paths, queries, or fragments; all event processing is structured-log
observable. BYOC2 webhook validation uses event-family-specific shapes from the supplied
`C:\Users\kevsimps\Downloads\webhooks-cc.md` detail document; the published Contact Center
OpenAPI file remains authoritative for task API requests and responses.

**Scale/Scope**: One configured bridge pair and one middleware process for the lab; no
multi-instance coordination, attachments, transcript retrieval, or non-text channels.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **API-First Specification**: PASS. Research and contracts identify official Webex/WxCC
  sources; implementation is blocked until exact endpoint comments and `deviations.md` review
  are complete.
- **Zero Known Vulnerabilities**: PASS with release gate. `npm audit --audit-level=moderate`
  must report zero findings before merge.
- **Structured Observability**: PASS. Every API call, state transition, decision, and error
  has a structured JSON logging requirement using canonical keys defined in the spec.
- **POC Simplicity**: PASS. One process, one in-memory map, direct service boundaries, and no
  speculative plugin or persistence architecture.
- **Secure Auth & Secret Hygiene**: PASS. Static bot token and WxCC refresh-token flow use
  environment configuration with strict redaction.

## Project Structure

### Documentation (this feature)

```text
specs/001-webex-wxcc-messaging/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── webex-messaging.md
│   ├── webex-people.md
│   ├── webex-authentication.md
│   ├── wxcc-tasks.md
│   ├── wxcc-events-byoc2.md
│   └── hook-to-socket.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── config/
├── contracts/
├── integrations/
│   ├── webex/
│   ├── wxcc/
│   └── bridge/
├── messaging/
├── state/
├── observability/
└── index.ts
tests/
├── unit/
├── contract/
└── integration/
docs/
├── bring-your-own-custom-messaging-channel.md
└── hook-to-socket-spec.md
.env.example
deviations.md
```

**Structure Decision**: A single Node.js service with direct integration modules and focused
state/validation modules. Contract documentation remains under the feature directory; runtime
source comments link back to those contracts and official sources.

## Phase 0: Research

Research is recorded in [research.md](./research.md). It resolves Node.js 26, environment
configuration, in-memory state, official endpoint paths/schemas, OAuth refresh behavior,
BYOC2 direction handling, and bridge lifecycle/retry constraints.

## Phase 1: Design

- [data-model.md](./data-model.md) defines conversation state, message identity, task
  lifecycle, bridge envelopes, and idempotency records.
- [contracts/](./contracts/) records validated request/response/event shapes for every external
  service and the lab bridge. The WxCC BYOC2 artifact includes a per-event-family shape matrix,
  conditional-field rules, and source limitations rather than assuming a single shared schema.
- [quickstart.md](./quickstart.md) defines runnable validation scenarios and required
  configuration.

## Implementation Gates

1. No endpoint implementation begins until the relevant contract artifact and code comment
   contain the exact URL and official source link, and the contract fixtures validate the
   published request and response schemas.
2. Any conflict between lab guidance and published schema is recorded in `deviations.md`,
   explicitly approved, and resolved before implementation. This gate applies before all
   story implementation tasks, not during polish.
3. `.env.example` is organized by service and contains one canonical template variable per
   tenant-specific requirement.
4. Root URL validation accepts `https://<domain>` or HTTPS service subdomains with no path,
   query, or fragment; bridge websocket roots use the corresponding `wss://` origin.
5. Completion requires targeted tests, configured checks, and zero moderate-or-higher npm
   audit findings.
6. BYOC2 validation must include fixtures for each supported lifecycle and task-message event
   family, including sparse `task:new`, failure events with nullable fields, and outbound asset
   webhooks. Richer representative examples must not make contextual fields mandatory for event
   families that omit them.

## Complexity Tracking

No constitution violations are proposed. The in-memory map, schema validators, and bridge
reconnect handling are concrete requirements of the lab feature rather than speculative
abstractions.

## Constitution Check — Phase 1 Re-evaluation

- **API-First Specification**: PASS. Webhook sources and limitations are explicitly recorded;
  API request/response contracts remain governed by the published OpenAPI files.
- **Zero Known Vulnerabilities**: PASS with release gate. The reconciliation adds fixtures and
  direct validation only; no dependency is introduced.
- **Structured Observability**: PASS. Validation failures and ignored directions remain logged
  with bridge and official event identifiers.
- **POC Simplicity**: PASS. Event-family-specific field lists avoid adding a generic schema engine
  or speculative abstraction.
- **Secure Auth & Secret Hygiene**: PASS. No authentication or secret-handling behavior changes.

Phase 9 implementation is required before runtime acceptance because the current validator's
shared lifecycle assumptions do not match the observed sparse `task:new` webhook.
