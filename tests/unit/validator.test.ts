import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  loadJsonFile,
  validateAgainstSchema,
  validateByoc2Event,
  WEBEX_MESSAGE_SCHEMA,
  WEBEX_PERSON_COLLECTION_SCHEMA,
  WEBEX_PERSON_SCHEMA,
  WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA,
  WXCC_CREATE_TASK_RESPONSE_SCHEMA,
  BRIDGE_ENVELOPE_SCHEMA,
  BRIDGE_WEBHOOK_ACCEPTED_SCHEMA,
} from "../../src/contracts/validator.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, "..", "contract", "fixtures");

describe("contracts/validator loadJsonFile + validateAgainstSchema", () => {
  test("validates the official Webex message fixture", () => {
    const message = loadJsonFile(
      path.join(fixturesDir, "webex-messaging", "get-message-valid-text.json"),
    );
    const result = validateAgainstSchema(message, WEBEX_MESSAGE_SCHEMA);
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("validates the official Webex person collection fixture", () => {
    const collection = loadJsonFile(
      path.join(fixturesDir, "webex-people", "person-collection-response.json"),
    );
    const result = validateAgainstSchema(collection, WEBEX_PERSON_COLLECTION_SCHEMA);
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("accepts a null notFoundIds value returned by Webex", () => {
    const result = validateAgainstSchema(
      { items: [], notFoundIds: null },
      WEBEX_PERSON_COLLECTION_SCHEMA,
    );
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("accepts string timestamp extensions emitted by the lab WxCC runtime", () => {
    const event = {
      id: "event-1",
      specversion: "1.0",
      type: "task:new",
      source: "wxcc",
      comciscoorgid: "org-1",
      comciscotimestamp: "1779785508649",
      datacontenttype: "application/json",
      data: {
        taskId: "task-1",
        origin: "customer@example.com",
        destination: "support@channel.biz",
        direction: "INBOUND",
        channel: "my-custom-channel",
        channelType: "customMessaging",
        createdTime: "1779785508649",
      },
    };
    const result = validateByoc2Event(event);
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("validates each Person item of the official person collection fixture", () => {
    const collection = loadJsonFile(
      path.join(fixturesDir, "webex-people", "person-collection-response.json"),
    ) as { items: unknown[] };
    for (const person of collection.items) {
      const result = validateAgainstSchema(person, WEBEX_PERSON_SCHEMA);
      assert.equal(result.valid, true, result.errors.join("; "));
    }
  });

  test("validates the official Webex send-message response fixture", () => {
    const response = loadJsonFile(
      path.join(fixturesDir, "webex-send-message", "send-message-response.json"),
    );
    const result = validateAgainstSchema(response, WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA);
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("rejects a send-message response missing required fields", () => {
    const result = validateAgainstSchema({ roomId: "room-1" }, WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes("id")));
    assert.ok(result.errors.some((error) => error.includes("text")));
  });

  test("validates the official WxCC create-task response fixture", () => {
    const response = loadJsonFile(
      path.join(fixturesDir, "wxcc-create-task", "create-task-response.json"),
    );
    const result = validateAgainstSchema(response, WXCC_CREATE_TASK_RESPONSE_SCHEMA);
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("rejects a payload missing a required field", () => {
    const result = validateAgainstSchema(
      { meta: { orgId: "cb5901fb-ab66-4377-a7bc-5f0b21896952" }, data: {} },
      WXCC_CREATE_TASK_RESPONSE_SCHEMA,
    );
    assert.equal(result.valid, false);
    assert.ok(result.errors[0]?.includes("data.id"));
  });

  test("rejects a payload missing the required meta.orgId field", () => {
    const result = validateAgainstSchema(
      { meta: {}, data: { id: "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7" } },
      WXCC_CREATE_TASK_RESPONSE_SCHEMA,
    );
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes("meta.orgId")));
  });

  test("rejects a non-object payload", () => {
    const result = validateAgainstSchema("not-an-object", WXCC_CREATE_TASK_RESPONSE_SCHEMA);
    assert.equal(result.valid, false);
  });

  test("validates the bridge envelope fixture", () => {
    const envelope = loadJsonFile(
      path.join(fixturesDir, "hook-to-socket", "envelope-webex-message.json"),
    );
    const result = validateAgainstSchema(envelope, BRIDGE_ENVELOPE_SCHEMA);
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("rejects a malformed bridge envelope missing eventId and payload", () => {
    const envelope = loadJsonFile(
      path.join(fixturesDir, "hook-to-socket", "envelope-malformed-missing-fields.json"),
    );
    const result = validateAgainstSchema(envelope, BRIDGE_ENVELOPE_SCHEMA);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes("eventId")));
    assert.ok(result.errors.some((error) => error.includes("payload")));
  });

  test("validates the bridge webhook accepted response fixture", () => {
    const response = loadJsonFile(
      path.join(fixturesDir, "hook-to-socket", "webhook-accepted-response.json"),
    );
    const result = validateAgainstSchema(response, BRIDGE_WEBHOOK_ACCEPTED_SCHEMA);
    assert.equal(result.valid, true, result.errors.join("; "));
  });
});

describe("contracts/validator validateByoc2Event", () => {
  test("accepts an inbound task:new lifecycle event and resolves direction from data.direction", () => {
    const event = loadJsonFile(path.join(fixturesDir, "wxcc-byoc2-events", "task-new-inbound.json"));
    const result = validateByoc2Event(event);
    assert.equal(result.valid, true, result.errors.join("; "));
    assert.equal(result.eventType, "task:new");
    assert.equal(result.direction, "INBOUND");
  });

  test("accepts an inbound task-message:appended event and resolves direction from data.messageDirection", () => {
    const event = loadJsonFile(
      path.join(fixturesDir, "wxcc-byoc2-events", "task-message-appended-inbound.json"),
    );
    const result = validateByoc2Event(event);
    assert.equal(result.valid, true, result.errors.join("; "));
    assert.equal(result.direction, "INBOUND");
  });

  test("accepts an outbound task-message:appended event and resolves OUTBOUND direction", () => {
    const event = loadJsonFile(
      path.join(fixturesDir, "wxcc-byoc2-events", "task-message-appended-outbound.json"),
    );
    const result = validateByoc2Event(event);
    assert.equal(result.valid, true, result.errors.join("; "));
    assert.equal(result.direction, "OUTBOUND");
  });

  test("accepts task:failed with a preserved existing task ID reason", () => {
    const event = loadJsonFile(
      path.join(fixturesDir, "wxcc-byoc2-events", "task-failed-inbound.json"),
    );
    const result = validateByoc2Event(event);
    assert.equal(result.valid, true, result.errors.join("; "));
    assert.equal(result.eventType, "task:failed");
  });

  test("rejects an event missing required BYOC2 envelope fields", () => {
    const event = loadJsonFile(
      path.join(fixturesDir, "wxcc-byoc2-events", "invalid-missing-required-fields.json"),
    );
    const result = validateByoc2Event(event);
    assert.equal(result.valid, false);
    assert.ok(result.errors.length > 0);
  });

  test("rejects a task lifecycle event whose nested data is missing data.direction (FR-008)", () => {
    const event = loadJsonFile(
      path.join(fixturesDir, "wxcc-byoc2-events", "invalid-lifecycle-missing-nested-field.json"),
    );
    const result = validateByoc2Event(event);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes("data.direction")));
  });

  test("rejects a task-message event whose nested data is missing data.messageDirection (FR-008)", () => {
    const event = loadJsonFile(
      path.join(fixturesDir, "wxcc-byoc2-events", "invalid-task-message-missing-nested-field.json"),
    );
    const result = validateByoc2Event(event);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes("data.messageDirection")));
  });
});
