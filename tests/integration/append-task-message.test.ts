import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadJsonFile } from "../../src/contracts/validator.ts";
import { ConversationStore } from "../../src/state/conversation-store.ts";
import { processInboundWebexEvent, type InboundWebexDeps } from "../../src/messaging/inbound-webex.ts";
import { processInboundWxccEvent } from "../../src/messaging/wxcc-events.ts";
import type { Config } from "../../src/config/index.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const contractFixturesDir = path.join(here, "..", "contract", "fixtures");

function testConfig(): Config {
  return {
    webex: { botToken: "bot-token", botEmail: "bot@example.com", apiRootUrl: "https://webexapis.com" },
    wxcc: {
      apiRootUrl: "https://api.wxcc-us1.example.com",
      clientId: "client-id",
      clientSecret: "client-secret",
      refreshToken: "refresh-token",
      channel: "my-custom-channel",
      businessAddress: "support@channel.biz",
    },
    bridge: {
      httpBaseUrl: "https://bridge.internal.example",
      wsBaseUrl: "wss://bridge.internal.example",
      pairId: "lab_pair_01",
      webhookTimeoutMs: 10_000,
      reconnectDelayMs: 1000,
    },
    runtime: { logLevel: "info" },
  };
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}
interface FetchHandler {
  pattern: RegExp;
  respond: (url: string, init?: RequestInit) => Response;
}

const originalFetch = globalThis.fetch;

function installFakeFetch(handlers: FetchHandler[]): FetchCall[] {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input.toString();
    calls.push({ url, init });
    const handler = handlers.find((candidate) => candidate.pattern.test(url));
    if (!handler) {
      throw new Error(`Unhandled fetch call to ${url}`);
    }
    return handler.respond(url, init);
  }) as typeof fetch;
  return calls;
}

function fakeWxccAuth() {
  return { getAccessToken: async (): Promise<string> => "wxcc-access-token" };
}

