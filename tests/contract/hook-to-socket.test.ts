import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadJsonFile, BRIDGE_ENVELOPE_SCHEMA, BRIDGE_WEBHOOK_ACCEPTED_SCHEMA, validateAgainstSchema } from "../../src/contracts/validator.ts";
import { sendBridgeWebhookEvent, BridgeWebhookError } from "../../src/integrations/bridge/webhook.ts";
import { BridgeSocketClient, BridgePairIdError } from "../../src/integrations/bridge/socket.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, "fixtures", "hook-to-socket");

/**
 * Contract tests for the hook-to-socket bridge.
 * Governing source: docs/hook-to-socket-spec.md
 * Contract record: specs/001-webex-wxcc-messaging/contracts/hook-to-socket.md
 */
describe("contract: bridge event envelope", () => {
  test("a valid envelope satisfies the official envelope shape", () => {
    const envelope = loadJsonFile(path.join(fixturesDir, "envelope-webex-message.json"));
    const result = validateAgainstSchema(envelope, BRIDGE_ENVELOPE_SCHEMA);
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("a malformed envelope missing eventId/payload fails validation", () => {
    const envelope = loadJsonFile(path.join(fixturesDir, "envelope-malformed-missing-fields.json"));
    const result = validateAgainstSchema(envelope, BRIDGE_ENVELOPE_SCHEMA);
    assert.equal(result.valid, false);
  });
});

describe("contract: bridge PAIR_ID validation", () => {
  test("accepts a pair ID matching [a-zA-Z0-9_-]{1,64}", () => {
    assert.doesNotThrow(() => new BridgeSocketClient({
      wsBaseUrl: "wss://bridge.internal.example",
      pairId: "lab_pair_01",
      initialReconnectDelayMs: 1000,
      onEnvelope: () => {},
    }));
  });

  test("rejects a pair ID containing invalid characters", () => {
    assert.throws(
      () =>
        new BridgeSocketClient({
          wsBaseUrl: "wss://bridge.internal.example",
          pairId: "invalid pair id!",
          initialReconnectDelayMs: 1000,
          onEnvelope: () => {},
        }),
      BridgePairIdError,
    );
  });

  test("rejects a pair ID longer than 64 characters", () => {
    assert.throws(
      () =>
        new BridgeSocketClient({
          wsBaseUrl: "wss://bridge.internal.example",
          pairId: "a".repeat(65),
          initialReconnectDelayMs: 1000,
          onEnvelope: () => {},
        }),
      BridgePairIdError,
    );
  });
});

describe("contract: bridge webhook responses", () => {
  test("a 202 accepted response satisfies the official accepted-response shape", () => {
    const response = loadJsonFile(path.join(fixturesDir, "webhook-accepted-response.json"));
    const result = validateAgainstSchema(response, BRIDGE_WEBHOOK_ACCEPTED_SCHEMA);
    assert.equal(result.valid, true, result.errors.join("; "));
  });

  test("sendBridgeWebhookEvent validates status and result before treating an event as accepted", async () => {
    const acceptedFixture = loadJsonFile(path.join(fixturesDir, "webhook-accepted-response.json"));
    const fakeFetch = (async () => new Response(JSON.stringify(acceptedFixture), { status: 202 })) as typeof fetch;

    const result = await sendBridgeWebhookEvent({
      httpBaseUrl: "https://bridge.internal.example",
      pairId: "lab_pair_01",
      payload: { hello: "world" },
      timeoutMs: 5000,
      fetchImpl: fakeFetch,
    });

    assert.equal(result.accepted, true);
    if (result.accepted) {
      assert.equal(result.eventId, "evt_01J0000000000000000000A1");
    }
  });

  test("sendBridgeWebhookEvent surfaces a documented PAIR_NOT_CONNECTED rejection without throwing", async () => {
    const rejectedFixture = loadJsonFile(
      path.join(fixturesDir, "webhook-rejected-pair-not-connected.json"),
    );
    const fakeFetch = (async () => new Response(JSON.stringify(rejectedFixture), { status: 404 })) as typeof fetch;

    const result = await sendBridgeWebhookEvent({
      httpBaseUrl: "https://bridge.internal.example",
      pairId: "lab_pair_01",
      payload: { hello: "world" },
      timeoutMs: 5000,
      fetchImpl: fakeFetch,
    });

    assert.equal(result.accepted, false);
    if (!result.accepted) {
      assert.equal(result.status, 404);
      assert.equal(result.reasonCode, "PAIR_NOT_CONNECTED");
    }
  });

  test("sendBridgeWebhookEvent throws BridgeWebhookError on a transport failure", async () => {
    const fakeFetch = (async () => {
      throw new Error("network unreachable");
    }) as typeof fetch;

    await assert.rejects(
      () =>
        sendBridgeWebhookEvent({
          httpBaseUrl: "https://bridge.internal.example",
          pairId: "lab_pair_01",
          payload: { hello: "world" },
          timeoutMs: 5000,
          fetchImpl: fakeFetch,
        }),
      BridgeWebhookError,
    );
  });

  test("URL-encodes the pair ID path segment", async () => {
    const acceptedFixture = loadJsonFile(path.join(fixturesDir, "webhook-accepted-response.json"));
    let requestedUrl: string | undefined;
    const fakeFetch = (async (url: string | URL) => {
      requestedUrl = url.toString();
      return new Response(JSON.stringify(acceptedFixture), { status: 202 });
    }) as typeof fetch;

    await sendBridgeWebhookEvent({
      httpBaseUrl: "https://bridge.internal.example",
      pairId: "lab_pair_01",
      payload: {},
      timeoutMs: 5000,
      fetchImpl: fakeFetch,
    });

    assert.equal(requestedUrl, "https://bridge.internal.example/v1/pairs/lab_pair_01/webhook");
  });
});
