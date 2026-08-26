---
description: "Task list for Webex to WxCC Messaging Middleware"
---

# Tasks: Webex to WxCC Messaging Middleware

**Input**: Design documents from `/specs/001-webex-wxcc-messaging/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Included because the specification requires unit, contract, integration, and
acceptance validation.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize the Node.js 26 TypeScript service and required repository structure.

- [X] T001 Create the Node.js 26 TypeScript project files, package scripts, and source/test directories in `package.json`, `tsconfig.json`, `src/`, and `tests/`
- [X] T002 [P] Create the service-organized tenant configuration template in `.env.example` with one canonical variable per Webex, WxCC, bridge, and runtime requirement
- [X] T003 [P] Add `.env` and generated secret protection rules to `.gitignore`
- [X] T004 [P] Create `deviations.md` with every lab-versus-published-schema difference, owner, approval status, and resolution; obtain explicit approval before any endpoint implementation
- [X] T005 [P] Add contract fixture directories under `tests/contract/fixtures/`, pin the official Webex, WxCC, BYOC2, and bridge schema sources, and validate the fixtures before any endpoint implementation

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Implement shared configuration, validation, logging, authentication, state, and
contract loading before any story-specific behavior.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T006 [P] Implement `.env` loading, required-variable validation, and redacted configuration errors in `src/config/index.ts`
- [X] T007 [P] Implement HTTPS root validation with optional service subdomains and no path, query, or fragment plus secure websocket-root validation in `src/config/root-url.ts`
- [X] T008 [P] Implement JSON structured logging with timestamp, operation, outcome, identifiers, and redacted error context in `src/observability/logger.ts`
- [X] T009 [P] Implement stable event/message deduplication with latest-1,000-per-conversation FIFO eviction in `src/state/idempotency.ts`
- [X] T010 [P] Implement the in-memory `Map` keyed by Webex conversation ID and lifecycle transition helpers in `src/state/conversation-store.ts`
- [X] T011 [P] Implement official-schema loading and validation utilities for JSON fixtures/contracts in `src/contracts/validator.ts`
- [X] T012 [P] Implement static Webex bot-token authorization and redaction-safe request headers in `src/integrations/webex/auth.ts`
- [X] T013 [P] Implement WxCC refresh-token access-token acquisition and secure replacement-token handling in `src/integrations/wxcc/auth.ts`
- [X] T014 Add foundational unit tests for configuration, root URL validation, redaction, pending/open/closed/noticeSent/failed state transitions, 1,000-ID FIFO eviction, canonical log keys, and schema validation in `tests/unit/config.test.ts`, `tests/unit/state.test.ts`, and `tests/unit/validator.test.ts`
- [X] T015 Add the service bootstrap, readiness state, graceful shutdown, and top-level error boundary in `src/index.ts`

**Checkpoint**: Foundation ready; user story implementation can proceed independently.

---

## Phase 3: User Story 1 - Start a Contact Center Conversation (Priority: P1) 🎯 MVP

**Goal**: Retrieve a valid inbound Webex text message, resolve sender identity, and create one
official text-only WxCC task when no task is open.

**Independent Test**: Deliver one valid inbound Webex event through a fake bridge and verify
message retrieval, identity mapping, exactly one `POST /v2/tasks`, and structured success logs.

### Tests for User Story 1

- [X] T016 [P] [US1] Add Webex message retrieval contract fixtures and tests for `GET /v1/messages/{messageId}` in `tests/contract/webex-messaging.test.ts`
- [X] T017 [P] [US1] Add Webex people lookup contract fixtures and tests for `GET /v1/people?email={email}` in `tests/contract/webex-people.test.ts`
- [X] T018 [P] [US1] Add WxCC create-task contract fixtures and tests for `POST /v2/tasks` with `CreateTaskRequestV2` in `tests/contract/wxcc-create-task.test.ts`
- [X] T019 [P] [US1] Add inbound-message integration tests for retrieval, person mapping, task creation, rejection, and structured logs in `tests/integration/create-task.test.ts`

### Implementation for User Story 1

- [X] T020 [P] [US1] Implement Webex message retrieval using the exact endpoint/source comments from `specs/001-webex-wxcc-messaging/contracts/webex-messaging.md` in `src/integrations/webex/messages.ts`
- [X] T021 [P] [US1] Implement Webex person lookup and `personEmail`/`displayName` extraction using `specs/001-webex-wxcc-messaging/contracts/webex-people.md` in `src/integrations/webex/people.ts`
- [X] T022 [US1] Implement text-only `CreateTaskRequestV2` construction without local or lab-only fields in `src/integrations/wxcc/tasks.ts`
- [X] T023 [US1] Implement inbound Webex event validation, message retrieval, sender resolution, and create-task orchestration in `src/messaging/inbound-webex.ts`
- [X] T024 [US1] Implement task creation response handling, provisional task state, and failure logging in `src/messaging/task-lifecycle.ts`
- [X] T025 [US1] Wire the User Story 1 flow into the service bootstrap and readiness-safe event dispatcher in `src/index.ts`

**Checkpoint**: User Story 1 is independently functional and demonstrates the MVP.

---

## Phase 4: User Story 2 - Continue an Open Conversation (Priority: P1)

**Goal**: Append later valid inbound text messages to the existing open task exactly once.

**Independent Test**: Seed an open task in the in-memory store, deliver a follow-up event, and
verify one official append request and no task creation.

### Tests for User Story 2

- [X] T026 [P] [US2] Add WxCC task-message contract fixtures and tests for `POST /v2/tasks/{taskId}/messages` with `TaskMessageRequest` in `tests/contract/wxcc-task-message.test.ts`
- [X] T027 [P] [US2] Add open-task, duplicate-event, and append-failure integration tests in `tests/integration/append-task-message.test.ts`

### Implementation for User Story 2

- [X] T028 [US2] Implement official text-only `TaskMessageRequest` construction and append response handling in `src/integrations/wxcc/tasks.ts`
- [X] T029 [US2] Implement open-task routing, message-ID idempotency, and append orchestration in `src/messaging/inbound-webex.ts`
- [X] T030 [US2] Process inbound `task-message:appended` and `task-message:append-failed` events to update state and log outcomes in `src/messaging/wxcc-events.ts`
- [X] T031 [US2] Add append success, append failure, and duplicate-decision structured logs in `src/messaging/task-lifecycle.ts`

**Checkpoint**: User Stories 1 and 2 both work independently.

---

## Phase 5: User Story 3 - Handle Closed Conversations and Outbound Events (Priority: P1)

**Goal**: Track closure, send one fixed end-of-chat notice, create a fresh task only on the next
valid message, and ignore outbound WxCC events.

**Independent Test**: Seed a closed task, deliver two valid messages, and verify one notice,
zero mutation for the first, one new task for the second, and zero Webex sends for outbound events.

### Tests for User Story 3

- [X] T032 [P] [US3] Add Webex send-message contract fixtures and tests for `POST /v1/messages` in `tests/contract/webex-send-message.test.ts`
- [X] T033 [P] [US3] Add BYOC2 inbound/outbound lifecycle and task-message schema fixtures/tests in `tests/contract/wxcc-byoc2-events.test.ts`
- [X] T034 [P] [US3] Add closure, fixed-notice, new-task, and outbound-ignore integration tests in `tests/integration/closed-and-outbound.test.ts`

### Implementation for User Story 3

- [X] T035 [US3] Implement delivery of the exact fixed notice `This chat has ended. Send another message to start a new chat.` using the official Webex Message request schema in `src/integrations/webex/messages.ts`
- [X] T036 [US3] Implement inbound WxCC lifecycle schema validation, direction selection, `task:ended`, `task:new`, and `task:failed` transitions in `src/messaging/wxcc-events.ts`
- [X] T037 [US3] Implement closed-conversation notice state and next-message new-task behavior, including pending/failed safeguards, in `src/messaging/inbound-webex.ts`
- [X] T038 [US3] Enforce outbound lifecycle/task-message ignore behavior and prevent Webex echo sends in `src/messaging/wxcc-events.ts`
- [X] T039 [US3] Add structured logs for closure, notice delivery, inbound/outbound decisions, and schema rejection in `src/messaging/task-lifecycle.ts`

**Checkpoint**: All task lifecycle and direction rules are independently testable.

---

## Phase 6: User Story 4 - Operate Through the Lab Event Bridge (Priority: P1)

**Goal**: Consume and produce events through the pair-scoped hook-to-socket bridge with
validation, readiness, FIFO handling, reconnects, and explicit bridge failure behavior.

**Independent Test**: Connect a fake pair socket, deliver matching and mismatched envelopes,
exercise disconnect/reconnect, and verify only one handled matching event.

### Tests for User Story 4

- [X] T040 [P] [US4] Add hook-to-socket envelope, webhook response, rejection, and pair-ID contract tests in `tests/contract/hook-to-socket.test.ts`
- [X] T041 [P] [US4] Add bridge connection, readiness, FIFO, mismatch, disconnect, reconnect, and replay-behavior integration tests in `tests/integration/bridge.test.ts`

### Implementation for User Story 4

- [X] T042 [US4] Implement pair-scoped websocket connection, envelope parsing, pair validation, FIFO dispatch, and bounded reconnect in `src/integrations/bridge/socket.ts`
- [X] T043 [US4] Implement bridge webhook producer with URL encoding, accepted-response validation, documented rejection handling, and correlation logs in `src/integrations/bridge/webhook.ts`
- [X] T044 [US4] Wire bridge readiness and event dispatch into `src/index.ts` without assuming replay after disconnect
- [X] T045 [US4] Add bridge connection-state, event-ID, response-status, takeover, malformed-envelope, and reconnect structured logs in `src/integrations/bridge/observability.ts`

**Checkpoint**: The service operates end-to-end through the governed bridge contract.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Close documentation, security, audit, and acceptance gaps across all stories.

- [X] T046 [P] Audit all external contract artifacts under `specs/001-webex-wxcc-messaging/contracts/` against the implementation and record any post-implementation corrections without weakening the pre-implementation gate
- [X] T047 [P] Audit `deviations.md` for complete approval and resolution evidence and block release if any entry lacks the required pre-implementation sign-off
- [X] T048 [P] Add `.env.example` validation tests proving service grouping and one canonical template variable per tenant-specific requirement in `tests/unit/config-template.test.ts`
- [X] T049 [P] Add security tests proving credentials, tokens, and refresh tokens are absent from logs, errors, fixtures, and artifacts in `tests/unit/secret-redaction.test.ts`
- [X] T050 Run the complete targeted unit, contract, and integration test suite, verify every API call and significant decision emits one canonical structured log record, and resolve failures in `tests/`
- [X] T051 Run `npm audit --audit-level=moderate` and remediate or defer any Medium-or-higher findings before merge
- [X] T052 Run all validation scenarios in `specs/001-webex-wxcc-messaging/quickstart.md` and record the verified outcomes in the release evidence

## Phase 8: Convergence

- [X] T053 Implement complete official BYOC2 event schema validation, including nested lifecycle and task-message data fields, before business-field processing per FR-008 and US3/AC5 (contradicts)
- [X] T054 Validate successful Webex `POST /v1/messages` response bodies against the official Message response contract and add contract coverage per FR-019 (partial)
- [X] T055 Use the official WxCC event `id` for inbound event idempotency while retaining the bridge event ID for correlation logging per FR-016 and the data-model Idempotency decision (partial)
- [X] T056 Align Webex message, Webex people, and WxCC response validators and fixtures with the complete published response schemas, or document and test the explicitly accepted validation boundary per FR-019 and Constitution I (partial)

## Phase 9: Webhook Contract Reconciliation

- [X] T057 [P] Reconcile `contracts/wxcc-events-byoc2.md` against the supplied authoritative `C:\Users\kevsimps\Downloads\webhooks-cc.md` webhook detail source and the observed sparse `task:new` payload; record required, optional, nullable, and conditional fields by event family.
- [X] T058 [P] Add representative and sparse fixtures for `task:new`, `task:connect`, `task:connected`, `task:ended`, `task:failed`, `task-message:appended`, and `task-message:append-failed`, including inbound subscription and outbound asset-webhook variants, under `tests/contract/fixtures/wxcc-byoc2-events/`.
- [X] T059 [US3] Update `src/contracts/validator.ts` with independent event-family schemas matching `C:\Users\kevsimps\Downloads\webhooks-cc.md`; do not require lifecycle `data.channel`, allow optional/nullable failure fields and conditional `channelParams`, accept numeric epoch timestamps encoded as numbers or numeric strings, and reject empty/non-numeric values.
- [X] T060 [US3] Update `src/messaging/wxcc-events.ts` to process every supported lifecycle event after family-specific validation while preserving inbound-only state mutation, official event-ID idempotency, and outbound suppression.
- [X] T061 [US2] Add contract and integration tests in `tests/contract/wxcc-byoc2-events.test.ts` and `tests/integration/append-task-message.test.ts` proving a sparse lifecycle acknowledgement opens a pending task and the next valid Webex message appends to the confirmed task.
- [X] T062 [P] Update `quickstart.md`, `research.md`, and the BYOC2 contract audit notes with the confirmed event-shape matrix, then run the targeted contract/integration suite and record the result.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; T001-T005 can begin immediately.
- **Foundational (Phase 2)**: Depends on Setup; T006-T015 block all user stories. T004-T005 are
  mandatory API-first gates: deviations must be approved and contract fixtures must be pinned and
  validated before any contract test or endpoint implementation in T016-T043.
- **User Stories (Phases 3-6)**: Depend on Foundational completion.
- **Polish (Phase 7)**: Depends on all desired user stories being complete.
- **Webhook Contract Reconciliation (Phase 9)**: T057-T058 establish the source matrix and
  fixtures; T059-T060 implement validation and routing; T061 verifies the pending-to-open-to-append
  flow; T062 records the validated outcome. No runtime acceptance should proceed before T061 passes.

### User Story Dependencies

- **US1 (P1)**: Can start after Phase 2; MVP and source for task state.
- **US2 (P1)**: Can start after Phase 2; reuses US1 integrations but is independently testable.
- **US3 (P1)**: Can start after Phase 2; reuses state and Webex messaging but is independently testable.
- **US4 (P1)**: Can start after Phase 2; supplies the required transport for integrated operation.
- For an end-to-end deployment, complete US4 before integration acceptance of US1-US3; unit and
  fake-bridge tests for each story remain independently executable.

### Parallel Opportunities

- T002-T005 can run in parallel.
- T006-T014 can run in parallel where files do not overlap; T015 follows bootstrap dependencies.
- Contract tests within each story can run in parallel.
- US1, US2, US3, and US4 can be assigned to separate contributors after Phase 2, with integration
  wiring reconciled at checkpoints.
- T046-T049 can run in parallel after story implementation.
- T057 and T058 can run in parallel because they modify separate contract/documentation and fixture
  files. T059 follows T057; T060 follows T059. T061 follows T059-T060. T062 follows T061.

## Parallel Example: User Story 1

```text
Task: T016 Contract test for Webex message retrieval in tests/contract/webex-messaging.test.ts
Task: T017 Contract test for Webex people lookup in tests/contract/webex-people.test.ts
Task: T018 Contract test for WxCC create task in tests/contract/wxcc-create-task.test.ts
Task: T020 Implement Webex message retrieval in src/integrations/webex/messages.ts
Task: T021 Implement Webex people lookup in src/integrations/webex/people.ts
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 Setup.
2. Complete Phase 2 Foundational prerequisites.
3. Complete Phase 3 User Story 1.
4. Stop and validate the create-task journey independently.
5. Demonstrate the text-only inbound task creation flow.

### Incremental Delivery

1. Add User Story 2 for open-task continuity and idempotent appends.
2. Add User Story 3 for closure notices, fresh conversations, and outbound suppression.
3. Add User Story 4 for the required bridge transport and operational lifecycle.
4. Complete Phase 7 security, contract, audit, and quickstart validation.

### Notes

- Every task follows the required `- [ ] T### [P?] [US#] description with file path` format.
- `[P]` is used only where tasks can modify different files without incomplete dependencies.
- All story tasks include a story label; setup, foundational, and polish tasks do not.
- Tests must be written to fail before the corresponding implementation work.
