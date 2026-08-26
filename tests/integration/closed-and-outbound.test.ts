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

describe("integration: US3 closed conversation and fresh task", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("sends the fixed notice for the first post-closure message and creates a fresh task for the next one", async () => {
    const messageFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-messaging", "get-message-valid-text.json"),
    );
    const personFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-people", "person-collection-response.json"),
    );
    const createTaskResponseFixture = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-create-task", "create-task-response.json"),
    );

    let sendMessageCallCount = 0;
    let createTaskCallCount = 0;
    let appendCallCount = 0;
    const calls = installFakeFetch([
      {
        pattern: /\/v1\/messages\/[^?]+$/,
        respond: () => new Response(JSON.stringify(messageFixture), { status: 200 }),
      },
      {
        pattern: /\/v1\/messages$/,
        respond: () => {
          sendMessageCallCount += 1;
          return new Response(JSON.stringify({ id: "notice-id", roomId: "room-closed-1", text: "x" }), {
            status: 200,
          });
        },
      },
      {
        pattern: /\/v1\/people\?/,
        respond: () => new Response(JSON.stringify(personFixture), { status: 200 }),
      },
      {
        pattern: /\/v2\/tasks\/[^/]+\/messages$/,
        respond: () => {
          appendCallCount += 1;
          return new Response(JSON.stringify({ data: { id: "should-not-append" } }), { status: 202 });
        },
      },
      {
        pattern: /\/v2\/tasks$/,
        respond: () => {
          createTaskCallCount += 1;
          return new Response(JSON.stringify(createTaskResponseFixture), { status: 201 });
        },
      },
    ]);

    const conversationStore = new ConversationStore();
    conversationStore.transitionToPending("room-closed-1");
    conversationStore.transitionToOpen("room-closed-1", "old-task-id");
    conversationStore.transitionToClosed("room-closed-1");

    const deps: InboundWebexDeps = {
      config: testConfig(),
      conversationStore,
      wxccAuth: fakeWxccAuth(),
    };

    // First post-closure message: expect exactly the fixed notice, zero task mutation.
    await processInboundWebexEvent(deps, "evt-closed-1", {
      resource: "messages",
      event: "created",
      data: { id: "msg-closed-1", roomId: "room-closed-1" },
    });

    assert.equal(sendMessageCallCount, 1, "exactly one end-of-chat notice must be sent");
    assert.equal(createTaskCallCount, 0, "the first post-closure message must not create a task");
    assert.equal(appendCallCount, 0, "the first post-closure message must not append to the closed task");
    assert.equal(conversationStore.get("room-closed-1")?.status, "noticeSent");

    const noticeCall = calls.find((call) => /\/v1\/messages$/.test(call.url));
    const noticeBody = JSON.parse(noticeCall?.init?.body as string) as { text: string; roomId: string };
    assert.equal(noticeBody.text, "This chat has ended. Send another message to start a new chat.");
    assert.equal(noticeBody.roomId, "room-closed-1");

    // Second, distinct message: expect a fresh task and no further notice.
    await processInboundWebexEvent(deps, "evt-closed-2", {
      resource: "messages",
      event: "created",
      data: { id: "msg-closed-2", roomId: "room-closed-1" },
    });

    assert.equal(createTaskCallCount, 1, "the next valid message must create exactly one new task");
    assert.equal(sendMessageCallCount, 1, "no additional notice must be sent for the new-task message");
    assert.equal(conversationStore.get("room-closed-1")?.status, "pending");
    assert.equal(
      conversationStore.get("room-closed-1")?.taskId,
      "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7",
    );
  });
});

describe("integration: US3 outbound events are ignored", () => {
  test("an outbound task lifecycle event never sends a Webex message and does not mutate state", () => {
    const event = {
      ...(loadJsonFile(
        path.join(contractFixturesDir, "wxcc-byoc2-events", "task-new-inbound.json"),
      ) as Record<string, unknown>),
      data: {
        ...((loadJsonFile(
          path.join(contractFixturesDir, "wxcc-byoc2-events", "task-new-inbound.json"),
        ) as Record<string, unknown>).data as Record<string, unknown>),
        direction: "OUTBOUND",
      },
    };

    let fetchCallCount = 0;
    globalThis.fetch = (async () => {
      fetchCallCount += 1;
      throw new Error("no external call should occur for an outbound event");
    }) as typeof fetch;

    try {
      const conversationStore = new ConversationStore();
      conversationStore.transitionToPending("room-outbound-1");
      conversationStore.transitionToOpen("room-outbound-1", "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");
      const before = conversationStore.get("room-outbound-1");

      processInboundWxccEvent({ conversationStore }, "evt-outbound-1", event);

      assert.equal(fetchCallCount, 0, "an outbound event must never trigger an external call");
      assert.deepEqual(conversationStore.get("room-outbound-1"), before);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
