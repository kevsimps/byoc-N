import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadJsonFile } from "../../src/contracts/validator.ts";
import { ConversationStore } from "../../src/state/conversation-store.ts";
import { processInboundWebexEvent, type InboundWebexDeps } from "../../src/messaging/inbound-webex.ts";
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

describe("integration: US1 create-task flow", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("delivers one valid inbound message and creates exactly one WxCC task", async () => {
    const messageFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-messaging", "get-message-valid-text.json"),
    );
    const personFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-people", "person-collection-response.json"),
    );
    const createTaskResponseFixture = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-create-task", "create-task-response.json"),
    );

    let createTaskCallCount = 0;
    const calls = installFakeFetch([
      {
        pattern: /\/v1\/messages\//,
        respond: () => new Response(JSON.stringify(messageFixture), { status: 200 }),
      },
      {
        pattern: /\/v1\/people\?/,
        respond: () => new Response(JSON.stringify(personFixture), { status: 200 }),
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
    const deps: InboundWebexDeps = {
      config: testConfig(),
      conversationStore,
      wxccAuth: fakeWxccAuth(),
    };

    const payload = {
      resource: "messages",
      event: "created",
      data: { id: "msg-1", roomId: "room-1" },
    };

    await processInboundWebexEvent(deps, "evt-1", payload);

    assert.equal(createTaskCallCount, 1, "exactly one POST /v2/tasks must be sent");
    const state = conversationStore.get("room-1");
    assert.equal(state?.status, "pending");
    assert.equal(state?.taskId, "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");

    const taskCall = calls.find((call) => /\/v2\/tasks$/.test(call.url));
    const body = JSON.parse(taskCall?.init?.body as string) as {
      origin: { id: string; name: string };
    };
    assert.equal(body.origin.id, "customer@example.com");
    assert.equal(body.origin.name, "Customer Name");
  });

  test("rejects a malformed inbound payload without creating a task", async () => {
    const calls = installFakeFetch([]);
    const conversationStore = new ConversationStore();
    const deps: InboundWebexDeps = {
      config: testConfig(),
      conversationStore,
      wxccAuth: fakeWxccAuth(),
    };

    await processInboundWebexEvent(deps, "evt-bad", {
      resource: "messages",
      event: "created",
      data: {},
    });

    assert.equal(calls.length, 0, "a malformed payload must never trigger an external call");
    assert.equal(conversationStore.get("room-1"), undefined);
  });

  test("rejects a non-text (attachment-only) message without creating a task", async () => {
    const messageFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-messaging", "get-message-non-text-attachment.json"),
    );
    const calls = installFakeFetch([
      {
        pattern: /\/v1\/messages\//,
        respond: () => new Response(JSON.stringify(messageFixture), { status: 200 }),
      },
    ]);
    const conversationStore = new ConversationStore();
    const deps: InboundWebexDeps = {
      config: testConfig(),
      conversationStore,
      wxccAuth: fakeWxccAuth(),
    };

    await processInboundWebexEvent(deps, "evt-2", {
      resource: "messages",
      event: "created",
      data: { id: "msg-2", roomId: "room-2" },
    });

    assert.equal(calls.filter((call) => /\/v2\/tasks$/.test(call.url)).length, 0);
    assert.equal(conversationStore.get("room-2")?.status ?? "unknown", "unknown");
  });

  test("emits a structured JSON success log for the create-task decision", async () => {
    const messageFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-messaging", "get-message-valid-text.json"),
    );
    const personFixture = loadJsonFile(
      path.join(contractFixturesDir, "webex-people", "person-collection-response.json"),
    );
    const createTaskResponseFixture = loadJsonFile(
      path.join(contractFixturesDir, "wxcc-create-task", "create-task-response.json"),
    );

    installFakeFetch([
      {
        pattern: /\/v1\/messages\//,
        respond: () => new Response(JSON.stringify(messageFixture), { status: 200 }),
      },
      {
        pattern: /\/v1\/people\?/,
        respond: () => new Response(JSON.stringify(personFixture), { status: 200 }),
      },
      {
        pattern: /\/v2\/tasks$/,
        respond: () => new Response(JSON.stringify(createTaskResponseFixture), { status: 201 }),
      },
    ]);

    const originalWrite = process.stdout.write.bind(process.stdout);
    const lines: string[] = [];
    process.stdout.write = ((chunk: string) => {
      lines.push(chunk.toString());
      return true;
    }) as typeof process.stdout.write;

    try {
      const conversationStore = new ConversationStore();
      const deps: InboundWebexDeps = {
        config: testConfig(),
        conversationStore,
        wxccAuth: fakeWxccAuth(),
      };
      await processInboundWebexEvent(deps, "evt-3", {
        resource: "messages",
        event: "created",
        data: { id: "msg-3", roomId: "room-3" },
      });
    } finally {
      process.stdout.write = originalWrite;
    }

    const records = lines
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    const successRecord = records.find(
      (record) => record.operation === "wxcc.createTask" && record.outcome === "success",
    );
    assert.ok(successRecord, "expected a structured success log for wxcc.createTask");
    assert.equal(successRecord?.conversationId, "room-3");
    assert.equal(successRecord?.taskId, "044ea619-a0ad-41a3-9ed9-c2563a9bd6b7");
    assert.ok(successRecord?.timestamp);
  });
});
