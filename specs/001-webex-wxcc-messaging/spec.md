# Feature Specification: Webex to WxCC Messaging Middleware

**Feature Branch**: `001-webex-wxcc-messaging`

**Created**: 2026-08-26

**Status**: Draft

**Input**: User description: "BYOC middleware that connects Webex Messaging (bot account) to Webex Contact Center. Use the attached bring-your-own-custom-messaging-channel.md as the main guide for the business flow and expected behavior. The published OpenAPI specs for Webex and WxCC should be treated as the source of truth for request and response payloads. For all create and update task work, the implementation should match the official /v2/tasks schema as closely as possible and should not invent local payloads, simplified DTOs, or lab-only field names. If a field is not explicitly defined in the official contract, it should not be added. Before writing code, review the official API documentation and record the exact endpoint URLs and source links in code comments. If the business requirements in the lab and the published schema disagree, document that difference in deviations.md and resolve it explicitly before proceeding. Support text-only messaging for this lab. New inbound Webex messages should create a new task in Webex Contact Center when no task is already open for that conversation. Retrieve the message body from the Webex Messages API using the inbound message ID. If a task is already open, subsequent valid messages should be appended to the same task instead of creating a duplicate. If the task is closed, notify the user that the chat has ended and do not append the message to the closed task. If the user sends a new message after closure, a new task should be created. For task creation, map origin.id to the Webex user personEmail and origin.name to the Webex user displayName. All Webex Messaging and WxCC events should pass through the externally hosted hook-to-socket middleware in the lab environment, using the attached hook-to-socket specification as the governing bridge contract. Evaluate all WxCC events against the official BYOC2 schema before processing. Use data.direction for task lifecycle events and data.messageDirection for task-message events to determine whether the payload is inbound or outbound. Only inbound traffic should create or append tasks or trigger a Webex message ingest. Outbound task events should be ignored for echo detection and must not be sent back into the Webex conversation. The Webex bot account should authenticate using a static bot token. The WxCC service account should authenticate using the refresh-token workflow. The application should load configuration from .env and validate required values before processing messages. Keep all credentials and secrets in environment-based configuration and never log them. Restrict root URLs to scheme + top-level domain only. Reject empty, non-text, or malformed payloads without creating or appending tasks. Duplicate or replayed webhook events should be handled idempotently. The implementation should define and maintain contract documentation for all external services, including request and response bodies and payload structures from the official API docs. All task transitions, errors, and significant decisions should be logged in structured JSON with enough identifiers for troubleshooting and auditing."

## Clarifications

### Session 2026-08-26

- Q: How should the middleware persist conversation-to-task state across restarts and coordinate
  concurrent message deliveries? → A: Single-process memory only.
- Q: What should the bot send when a user messages a conversation whose Contact Center task is
  closed? → A: The fixed notice `This chat has ended. Send another message to start a new
  chat.`, then create a new task only on the next message.
- Q: Should validated root URLs allow service subdomains such as `https://api.example.com`, or
  only the registrable domain such as `https://example.com`? → A: Allow HTTPS service
  subdomains with no path, query, or fragment.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Start a Contact Center Conversation (Priority: P1)

As a Webex user messaging the bot, I want my first valid text message to reach Webex
Contact Center so that an agent or configured flow can handle my request.

**Why this priority**: Creating the initial task is the core value of the middleware.

**Independent Test**: Send one valid inbound Webex text message and verify that exactly one
Contact Center task is created with the message text and mapped user identity.

**Acceptance Scenarios**:

1. **Given** no open task exists for the Webex conversation, **When** a valid inbound message
   event is received, **Then** the message body is retrieved using its inbound message ID and
   one Contact Center task is created.
2. **Given** a valid inbound message from a known Webex user, **When** the task request is
   prepared, **Then** `origin.id` is the user's `personEmail` and `origin.name` is the user's
   `displayName`.
3. **Given** an empty, non-text, or malformed inbound payload, **When** it is received,
   **Then** no task is created and the rejection is recorded as a structured failure.

