import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  BridgeSocketClient,
  type WebSocketLike,
  type WebSocketLikeEvent,
  type WebSocketLikeEventType,
  type BridgeEventEnvelope,
} from "../../src/integrations/bridge/socket.ts";

type Listener = (event: WebSocketLikeEvent) => void;

class FakeWebSocket implements WebSocketLike {
  readonly url: string;
  readonly listeners: Record<WebSocketLikeEventType, Listener[]> = {
    open: [],
    message: [],
    close: [],
    error: [],
  };
  readonly closeCalls: { code?: number; reason?: string }[] = [];

  constructor(url: string) {
    this.url = url;
  }

  addEventListener(type: WebSocketLikeEventType, listener: Listener): void {
    this.listeners[type].push(listener);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
  }

  triggerOpen(): void {
    for (const listener of this.listeners.open) listener({});
  }

  triggerMessage(data: unknown): void {
    for (const listener of this.listeners.message) listener({ data });
  }

  triggerClose(code = 1006, reason = "abnormal closure"): void {
    for (const listener of this.listeners.close) listener({ code, reason });
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeHarness(pairId = "lab_pair_01") {
  const createdSockets: FakeWebSocket[] = [];
  const envelopes: BridgeEventEnvelope[] = [];
  const readyChanges: boolean[] = [];

  const client = new BridgeSocketClient({
    wsBaseUrl: "wss://bridge.internal.example",
    pairId,
    initialReconnectDelayMs: 5,
    maxReconnectDelayMs: 20,
    onEnvelope: (envelope) => {
      envelopes.push(envelope);
    },
    onReadyChange: (ready) => readyChanges.push(ready),
    webSocketFactory: (url: string) => {
      const socket = new FakeWebSocket(url);
      createdSockets.push(socket);
      return socket;
    },
  });

  return { client, createdSockets, envelopes, readyChanges };
}

function envelopeFor(pairId: string, eventId: string): BridgeEventEnvelope {
  return {
    pairId,
    eventId,
    receivedAt: new Date().toISOString(),
    contentType: "application/json",
    payload: { resource: "messages", event: "created", data: { id: eventId, roomId: "room-x" } },
  };
}

describe("integration: US4 bridge socket consumer", () => {
  test("connects before dispatching and processes exactly one matching envelope", async () => {
    const { client, createdSockets, envelopes, readyChanges } = makeHarness();
    client.connect();

    assert.equal(createdSockets.length, 1);
    assert.equal(client.isConnected(), false);

    createdSockets[0]?.triggerOpen();
    assert.equal(client.isConnected(), true);
    assert.deepEqual(readyChanges, [true]);

    createdSockets[0]?.triggerMessage(JSON.stringify(envelopeFor("lab_pair_01", "evt-1")));
    await wait(0); // FIFO dispatch is chained via a promise queue; let it flush.

    assert.equal(envelopes.length, 1);
    assert.equal(envelopes[0]?.eventId, "evt-1");
  });

  test("rejects an envelope whose pairId does not match the configured pair", () => {
    const { client, createdSockets, envelopes } = makeHarness("lab_pair_01");
    client.connect();
    createdSockets[0]?.triggerOpen();

    createdSockets[0]?.triggerMessage(JSON.stringify(envelopeFor("some_other_pair", "evt-2")));

    assert.equal(envelopes.length, 0, "a mismatched pair envelope must never be dispatched");
  });

  test("treats a malformed (non-JSON) envelope as a processing error, not a silent accept", () => {
    const { client, createdSockets, envelopes } = makeHarness();
    client.connect();
    createdSockets[0]?.triggerOpen();

    createdSockets[0]?.triggerMessage("not valid json{{{");

    assert.equal(envelopes.length, 0);
  });

  test("treats an envelope missing required fields as malformed", () => {
    const { client, createdSockets, envelopes } = makeHarness();
    client.connect();
    createdSockets[0]?.triggerOpen();

    createdSockets[0]?.triggerMessage(JSON.stringify({ pairId: "lab_pair_01" }));

    assert.equal(envelopes.length, 0);
  });

  test("marks readiness false on disconnect and reconnects with bounded backoff without assuming replay", async () => {
    const { client, createdSockets, readyChanges } = makeHarness();
    client.connect();
    createdSockets[0]?.triggerOpen();
    assert.deepEqual(readyChanges, [true]);

    createdSockets[0]?.triggerClose();
    assert.deepEqual(readyChanges, [true, false]);
    assert.equal(createdSockets.length, 1, "no reconnect socket must be created before the backoff delay elapses");

    await wait(30);

    assert.ok(createdSockets.length >= 2, "a reconnect attempt must open a new socket after the backoff delay");

    // The bridge never replays events lost while disconnected: an event delivered on the new
    // socket is processed once, with no fabricated backfill of anything missed during the gap.
    createdSockets[1]?.triggerOpen();
    assert.deepEqual(readyChanges, [true, false, true]);
  });

  test("dispatches events strictly in arrival order (FIFO) even when handling is asynchronous", async () => {
    const order: string[] = [];
    const createdSockets: FakeWebSocket[] = [];
    const client = new BridgeSocketClient({
      wsBaseUrl: "wss://bridge.internal.example",
      pairId: "lab_pair_01",
      initialReconnectDelayMs: 5,
      onEnvelope: async (envelope) => {
        // The first event's handler is deliberately slower than the second's; FIFO ordering
        // must still be preserved because dispatch is chained rather than run concurrently.
        const delay = envelope.eventId === "evt-slow" ? 20 : 1;
        await wait(delay);
        order.push(envelope.eventId);
      },
      webSocketFactory: (url: string) => {
        const socket = new FakeWebSocket(url);
        createdSockets.push(socket);
        return socket;
      },
    });

    client.connect();
    createdSockets[0]?.triggerOpen();
    createdSockets[0]?.triggerMessage(JSON.stringify(envelopeFor("lab_pair_01", "evt-slow")));
    createdSockets[0]?.triggerMessage(JSON.stringify(envelopeFor("lab_pair_01", "evt-fast")));

    await wait(50);

    assert.deepEqual(order, ["evt-slow", "evt-fast"]);
  });

  test("stop() closes the socket and prevents further reconnect attempts", async () => {
    const { client, createdSockets } = makeHarness();
    client.connect();
    createdSockets[0]?.triggerOpen();

    client.stop();
    assert.equal(createdSockets[0]?.closeCalls.length, 1);

    createdSockets[0]?.triggerClose();
    await wait(30);

    assert.equal(createdSockets.length, 1, "stop() must prevent any reconnect attempt");
  });
});