describe("integration: US2 append-to-open-task flow", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("appends a follow-up message to the existing open task and creates no new task", async () => {
    const messageFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-messaging", "get-message-valid-text.json"),
    );
    const appendResponseFixture = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-task-message", "task-message-response.json"),
    );

    let appendCallCount = 0;
    let createTaskCallCount = 0;
    const calls = installFakeFetch([
      {
        pattern: /\/v1\/messages\//,
        respond: () => new Response(JSON.stringify(messageFixture), { status: 200 }),
      },
      {
        pattern: /\/v2\/tasks\/[^/]+\/messages$/,
        respond: () => {
          appendCallCount += 1;
          return new Response(JSON.stringify(appendResponseFixture), { status: 202 });
        },
      },
      {
        pattern: /\/v2\/tasks$/,
        respond: () => {
          createTaskCallCount += 1;
          return new Response(JSON.stringify({ data: { id: "should-not-be-created" } }), {
            status: 201,
          });

        },
      },
    ]);

    const conversationStore = new ConversationStore();
    conversationStore.transitionToPending("room-open-1");
    conversationStore.transitionToOpen("room-open-1", "existing-task-id");

    const deps: InboundWebexDeps = {
      config: testConfig(),
      conversationStore,
      wxccAuth: fakeWxccAuth(),
    };

    await processInboundWebexEvent(deps, "evt-open-1", {
      resource: "messages",
      event: "created",
      data: { id: "msg-open-1", roomId: "room-open-1" },
    });

    assert.equal(appendCallCount, 1, "exactly one append request must be sent");
    assert.equal(createTaskCallCount, 0, "no new task must be created for an open conversation");

    const appendCall = calls.find((call) => /\/v2\/tasks\/[^/]+\/messages$/.test(call.url));
    assert.ok(appendCall?.url.includes("existing-task-id"));

    const state = conversationStore.get("room-open-1");
    assert.equal(state?.status, "open");
    assert.equal(state?.taskId, "existing-task-id");
  });

  test("opens a pending task from a sparse task:new acknowledgement, then appends the next Webex message", async () => {
    const taskNew = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-byoc2-events", "task-new-sparse.json"),
    ) as { data: { taskId: string } };
    const messageFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-messaging", "get-message-valid-text.json"),
    );
    const appendResponseFixture = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-task-message", "task-message-response.json"),
    );
    let appendCallCount = 0;

    installFakeFetch([
      {
        pattern: /\/v1\/messages\//,
        respond: () => new Response(JSON.stringify(messageFixture), { status: 200 }),
      },
      {
        pattern: /\/v2\/tasks\/[^/]+\/messages$/,
        respond: () => {
          appendCallCount += 1;
          return new Response(JSON.stringify(appendResponseFixture), { status: 202 });
        },
      },
    ]);

    const conversationStore = new ConversationStore();
    conversationStore.transitionToPending("room-sparse");
    conversationStore.recordProvisionalTaskId("room-sparse", taskNew.data.taskId);
    processInboundWxccEvent({ conversationStore }, "bridge-task-new-sparse", taskNew);
    assert.equal(conversationStore.get("room-sparse")?.status, "open");

    await processInboundWebexEvent(
      {
        config: testConfig(),
        conversationStore,
        wxccAuth: fakeWxccAuth(),
      },
      "bridge-webex-follow-up",
      {
        resource: "messages",
        event: "created",
        data: { id: "msg-sparse-follow-up", roomId: "room-sparse" },
      },
    );

    assert.equal(appendCallCount, 1);
    assert.equal(conversationStore.get("room-sparse")?.taskId, taskNew.data.taskId);
  });

  test("a replayed webhook event produces zero additional append effects", async () => {
    const messageFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-messaging", "get-message-valid-text.json"),
    );
    const appendResponseFixture = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-task-message", "task-message-response.json"),
    );

    let appendCallCount = 0;
    installFakeFetch([
      {
        pattern: /\/v1\/messages\//,
        respond: () => new Response(JSON.stringify(messageFixture), { status: 200 }),
      },
      {
        pattern: /\/v2\/tasks\/[^/]+\/messages$/,
        respond: () => {
          appendCallCount += 1;
          return new Response(JSON.stringify(appendResponseFixture), { status: 202 });
        },
      },
    ]);

    const conversationStore = new ConversationStore();
    conversationStore.transitionToPending("room-open-2");
    conversationStore.transitionToOpen("room-open-2", "existing-task-id-2");

    const deps: InboundWebexDeps = {
      config: testConfig(),
      conversationStore,
      wxccAuth: fakeWxccAuth(),
    };

    const payload = {
      resource: "messages",
      event: "created",
      data: { id: "msg-open-2", roomId: "room-open-2" },
    };

    await processInboundWebexEvent(deps, "evt-open-2", payload);
    await processInboundWebexEvent(deps, "evt-open-2", payload);

    assert.equal(appendCallCount, 1, "replaying the same bridge event must not append twice");
  });

  test("logs an append failure without creating a task when the append request fails", async () => {
    const messageFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-messaging", "get-message-valid-text.json"),
    );

    let createTaskCallCount = 0;
    installFakeFetch([
      {
        pattern: /\/v1\/messages\//,
        respond: () => new Response(JSON.stringify(messageFixture), { status: 200 }),
      },
      {
        pattern: /\/v2\/tasks\/[^/]+\/messages$/,
        respond: () => new Response(JSON.stringify({ message: "server error" }), { status: 500 }),
      },
      {
        pattern: /\/v2\/tasks$/,
        respond: () => {
          createTaskCallCount += 1;
          return new Response(JSON.stringify({ data: { id: "should-not-be-created" } }), {
            status: 201,
          });
        },
      },
    ]);

    const conversationStore = new ConversationStore();
    conversationStore.transitionToPending("room-open-3");
    conversationStore.transitionToOpen("room-open-3", "existing-task-id-3");

    const deps: InboundWebexDeps = {
      config: testConfig(),
      conversationStore,
      wxccAuth: fakeWxccAuth(),
    };

    const originalWrite = process.stdout.write.bind(process.stdout);
    const lines: string[] = [];
    process.stdout.write = ((chunk: string) => {
      lines.push(chunk.toString());
      return true;
    }) as typeof process.stdout.write;

    try {
      await processInboundWebexEvent(deps, "evt-open-3", {
        resource: "messages",
        event: "created",
        data: { id: "msg-open-3", roomId: "room-open-3" },
      });
    } finally {
      process.stdout.write = originalWrite;
    }

    assert.equal(createTaskCallCount, 0);
    const records = lines
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const failureRecord = records.find(
      (record) => record.operation === "wxcc.appendTaskMessage" && record.outcome === "failure",
    );
    assert.ok(failureRecord, "expected a structured failure log for wxcc.appendTaskMessage");
    assert.equal(failureRecord?.taskId, "existing-task-id-3");

    // The conversation remains open; the failed append does not fabricate a new task.
    assert.equal(conversationStore.get("room-open-3")?.status, "open");
  });
});

