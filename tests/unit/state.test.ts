import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ConversationStore } from "../../src/state/conversation-store.ts";
import { checkAndMarkSeen, hasSeen, MAX_TRACKED_IDS_PER_CONVERSATION } from "../../src/state/idempotency.ts";

describe("state/idempotency", () => {
  test("marks a new ID as seen and reports it was not already seen", () => {
    const { alreadySeen, ids } = checkAndMarkSeen([], "evt-1");
    assert.equal(alreadySeen, false);
    assert.deepEqual(ids, ["evt-1"]);
  });

  test("reports an existing ID as already seen without duplicating it", () => {
    const { alreadySeen, ids } = checkAndMarkSeen(["evt-1", "evt-2"], "evt-1");
    assert.equal(alreadySeen, true);
    assert.deepEqual(ids, ["evt-1", "evt-2"]);
  });

  test("evicts the oldest ID once more than 1000 IDs are tracked (FIFO)", () => {
    let ids: string[] = [];
    for (let i = 0; i < MAX_TRACKED_IDS_PER_CONVERSATION; i += 1) {
      ids = checkAndMarkSeen(ids, `evt-${i}`).ids;
    }
    assert.equal(ids.length, MAX_TRACKED_IDS_PER_CONVERSATION);
    assert.equal(ids[0], "evt-0");

    const result = checkAndMarkSeen(ids, "evt-overflow");
    assert.equal(result.ids.length, MAX_TRACKED_IDS_PER_CONVERSATION);
    assert.equal(result.ids[0], "evt-1", "oldest ID evt-0 must be evicted FIFO");
    assert.ok(result.ids.includes("evt-overflow"));
    assert.ok(!result.ids.includes("evt-0"));
  });

  test("hasSeen does not mutate and reflects current membership", () => {
    assert.equal(hasSeen(["a", "b"], "b"), true);
    assert.equal(hasSeen(["a", "b"], "c"), false);
  });
});

describe("state/conversation-store lifecycle transitions", () => {
  test("starts unknown and moves to pending on create-task acceptance", () => {
    const store = new ConversationStore();
    assert.equal(store.get("conv-1"), undefined);
    const pending = store.transitionToPending("conv-1");
    assert.equal(pending.status, "pending");
    assert.equal(pending.closureNoticeSent, false);
  });

  test("moves pending -> open on inbound task:new with the acknowledged task ID", () => {
    const store = new ConversationStore();
    store.transitionToPending("conv-1");
    const open = store.transitionToOpen("conv-1", "task-123");
    assert.equal(open.status, "open");
    assert.equal(open.taskId, "task-123");
  });

  test("moves pending -> failed on inbound task:failed and preserves an existing task ID", () => {
    const store = new ConversationStore();
    store.transitionToPending("conv-1");
    const failed = store.transitionToFailed("conv-1", "existing-task-id");
    assert.equal(failed.status, "failed");
    assert.equal(failed.taskId, "existing-task-id");
  });

  test("moves open -> closed on inbound task:ended", () => {
    const store = new ConversationStore();
    store.transitionToPending("conv-1");
    store.transitionToOpen("conv-1", "task-123");
    const closed = store.transitionToClosed("conv-1");
    assert.equal(closed.status, "closed");
  });

  test("moves closed -> noticeSent when the fixed end-of-chat notice is sent", () => {
    const store = new ConversationStore();
    store.transitionToPending("conv-1");
    store.transitionToOpen("conv-1", "task-123");
    store.transitionToClosed("conv-1");
    const noticeSent = store.transitionToNoticeSent("conv-1");
    assert.equal(noticeSent.status, "noticeSent");
    assert.equal(noticeSent.closureNoticeSent, true);
  });

  test("moves noticeSent -> pending when the next valid message creates a new task", () => {
    const store = new ConversationStore();
    store.transitionToPending("conv-1");
    store.transitionToOpen("conv-1", "task-123");
    store.transitionToClosed("conv-1");
    store.transitionToNoticeSent("conv-1");
    const pendingAgain = store.transitionToPending("conv-1");
    assert.equal(pendingAgain.status, "pending");
    assert.equal(pendingAgain.closureNoticeSent, false);
  });

  test("tracks processed event IDs per conversation with 1000-ID FIFO eviction", () => {
    const store = new ConversationStore();
    for (let i = 0; i < 1000; i += 1) {
      store.markEventProcessed("conv-1", `evt-${i}`);
    }
    assert.equal(store.hasProcessedEvent("conv-1", "evt-0"), true);
    store.markEventProcessed("conv-1", "evt-1000");
    assert.equal(store.hasProcessedEvent("conv-1", "evt-0"), false, "oldest event ID evicted");
    assert.equal(store.hasProcessedEvent("conv-1", "evt-1000"), true);
  });

  test("tracks processed message IDs per conversation independently of event IDs", () => {
    const store = new ConversationStore();
    store.markMessageProcessed("conv-1", "msg-1");
    assert.equal(store.hasProcessedMessage("conv-1", "msg-1"), true);
    assert.equal(store.hasProcessedEvent("conv-1", "msg-1"), false);
  });

  test("keeps separate state per conversation ID", () => {
    const store = new ConversationStore();
    store.transitionToOpen("conv-1", "task-a");
    store.transitionToOpen("conv-2", "task-b");
    assert.equal(store.get("conv-1")?.taskId, "task-a");
    assert.equal(store.get("conv-2")?.taskId, "task-b");
    assert.equal(store.size(), 2);
  });
});
