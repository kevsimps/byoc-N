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

export type FieldType = "string" | "number" | "boolean" | "object" | "array";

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
 */
export const WEBEX_MESSAGE_SCHEMA: Schema = {
  name: "WebexMessage",
  fields: [
    { path: "id", type: "string", required: true },
    { path: "roomId", type: "string", required: true },
    { path: "personEmail", type: "string", required: true },
    { path: "created", type: "string", required: true },
    { path: "text", type: "string", required: false },
  ],
};

/**
 * Contract: `GET /v1/people?email=` official `PersonCollectionResponse`.
 * Source: specs/001-webex-wxcc-messaging/contracts/webex-people.md
 */
export const WEBEX_PERSON_COLLECTION_SCHEMA: Schema = {
  name: "PersonCollectionResponse",
  fields: [{ path: "items", type: "array", required: true }],
};

/**
 * Contract: `POST /v1/messages` official `Message` response.
 * Source: specs/001-webex-wxcc-messaging/contracts/webex-messaging.md
 */
export const WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA: Schema = {
  name: "WebexSendMessageResponse",
  fields: [
    { path: "id", type: "string", required: true },
    { path: "roomId", type: "string", required: true },
    { path: "text", type: "string", required: true },
  ],
};

/**
 * Contract: `POST /v2/tasks` official `CreateTaskRequestV2` response envelope.
 * Source: specs/001-webex-wxcc-messaging/contracts/wxcc-tasks.md
 */
export const WXCC_CREATE_TASK_RESPONSE_SCHEMA: Schema = {
  name: "CreateTaskResponse",
  fields: [{ path: "data.id", type: "string", required: true }],
};

/**
 * Contract: `POST /v2/tasks/{taskId}/messages` official `TaskMessageRequest` response envelope.
 * Source: specs/001-webex-wxcc-messaging/contracts/wxcc-tasks.md
 */
export const WXCC_TASK_MESSAGE_RESPONSE_SCHEMA: Schema = {
  name: "TaskMessageResponse",
  fields: [{ path: "data.id", type: "string", required: true }],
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
    { path: "comciscotimestamp", type: "number", required: true },
    { path: "datacontenttype", type: "string", required: true },
    { path: "data", type: "object", required: true },
    { path: "data.taskId", type: "string", required: true },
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
 * Validates a WxCC event against the official BYOC2 envelope shape (FR-008) and resolves its
 * direction using `data.direction` for task lifecycle events and `data.messageDirection` for
 * task-message events (FR-009), per
 * specs/001-webex-wxcc-messaging/contracts/wxcc-events-byoc2.md.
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

  const directionField = isLifecycleEvent ? "direction" : "messageDirection";
  const directionValue = record.data[directionField];

  if (directionValue !== "INBOUND" && directionValue !== "OUTBOUND") {
    return {
      valid: false,
      errors: [
        `Byoc2Event: field "data.${directionField}" must be one of INBOUND, OUTBOUND`,
      ],
    };
  }

  return {
    valid: true,
    errors: [],
    eventType: record.type,
    direction: directionValue,
  };
}