---

### User Story 2 - Continue an Open Conversation (Priority: P1)

As a Webex user with an active Contact Center conversation, I want later valid text messages
to remain in the same task so that the agent sees one continuous conversation.

**Why this priority**: Avoiding duplicate tasks preserves conversation continuity and routing
accuracy.

**Independent Test**: Create or seed an open task, send a second valid inbound message, and
verify that the existing task receives one appended message and no new task is created.

**Acceptance Scenarios**:

1. **Given** an open task is associated with the conversation, **When** a valid inbound text
   message arrives, **Then** the message is appended to that task using the official task
   message contract.
2. **Given** the same webhook event is replayed, **When** it is processed again, **Then** the
   operation has no duplicate task or duplicate appended message effect.
3. **Given** an inbound task or task-message event identifies a transition or failure,
   **When** it is processed, **Then** the middleware updates its conversation state and emits
   a structured JSON audit entry.

---

### User Story 3 - Handle Closed Conversations and Outbound Events (Priority: P1)

As a Webex user whose Contact Center chat has ended, I want a clear end-of-chat response and
the option to start a fresh conversation, while outbound Contact Center events must not echo
back into the bot conversation.

**Why this priority**: Correct closure and direction handling prevents misleading users and
message loops.

**Independent Test**: Mark a conversation closed, send a message, verify the end notice, then
send another new message and verify a new task; separately deliver outbound events and verify
they are ignored.

**Acceptance Scenarios**:

1. **Given** an inbound `task:ended` event is received for the conversation, **Then** the
   middleware marks the task closed and immediately sends exactly
   `This chat has ended. Send another message to start a new chat.` to Webex.
2. **Given** the previous conversation is closed and the end-of-chat notice was sent, **When**
   the user sends the next valid message, **Then** a new task is created for the new
   conversation.
3. **Given** a WxCC task lifecycle event, **When** `data.direction` is outbound, **Then** it is
   ignored for task creation, appending, and Webex ingest.
4. **Given** a WxCC task-message event, **When** `data.messageDirection` is outbound, **Then**
   it is ignored for echo detection and is not sent into the Webex conversation.
5. **Given** an inbound WxCC event that does not conform to the official BYOC2 schema,
   **When** it is received, **Then** it is rejected without changing task state.

---

### User Story 4 - Operate Through the Lab Event Bridge (Priority: P1)

As an operator, I want Webex and WxCC events to use the configured hook-to-socket bridge so
that the lab deployment has one governed event path and can be diagnosed when disconnected.

**Why this priority**: The externally hosted bridge is a required part of the lab environment.

**Independent Test**: Connect the configured pair socket, deliver a matching webhook, and
verify one locally handled event; then test disconnect, mismatched pair, and rejection behavior.

**Acceptance Scenarios**:

1. **Given** a valid configured pair ID, **When** the service starts, **Then** it validates the
   ID, connects to the pair socket before readiness, and processes only matching envelopes.
2. **Given** the bridge socket is disconnected, **When** a producer attempts delivery, **Then**
   the service records the unavailable state and follows the documented bounded reconnect
   behavior without assuming replay.
3. **Given** a malformed envelope or a bridge rejection, **When** it is received, **Then** the
   service records the error and does not silently accept or duplicate the event.

### Edge Cases

- A duplicate Webex event, duplicate bridge delivery, or replayed WxCC event MUST be harmless.
- A message ID that cannot be retrieved from Webex MUST not create or append a task.
- A Webex user profile without the required identity fields MUST be rejected without a task.
- A valid message arriving while task state is unknown MUST not create a competing task until
  state is resolved according to the documented recovery policy.
- A task creation request accepted by WxCC but later reported as failed MUST be represented as
  failed; acceptance alone does not establish an open task.
- A `CONVERSATION_ALREADY_OPEN` failure MUST preserve the existing task identity when it is
  available rather than creating another task.
