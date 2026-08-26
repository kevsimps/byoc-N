/**
 * Official-schema loading and validation utilities.
 *
 * The published Webex and WxCC OpenAPI specifications
 * (https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 * and https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json)
 * are the source of truth for every shape validated here. To keep the dependency surface
 * minimal (see plan.md Technical Context and Constitution "Zero Known Vulnerabilities"), this
 * project does not import a generic JSON Schema engine; instead it declares the small, explicit
 * field lists required by each contract in `specs/001-webex-wxcc-messaging/contracts/` and
 * validates fixtures/payloads against them before any implementation module consumes them
 * (FR-008, FR-019, FR-021).
 */

import { readFileSync } from "node:fs";

export type FieldType = "string" | "number" | "boolean" | "object" | "array" | "numberOrString";

export interface SchemaField {
  /** Dot-separated path, e.g. `data.taskId`. */
  path: string;
  type: FieldType;
  /** Defaults to `true`. */
  required?: boolean;
  /** When set, the string value (if present) must be one of these. */
  enum?: readonly string[];
  /** When set, string/array values must have at least this length. */
  minLength?: number;
  /** When true, an explicit `null` satisfies this field even though `type` would otherwise reject it. */
  nullable?: boolean;
}

export interface Schema {
  name: string;
  fields: readonly SchemaField[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

function getByPath(payload: unknown, path: string): { present: boolean; value: unknown } {
  const segments = path.split(".");
  let current: unknown = payload;
  for (const segment of segments) {
    if (current === null || typeof current !== "object" || !(segment in (current as object))) {
      return { present: false, value: undefined };
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return { present: true, value: current };
}

function matchesType(value: unknown, type: FieldType): boolean {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "numberOrString":
      return (
        (typeof value === "number" && Number.isFinite(value)) ||
        (typeof value === "string" &&
          value.trim().length > 0 &&
          Number.isFinite(Number(value)))
      );
    case "boolean":
      return typeof value === "boolean";
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
    case "array":
      return Array.isArray(value);
    default:
      return false;
  }
}

/** Loads and parses a JSON fixture or payload file. Throws when the file is missing or not valid JSON. */
export function loadJsonFile(path: string): unknown {
  const content = readFileSync(path, "utf8");
  return JSON.parse(content);
}

/** Validates `payload` against the declarative field list in `schema`. Never throws. */
export function validateAgainstSchema(payload: unknown, schema: Schema): ValidationResult {
  const errors: string[] = [];

  if (payload === null || typeof payload !== "object") {
    return { valid: false, errors: [`${schema.name}: payload must be a JSON object`] };
  }

  for (const field of schema.fields) {
    const required = field.required ?? false;
    const { present, value } = getByPath(payload, field.path);

    if (!present) {
      if (required) {
        errors.push(`${schema.name}: missing required field "${field.path}"`);
      }
      continue;
    }

    if (value === null) {
      if (!field.nullable) {
        errors.push(`${schema.name}: field "${field.path}" must not be null`);
      }
      continue;
    }

    if (!matchesType(value, field.type)) {
      errors.push(`${schema.name}: field "${field.path}" must be of type ${field.type}`);
      continue;
    }

    if (field.minLength !== undefined) {
      const length = typeof value === "string" || Array.isArray(value) ? value.length : -1;
      if (length < field.minLength) {
        errors.push(
          `${schema.name}: field "${field.path}" must have a minimum length of ${field.minLength}`,
        );
      }
    }

    if (field.enum && typeof value === "string" && !field.enum.includes(value)) {
      errors.push(
        `${schema.name}: field "${field.path}" must be one of ${field.enum.join(", ")}`,
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Contract: `GET /v1/messages/{messageId}` official `ListMessage` response.
 * Source: specs/001-webex-wxcc-messaging/contracts/webex-messaging.md
 *
 * Validation boundary: the published `ListMessage` schema declares no `required` properties at
 * all (every field, including `id`/`roomId`/`personEmail`, is schema-optional). `id`, `roomId`,
 * `personEmail`, and `created` are nonetheless enforced as required here because they are the
 * business-required attributes for routing, identity, idempotency, and logging (data-model.md
 * WebexMessage); every other officially published `ListMessage` property is declared below as
 * an optional, type-checked field so the full published shape is recognized even though this
 * project's flat field-list validator (see the module header) cannot express "no fields are
 * required" plus "reject unknown fields" the way a real JSON Schema engine would.
 */
export const WEBEX_MESSAGE_SCHEMA: Schema = {
  name: "WebexMessage",
  fields: [
    { path: "id", type: "string", required: true },
    { path: "roomId", type: "string", required: true },
    { path: "personEmail", type: "string", required: true },
    { path: "created", type: "string", required: true },
    { path: "text", type: "string", required: false },
    { path: "parentId", type: "string", required: false },
    { path: "roomType", type: "string", required: false, enum: ["direct", "group"] },
    { path: "markdown", type: "string", required: false },
    { path: "html", type: "string", required: false },
    { path: "files", type: "array", required: false },
    { path: "attachments", type: "array", required: false },
    { path: "personId", type: "string", required: false },
    { path: "mentionedPeople", type: "array", required: false },
    { path: "mentionedGroups", type: "array", required: false },
    { path: "updated", type: "string", required: false },
    { path: "isVoiceClip", type: "boolean", required: false },
  ],
};

/**
 * Contract: `GET /v1/people?email=` official `PersonCollectionResponse`.
 * Source: specs/001-webex-wxcc-messaging/contracts/webex-people.md
 */
export const WEBEX_PERSON_COLLECTION_SCHEMA: Schema = {
  name: "PersonCollectionResponse",
  fields: [
    { path: "items", type: "array", required: true },
    { path: "notFoundIds", type: "array", required: false, nullable: true },
  ],
};

/**
 * Contract: official `Person` resource, one entry of `PersonCollectionResponse.items[]`.
 * Source: specs/001-webex-wxcc-messaging/contracts/webex-people.md
 *
 * Validation boundary: the published `Person` schema declares no `required` properties, so
 * every field here is optional and only type-checked when present; this schema exists to
 * recognize the complete published property set (rather than only `emails`/`displayName`) even
 * though the flat field-list validator cannot express "exactly these fields, all optional,
 * nothing else" the way a real JSON Schema engine would. `lookupPersonByEmail()` separately
 * enforces the stricter application-required shape (non-empty `emails[0]` and `displayName`)
 * approved as the DEV-002 mapping in deviations.md; this schema does not weaken that check.
 */
export const WEBEX_PERSON_SCHEMA: Schema = {
  name: "Person",
  fields: [
    { path: "id", type: "string", required: false },
    { path: "emails", type: "array", required: false },
    { path: "phoneNumbers", type: "array", required: false },
    { path: "extension", type: "string", required: false },
    { path: "locationId", type: "string", required: false },
    { path: "displayName", type: "string", required: false },
    { path: "nickName", type: "string", required: false },
    { path: "firstName", type: "string", required: false },
    { path: "lastName", type: "string", required: false },
    { path: "avatar", type: "string", required: false },
    { path: "orgId", type: "string", required: false },
    { path: "roles", type: "array", required: false },
    { path: "licenses", type: "array", required: false },
    { path: "department", type: "string", required: false },
    { path: "manager", type: "string", required: false },
    { path: "managerId", type: "string", required: false },
    { path: "title", type: "string", required: false },
    { path: "addresses", type: "array", required: false },
    { path: "created", type: "string", required: false },
    { path: "lastModified", type: "string", required: false },
    { path: "timezone", type: "string", required: false },
    { path: "lastActivity", type: "string", required: false },
    { path: "siteUrls", type: "array", required: false },
    { path: "sipAddresses", type: "array", required: false },
    { path: "xmppFederationJid", type: "string", required: false },
    { path: "status", type: "string", required: false },
    { path: "invitePending", type: "boolean", required: false },
    { path: "loginEnabled", type: "boolean", required: false },
    { path: "type", type: "string", required: false },
  ],
};

/**
 * Contract: `POST /v1/messages` official `Message` response.
 * Source: specs/001-webex-wxcc-messaging/contracts/webex-messaging.md
 *
 * Validation boundary: as with `WEBEX_MESSAGE_SCHEMA` above, the published `Message` schema has
 * no `required` properties; `id`, `roomId`, and `text` are enforced as required here because
 * `sendMessage()` must confirm the fixed notice was actually recorded against the intended room
 * (FR-019), and every other officially published `Message` property is declared as an optional,
 * type-checked field.
 */
export const WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA: Schema = {
  name: "WebexSendMessageResponse",
  fields: [
    { path: "id", type: "string", required: true },
    { path: "roomId", type: "string", required: true },
    { path: "text", type: "string", required: true },
    { path: "roomType", type: "string", required: false, enum: ["direct", "group"] },
    { path: "toPersonId", type: "string", required: false },
    { path: "toPersonEmail", type: "string", required: false },
    { path: "markdown", type: "string", required: false },
    { path: "files", type: "array", required: false },
    { path: "attachments", type: "array", required: false },
    { path: "personId", type: "string", required: false },
    { path: "personEmail", type: "string", required: false },
    { path: "mentionedPeople", type: "array", required: false },
    { path: "mentionedGroups", type: "array", required: false },
    { path: "created", type: "string", required: false },
  ],
};


/**
 * Contract: `POST /v2/tasks` official `CreateTaskRequestV2` response envelope
 * (`CreateTaskResponse` in the published OpenAPI spec, which requires both `meta.orgId` and
 * `data.id`).
 * Source: specs/001-webex-wxcc-messaging/contracts/wxcc-tasks.md
 */
export const WXCC_CREATE_TASK_RESPONSE_SCHEMA: Schema = {
  name: "CreateTaskResponse",
  fields: [
    { path: "meta.orgId", type: "string", required: true },
    { path: "data.id", type: "string", required: true },
  ],
};

/**
 * Contract: `POST /v2/tasks/{taskId}/messages` official `TaskMessageRequest` response envelope
 * (`TaskMessageResponse` in the published OpenAPI spec, which requires both `meta.orgId` and
 * `data.id`).
 * Source: specs/001-webex-wxcc-messaging/contracts/wxcc-tasks.md
 */
export const WXCC_TASK_MESSAGE_RESPONSE_SCHEMA: Schema = {
  name: "TaskMessageResponse",
  fields: [
    { path: "meta.orgId", type: "string", required: true },
    { path: "data.id", type: "string", required: true },
  ],
};

/**
 * Bridge envelope contract. Source: specs/001-webex-wxcc-messaging/contracts/hook-to-socket.md
 * and docs/hook-to-socket-spec.md ("Websocket Event Contract").
 */
export const BRIDGE_ENVELOPE_SCHEMA: Schema = {
  name: "BridgeEventEnvelope",
  fields: [
    { path: "pairId", type: "string", required: true, minLength: 1 },
    { path: "eventId", type: "string", required: true, minLength: 1 },
    { path: "receivedAt", type: "string", required: true },
    { path: "contentType", type: "string", required: true },
    { path: "payload", type: "object", required: true },
  ],
};

/** Bridge webhook producer accepted response. Source: docs/hook-to-socket-spec.md ("Webhook Producer Contract"). */
export const BRIDGE_WEBHOOK_ACCEPTED_SCHEMA: Schema = {
  name: "BridgeWebhookAcceptedResponse",
  fields: [
    { path: "result", type: "string", required: true, enum: ["accepted"] },
    { path: "pairId", type: "string", required: true },
    { path: "eventId", type: "string", required: true },
  ],
};

const BYOC2_BASE_ENVELOPE_SCHEMA: Schema = {
  name: "Byoc2Event",
  fields: [
    { path: "id", type: "string", required: true },
    { path: "specversion", type: "string", required: true },
    { path: "type", type: "string", required: true },
    { path: "source", type: "string", required: true },
    { path: "comciscoorgid", type: "string", required: true },
    // The published examples use epoch milliseconds, while the lab runtime emits this
    // CloudEvents extension as a non-empty string.
    { path: "comciscotimestamp", type: "numberOrString", required: true },
    { path: "datacontenttype", type: "string", required: true },
    { path: "data", type: "object", required: true },
    { path: "data.taskId", type: "string", required: true },
  ],
};

/**
 * Nested `data` fields for BYOC2 task lifecycle events (`task:new`, `task:failed`,
 * `task:ended`), per the representative payloads in
 * docs/bring-your-own-custom-messaging-channel.md ("Subscribe To Task Lifecycle Events") and
 * specs/001-webex-wxcc-messaging/contracts/wxcc-events-byoc2.md. `reason`/`errorMessage` are
 * present only on failure events (e.g. `task:failed`) and are entirely absent -- not merely
 * `null` -- on `task:new`/`task:ended`, so they are optional rather than nullable here.
 */
const BYOC2_LIFECYCLE_DATA_SCHEMA: Schema = {
  name: "Byoc2LifecycleEventData",
  fields: [
    { path: "data.taskId", type: "string", required: true },
    { path: "data.origin", type: "string", required: true },
    { path: "data.destination", type: "string", required: true },
    { path: "data.direction", type: "string", required: true, enum: ["INBOUND", "OUTBOUND"] },
    { path: "data.channelType", type: "string", required: true },
    { path: "data.createdTime", type: "numberOrString", required: true },
    { path: "data.reason", type: "string", required: false, nullable: true },
    { path: "data.errorMessage", type: "string", required: false, nullable: true },
  ],
};

const BYOC2_FAILED_LIFECYCLE_DATA_SCHEMA: Schema = {
  name: "Byoc2FailedLifecycleEventData",
  fields: [
    { path: "data.taskId", type: "string", required: true },
    { path: "data.createdTime", type: "numberOrString", required: true },
    { path: "data.direction", type: "string", required: true, enum: ["INBOUND", "OUTBOUND"] },
    { path: "data.origin", type: "string", required: false, nullable: true },
    { path: "data.destination", type: "string", required: false, nullable: true },
    { path: "data.channelType", type: "string", required: false, nullable: true },
    { path: "data.mediaMgr", type: "string", required: false, nullable: true },
    { path: "data.reason", type: "string", required: false, nullable: true },
    { path: "data.errorMessage", type: "string", required: false, nullable: true },
    { path: "data.failureType", type: "string", required: false, nullable: true },
  ],
};

/**
 * Nested `data` fields for BYOC2 task-message events (`task-message:appended`,
 * `task-message:append-failed`), covering both inbound subscription-webhook and outbound
 * asset-webhook deliveries per docs/bring-your-own-custom-messaging-channel.md ("Subscribe To
 * Task Lifecycle Events" and "Receive Outbound Partner Webhooks"). `data.direction` is present
 * only on inbound deliveries, so it is optional; `data.channelParams` is `null` on
 * append-failure and its nested `message` fields are only meaningful when `channelParams`
 * itself is non-null. The flat field-list validator below cannot express that conditional
 * requirement (it would need real JSON Schema `if`/`then`/`oneOf` support); this is an
 * intentionally accepted validation boundary given the "Zero Known Vulnerabilities" /
 * minimal-dependency-surface decision in this module's header comment, so the nested
 * `channelParams.*` fields are declared optional and are additionally re-checked by
 * `src/messaging/wxcc-events.ts` before use.
 */
const BYOC2_TASK_MESSAGE_DATA_SCHEMA: Schema = {
  name: "Byoc2TaskMessageEventData",
  fields: [
    { path: "data.taskId", type: "string", required: true },
    { path: "data.messageDirection", type: "string", required: true, enum: ["INBOUND", "OUTBOUND"] },
    { path: "data.direction", type: "string", required: false, enum: ["INBOUND", "OUTBOUND"] },
    { path: "data.channelType", type: "string", required: false, nullable: true },
    { path: "data.channel", type: "string", required: false, nullable: true },
    { path: "data.origin", type: "string", required: false, nullable: true },
    { path: "data.destination", type: "string", required: false, nullable: true },
    { path: "data.createdTime", type: "numberOrString", required: false, nullable: true },
    { path: "data.eventDetails", type: "string", required: false, nullable: true },
    { path: "data.channelParams", type: "object", required: false, nullable: true },
    { path: "data.channelParams.type", type: "string", required: false },
    { path: "data.channelParams.message.aliasId", type: "string", required: false },
    { path: "data.channelParams.message.text", type: "string", required: false },
    { path: "data.channelParams.message.timestamp", type: "number", required: false },
    { path: "data.reason", type: "string", required: false, nullable: true },
    { path: "data.errorMessage", type: "string", required: false, nullable: true },
  ],
};

export type Byoc2Direction = "INBOUND" | "OUTBOUND";

export interface Byoc2ValidationResult extends ValidationResult {
  /** Present only when `valid` is true. */
  eventType?: string;
  /** Resolved from `data.direction` (lifecycle events) or `data.messageDirection` (task-message events). */
  direction?: Byoc2Direction;
}

/**
 * Validates a WxCC event against the official BYOC2 envelope shape (FR-008), then against the
 * complete nested lifecycle or task-message `data` shape for its event family, before any
 * business field -- including `data.direction`/`data.messageDirection` -- is read. Direction is
 * resolved using `data.direction` for task lifecycle events and `data.messageDirection` for
 * task-message events (FR-009), per specs/001-webex-wxcc-messaging/contracts/wxcc-events-byoc2.md.
 */
export function validateByoc2Event(payload: unknown): Byoc2ValidationResult {
  const base = validateAgainstSchema(payload, BYOC2_BASE_ENVELOPE_SCHEMA);
  if (!base.valid) {
    return base;
  }

  const record = payload as { type: string; data: Record<string, unknown> };
  const isLifecycleEvent = record.type.startsWith("task:");
  const isTaskMessageEvent = record.type.startsWith("task-message:");

  if (!isLifecycleEvent && !isTaskMessageEvent) {
    return { valid: false, errors: [`Byoc2Event: unsupported event type "${record.type}"`] };
  }

  const dataSchema = isTaskMessageEvent
    ? BYOC2_TASK_MESSAGE_DATA_SCHEMA
    : record.type === "task:failed"
      ? BYOC2_FAILED_LIFECYCLE_DATA_SCHEMA
      : BYOC2_LIFECYCLE_DATA_SCHEMA;
  const dataValidation = validateAgainstSchema(payload, dataSchema);
  if (!dataValidation.valid) {
    return dataValidation;
  }

  const directionField = isLifecycleEvent ? "direction" : "messageDirection";
  const directionValue = record.data[directionField] as Byoc2Direction;

  return {
    valid: true,
    errors: [],
    eventType: record.type,
    direction: directionValue,
  };
}
