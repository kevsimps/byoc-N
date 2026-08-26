import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadJsonFile } from "../../src/contracts/validator.ts";
import { ConversationStore } from "../../src/state/conversation-store.ts";
import { processInboundWxccEvent } from "../../src/messaging/wxcc-events.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, "fixtures", "wxcc-byoc2-events");

function loadFixture(name: string): unknown {
  return loadJsonFile(path.join(fixturesDir, name));
}

function captureLogs(run: () => void): Record<string, unknown>[] {
  const originalWrite = process.stdout.write.bind(process.stdout);
  const lines: string[] = [];
  process.stdout.write = ((chunk: string) => {
    lines.push(chunk.toString());
    return true;
  }) as typeof process.stdout.write;
  try {
    run();
  } finally {
    process.stdout.write = originalWrite;
  }
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/**
 * Contract tests for WxCC BYOC2 task lifecycle and task-message events.
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
 * Guide: https://developer.webex.com/docs/api/guides/webhooks-cc
 * specs/001-webex-wxcc-messaging/contracts/wxcc-events-byoc2.md
 */
describe("contract: WxCC BYOC2 events", () => {
  test("task:new (INBOUND) opens the task tracked for its taskId", () => {
    const event = loadFixture("task-new-inbound.json");
    const store = new ConversationStore();
    store.transitionToPending("room-a");
    store.recordProvisionalTaskId("room-a", "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");

    const records = captureLogs(() => processInboundWxccEvent({ conversationStore: store }, "evt-a", event));

    assert.equal(store.get("room-a")?.status, "open");
    assert.ok(records.some((r) => r.operation === "wxcc.task.new" && r.outcome === "success"));
  });

  test("task:failed (INBOUND) marks the task failed and preserves the recorded task ID", () => {
    const event = loadFixture("task-failed-inbound.json");
    const store = new ConversationStore();
    store.transitionToPending("room-b");
    store.recordProvisionalTaskId("room-b", "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");

    const records = captureLogs(() => processInboundWxccEvent({ conversationStore: store }, "evt-b", event));

    const state = store.get("room-b");
    assert.equal(state?.status, "failed");
    assert.equal(state?.taskId, "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");
    const record = records.find((r) => r.operation === "wxcc.task.failed");
    assert.equal(record?.outcome, "failure");
    assert.equal(record?.reason, "CONVERSATION_ALREADY_OPEN");
  });

  test("task:ended (INBOUND) closes an open task", () => {
    const event = loadFixture("task-ended-inbound.json");
    const store = new ConversationStore();
    store.transitionToPending("room-c");
    store.transitionToOpen("room-c", "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");

    const records = captureLogs(() => processInboundWxccEvent({ conversationStore: store }, "evt-c", event));

    assert.equal(store.get("room-c")?.status, "closed");
    assert.ok(records.some((r) => r.operation === "wxcc.task.ended" && r.outcome === "success"));
  });

  test("task-message:appended (OUTBOUND) is ignored and never changes conversation state", () => {
    const event = loadFixture("task-message-appended-outbound.json");
    const store = new ConversationStore();
    store.transitionToPending("room-d");
    store.transitionToOpen("room-d", "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");
    const before = store.get("room-d");

    const records = captureLogs(() => processInboundWxccEvent({ conversationStore: store }, "evt-d", event));

    assert.deepEqual(store.get("room-d"), before);
    assert.ok(records.some((r) => r.operation === "wxcc.event.direction" && r.outcome === "ignored"));
  });

  test("an event failing BYOC2 schema validation is rejected without changing state", () => {
    const event = loadFixture("invalid-missing-required-fields.json");
    const store = new ConversationStore();

    const records = captureLogs(() => processInboundWxccEvent({ conversationStore: store }, "evt-e", event));

    assert.equal(store.size(), 0);
    assert.ok(records.some((r) => r.operation === "wxcc.event.validate" && r.outcome === "rejected"));
  });

  test("an event referencing an untracked taskId is skipped without error", () => {
    const event = loadFixture("task-new-inbound.json");
    const store = new ConversationStore();

    const records = captureLogs(() => processInboundWxccEvent({ conversationStore: store }, "evt-f", event));

    assert.ok(records.some((r) => r.operation === "wxcc.event.unknownTask" && r.outcome === "skipped"));
  });
});