- Missing, non-HTTPS, path-bearing, query-bearing, fragment-bearing, or otherwise invalid root
  URLs MUST fail configuration validation; HTTPS service subdomains are allowed.
- Missing or expired credentials MUST stop message processing and produce a redacted error.
- Only text messages are in scope; attachments and non-text content MUST be rejected.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The service MUST accept inbound Webex Messaging bot events through the configured
  hook-to-socket bridge contract.
- **FR-002**: The service MUST retrieve each inbound message body from the Webex Messages API
  using the inbound message ID before creating or appending a task.
- **FR-003**: The service MUST process text-only messages and MUST reject empty, non-text, or
  malformed payloads without creating or appending tasks.
- **FR-004**: The service MUST maintain one conversation state per Webex conversation in
  single-process memory, including its current Contact Center task identifier and open or closed
  status; restart recovery and multi-instance coordination are out of scope for this lab.
- **FR-005**: When no task is open, the service MUST create a Contact Center task using the
  official `/v2/tasks` contract, with `origin.id` equal to `personEmail` and `origin.name`
  equal to `displayName`.
- **FR-006**: When a task is open, the service MUST append the message using the official task
  message contract and MUST NOT create a duplicate task.
- **FR-007**: When an inbound `task:ended` event closes a task, the service MUST immediately send
  the fixed short end-of-chat notice, MUST NOT append to the closed task, and MUST create a new
  task for the next valid message.
- **FR-008**: The service MUST validate every WxCC event against the official BYOC2 schema
  before processing it.
- **FR-009**: The service MUST use `data.direction` to classify task lifecycle events and
  `data.messageDirection` to classify task-message events.
- **FR-010**: The service MUST process only inbound WxCC events for task creation and task
  appending. Outbound lifecycle events MUST be ignored; an outbound task-message event containing
  a valid customer-facing message MUST be delivered to Webex and MUST NOT be echoed to WxCC.
- **FR-011**: The service MUST use the hook-to-socket bridge's configured pair ID and event
  envelope rules, including matching pair validation and bounded reconnect behavior.
- **FR-012**: The bot MUST authenticate with a static token, and the WxCC service account MUST
  authenticate through the refresh-token workflow.
- **FR-013**: The service MUST load configuration from `.env`-compatible environment settings and
  validate all required values before processing any message.
- **FR-014**: Root URLs MUST use HTTPS, MAY include a service subdomain, and MUST contain no
  path, query, or fragment; invalid URLs MUST be rejected.
- **FR-015**: Credentials, access tokens, refresh tokens, and secrets MUST remain in
  environment-based configuration and MUST never appear in logs, errors, or artifacts.
- **FR-016**: Webhook, bridge, and message processing MUST be idempotent using stable event or
  message identifiers so duplicate and replayed deliveries have no duplicate effect while the
  identifier remains in the bounded in-memory deduplication window; the window MUST retain the
  latest 1,000 event IDs and latest 1,000 message IDs per conversation using FIFO eviction.
- **FR-017**: Every task transition, API call, error, and significant decision MUST emit a
  structured JSON log entry containing timestamp, operation, outcome, relevant identifiers,
  and redacted error context.
- **FR-018**: Structured logs MUST use the canonical keys `timestamp`, `operation`, `outcome`,
  `conversationId`, `messageId`, `taskId`, `eventId`, and `error` when each value applies.
- **FR-019**: The project MUST maintain contract documentation for Webex Messaging, WxCC, BYOC2
  events, and the hook-to-socket bridge, including request and response bodies and source links.
- **FR-020**: Before implementation of any external endpoint, the exact URL and official source
  link MUST be recorded in code comments; schema differences between lab guidance and the
  published contract MUST be recorded and resolved in `deviations.md` before implementation.
- **FR-021**: Create and update task payloads MUST use only fields explicitly defined by the
  official published contract and MUST NOT introduce local DTO names or lab-only fields.
- **FR-022**: The service MUST surface task creation and append failures, including asynchronous
  failure events, without treating an accepted request as proof of successful completion.

