/**
 * Pair-scoped hook-to-socket bridge websocket consumer.
 *
 * Governing source: docs/hook-to-socket-spec.md ("Socket Consumer Lifecycle",
 * "Websocket Event Contract", "Connection Ownership").
 * Contract record: specs/001-webex-wxcc-messaging/contracts/hook-to-socket.md
 *
 * Endpoint: `{BRIDGE_WS_BASE_URL}/v1/pairs/{PAIR_ID}/socket`
 *
 * Validates the configured pair ID, connects before advertising readiness, accepts only
 * envelopes whose `pairId` matches, dispatches events strictly in arrival order (FIFO per
 * pair), and reconnects using bounded exponential backoff after a disconnect. Per the bridge
 * contract, events are NEVER assumed to be replayed after a disconnect or takeover.
 */

import { BRIDGE_ENVELOPE_SCHEMA, validateAgainstSchema } from "../../contracts/validator.ts";
import {
  recordConnectionState,
  recordEventReceived,
  recordMalformedEnvelope,
  recordPairMismatch,
  recordReconnectScheduled,
  recordEnvelopeProcessingFailed,
} from "./observability.ts";

const PAIR_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;

export class BridgePairIdError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BridgePairIdError";
  }
}

export interface BridgeEventEnvelope {
  pairId: string;
  eventId: string;
  receivedAt: string;
  contentType: string;
  payload: unknown;
}

/** Event shape passed to `WebSocketLike` listeners; fields present depend on the event type. */
export interface WebSocketLikeEvent {
  data?: unknown;
  code?: number;
  reason?: string;
}

export type WebSocketLikeEventType = "open" | "message" | "close" | "error";

/** Minimal subset of the standard `WebSocket` interface this module depends on (testable via injection). */
export interface WebSocketLike {
  addEventListener(type: WebSocketLikeEventType, listener: (event: WebSocketLikeEvent) => void): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

const defaultWebSocketFactory: WebSocketFactory = (url: string) =>
  new WebSocket(url) as unknown as WebSocketLike;

export interface BridgeSocketOptions {
  wsBaseUrl: string;
  pairId: string;
  initialReconnectDelayMs: number;
  maxReconnectDelayMs?: number;
  onEnvelope: (envelope: BridgeEventEnvelope) => void | Promise<void>;
  onReadyChange?: (ready: boolean) => void;
  webSocketFactory?: WebSocketFactory;
}

function buildSocketUrl(wsBaseUrl: string, pairId: string): string {
  return `${wsBaseUrl}/v1/pairs/${encodeURIComponent(pairId)}/socket`;
}

/**
 * Manages one bridge pair's websocket connection lifecycle: validation, connect, FIFO
 * dispatch, and bounded-backoff reconnect. See `docs/hook-to-socket-spec.md`.
 */
export class BridgeSocketClient {
  private readonly options: BridgeSocketOptions;
  private readonly webSocketFactory: WebSocketFactory;
  private socket: WebSocketLike | undefined;
  private stopped = false;
  private reconnectAttempt = 0;
  private processingQueue: Promise<void> = Promise.resolve();
  private connected = false;

  constructor(options: BridgeSocketOptions) {
    if (!PAIR_ID_PATTERN.test(options.pairId)) {
      throw new BridgePairIdError(
        `Bridge PAIR_ID "${options.pairId}" does not match the required pattern [a-zA-Z0-9_-]{1,64}`,
      );
    }
    this.options = options;
    this.webSocketFactory = options.webSocketFactory ?? defaultWebSocketFactory;
  }

  /** True once the websocket has an active open connection. */
  isConnected(): boolean {
    return this.connected;
  }

  /** Opens the websocket connection. Safe to call once during bootstrap. */
  connect(): void {
    this.stopped = false;
    this.openSocket();
  }

  /** Stops the client and prevents further reconnect attempts. */
  stop(): void {
    this.stopped = true;
    this.socket?.close(1000, "client stopping");
  }

  private setConnected(connected: boolean): void {
    this.connected = connected;
    this.options.onReadyChange?.(connected);
  }

  private openSocket(): void {
    const url = buildSocketUrl(this.options.wsBaseUrl, this.options.pairId);
    recordConnectionState({ pairId: this.options.pairId, state: "connecting" });

    const socket = this.webSocketFactory(url);
    this.socket = socket;

    socket.addEventListener("open", () => {
      this.reconnectAttempt = 0;
      this.setConnected(true);
      recordConnectionState({ pairId: this.options.pairId, state: "connected" });
    });

    socket.addEventListener("message", (event) => {
      this.handleRawMessage(event.data);
    });

    socket.addEventListener("close", () => {
      this.setConnected(false);
      recordConnectionState({ pairId: this.options.pairId, state: "disconnected" });
      if (!this.stopped) {
        this.scheduleReconnect();
      }
    });

    socket.addEventListener("error", () => {
      // The subsequent "close" event (per the WebSocket spec) drives reconnect scheduling;
      // this listener only prevents an unhandled error from crashing the process.
    });
  }

  private scheduleReconnect(): void {
    const cap = this.options.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_DELAY_MS;
    const delayMs = Math.min(
      this.options.initialReconnectDelayMs * 2 ** this.reconnectAttempt,
      cap,
    );
    this.reconnectAttempt += 1;
    recordReconnectScheduled({
      pairId: this.options.pairId,
      delayMs,
      attempt: this.reconnectAttempt,
    });
    setTimeout(() => {
      if (!this.stopped) {
        this.openSocket();
      }
    }, delayMs);
  }

  private handleRawMessage(rawData: unknown): void {
    let parsed: unknown;
    try {
      parsed = typeof rawData === "string" ? JSON.parse(rawData) : rawData;
    } catch {
      recordMalformedEnvelope({ reason: "envelope payload is not valid JSON" });
      return;
    }

    const validation = validateAgainstSchema(parsed, BRIDGE_ENVELOPE_SCHEMA);
    if (!validation.valid) {
      recordMalformedEnvelope({ reason: validation.errors.join("; ") });
      return;
    }

    const envelope = parsed as BridgeEventEnvelope;
    if (envelope.pairId !== this.options.pairId) {
      recordPairMismatch({
        configuredPairId: this.options.pairId,
        envelopePairId: envelope.pairId,
        eventId: envelope.eventId,
      });
      return;
    }

    recordEventReceived({
      pairId: envelope.pairId,
      eventId: envelope.eventId,
      receivedAt: envelope.receivedAt,
    });

    // FIFO dispatch per pair: chain onto the processing queue so a slow/async handler cannot
    // reorder events relative to arrival order (docs/hook-to-socket-spec.md, "Process events in
    // arrival order").
    this.processingQueue = this.processingQueue
      .then(() => this.options.onEnvelope(envelope))
      .catch((error: unknown) => {
        recordEnvelopeProcessingFailed({
          pairId: envelope.pairId,
          eventId: envelope.eventId,
          error,
        });
      });
  }
}