describe("integration: US2 inbound WxCC task-message lifecycle events", () => {
  test("processes an inbound task-message:appended event and logs success without changing status", () => {
    const event = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-byoc2-events", "task-message-appended-inbound.json"),
    );
    const conversationStore = new ConversationStore();
    conversationStore.transitionToPending("room-wx-1");
    conversationStore.transitionToOpen("room-wx-1", "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");

    const originalWrite = process.stdout.write.bind(process.stdout);
    const lines: string[] = [];
    process.stdout.write = ((chunk: string) => {
      lines.push(chunk.toString());
      return true;
    }) as typeof process.stdout.write;
    try {
      processInboundWxccEvent({ conversationStore }, "evt-wx-1", event);
    } finally {
      process.stdout.write = originalWrite;
    }

    assert.equal(conversationStore.get("room-wx-1")?.status, "open");
    const records = lines.map((line) => JSON.parse(line.trim()) as Record<string, unknown>);
    const record = records.find((r) => r.operation === "wxcc.taskMessage.appended");
    assert.ok(record);
    assert.equal(record?.outcome, "success");
  });

  test("processes an inbound task-message:append-failed event and logs failure", () => {
    const event = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-byoc2-events", "task-message-append-failed-inbound.json"),
    );
    const conversationStore = new ConversationStore();
    conversationStore.transitionToPending("room-wx-2");
    conversationStore.transitionToOpen("room-wx-2", "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");

    const originalWrite = process.stdout.write.bind(process.stdout);
    const lines: string[] = [];
    process.stdout.write = ((chunk: string) => {
      lines.push(chunk.toString());
      return true;
    }) as typeof process.stdout.write;
    try {
      processInboundWxccEvent({ conversationStore }, "evt-wx-2", event);
    } finally {
      process.stdout.write = originalWrite;
    }

    const records = lines.map((line) => JSON.parse(line.trim()) as Record<string, unknown>);
    const record = records.find((r) => r.operation === "wxcc.taskMessage.appendFailed");
    assert.ok(record);
    assert.equal(record?.outcome, "failure");
    assert.equal(record?.reason, "INVALID_CONTENT");
  });

  test("delivers an outbound task-message:appended event to Webex without calling WxCC", async () => {
    const event = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-byoc2-events", "task-message-appended-outbound.json"),
    );
    const conversationStore = new ConversationStore();
    conversationStore.transitionToPending("room-wx-3");
    conversationStore.transitionToOpen("room-wx-3", "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");

    const originalFetch = globalThis.fetch;
    let fetchCallCount = 0;
    globalThis.fetch = (async (url: string) => {
      fetchCallCount += 1;
      assert.match(url, /webexapis\.com\/v1\/messages$/);
      return new Response(JSON.stringify({
        id: "webex-outbound-1",
        roomId: "room-wx-3",
        text: "Outbound asset message",
      }), { status: 200 });
    }) as typeof fetch;
    try {
      await processInboundWxccEvent(
        { conversationStore, config: testConfig() },
        "evt-wx-4",
        event,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(fetchCallCount, 1);
    assert.equal(conversationStore.get("room-wx-3")?.status, "open");
  });
});