### Key Entities

- **Webex Conversation**: The bot-facing conversation identified by inbound Webex message
  events and associated with at most one currently open Contact Center task.
- **Webex Message**: A text message retrieved by its Webex message ID, with sender identity,
  display name, body, and event identifier.
- **WxCC Task**: The Contact Center interaction identified by the official task ID and tracked
  through inbound lifecycle events and closure state.
- **Task Message**: An inbound text payload appended to an existing task using the official
  task-message schema.
- **Bridge Event Envelope**: The hook-to-socket event containing pair identity, bridge event
  identity, receive timestamp, content type, and original application payload.
- **Contract Record**: Documentation of an external endpoint or event schema, source URL,
  request/response shape, validation rules, and any approved deviation.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In acceptance testing, 100% of valid first messages create exactly one task and
  100% of valid follow-up messages for an open conversation append to that same task.
- **SC-002**: In replay testing, 100% of duplicated webhook deliveries produce zero additional
  tasks and zero additional task messages.
- **SC-003**: In direction tests, 100% of outbound lifecycle and task-message events are ignored
  and result in zero Webex conversation sends.
- **SC-004**: In validation tests, 100% of empty, non-text, malformed, schema-invalid, or
  invalid-configuration inputs are rejected before task mutation.
- **SC-005**: Operators can correlate every accepted, rejected, failed, and transitioned event
  to a conversation, message, task, or bridge event identifier using structured logs, with no
  credential or token disclosure in the log set.
- **SC-006**: A closed conversation receives exactly one
  `This chat has ended. Send another message to start a new chat.` notice and creates no task
  for the first post-closure message; the next valid message creates a distinct task in 100% of
  closure tests.
- **SC-007**: The service reaches ready state only with valid configuration and an active
  required bridge socket, and records each disconnect and reconnect outcome.

## Assumptions

- The lab administrator has configured the Webex Custom Messaging asset, business address,
  entry point, flow, subscriptions, and webhook target described in the business guide.
- The externally hosted hook-to-socket service is available and its pair ID, HTTP base URL,
  websocket base URL, timeout, and reconnect settings are supplied through configuration.
- The official published Webex and WxCC OpenAPI specifications remain the authority when the
  lab guide's examples differ; the `/v2/tasks` contract is the required implementation target.
- The bot's static token and WxCC refresh-token credentials are provisioned outside source
  control and exposed only through environment-based configuration.
- Conversation state is held in single-process memory for this lab and is lost on restart;
  durable restart recovery and multi-instance coordination are out of scope.
- Attachments, transcript retrieval, and non-text channels are outside this lab feature.
- A user-facing end-of-chat notification can be sent through the bot's supported Webex
  Messaging capability.

## External Contract Sources and Pre-Implementation Gate

The following sources govern implementation and must be reviewed before code is written:

- Webex OpenAPI specifications: https://github.com/webex/webex-openapi-specs
- Webex Messages API: https://developer.webex.com/docs/api/v1/messages
- Webex People API: https://developer.webex.com/docs/api/v1/people
- Webex authentication: https://developer.webex.com/docs/authentication
- WxCC Create Task API: https://developer.webex.com/webex-contact-center/docs/api/v1/tasks-call-control/create-task
- WxCC Task Messages API: https://developer.webex.com/webex-contact-center/docs/api/v1/tasks-call-control/task-messages
- WxCC Subscriptions API: https://developer.webex.com/webex-contact-center/docs/api/v1/subscriptions
- WxCC webhook guidance: https://developer.webex.com/docs/api/guides/webhooks-cc
- Lab business flow: `docs/bring-your-own-custom-messaging-channel.md`
- Lab bridge contract: `docs/hook-to-socket-spec.md`

The exact endpoint URLs, request and response bodies, and official specification source links
must be captured in implementation comments and contract documentation. Any disagreement
between the lab guide and the published schema must be recorded in `deviations.md`, approved,
and resolved before implementation proceeds.
