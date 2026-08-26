/**
 * Bridge-specific structured logging.
 *
 * Source: docs/hook-to-socket-spec.md ("Security and Operations": "Record connection state,
 * bridge response status, bridge `eventId`, local correlation ID, and processing outcome.
 * Alert on repeated `PAIR_NOT_CONNECTED`, takeover, malformed envelope, and reconnect
 * failures."). All records use the canonical structured-log keys (FR-017, FR-018).
 */

import { logEvent } from "../../observability/logger.ts";

export interface ConnectionStateParams {
  pairId: string;
  state: "connecting" | "connected" | "disconnected" | "takeover";
}

/** Records a bridge websocket connection-state change. */
export function recordConnectionState(params: ConnectionStateParams): void {
  logEvent({
    operation: "bridge.connectionState",
    outcome: params.state === "connected" ? "success" : params.state === "takeover" ? "failure" : "skipped",
    pairId: params.pairId,
    state: params.state,
  });
}

export interface EventReceivedParams {
  pairId: string;
  eventId: string;
  receivedAt: string;
}

/** Records receipt of one bridge event envelope, preserving the bridge `eventId` and `receivedAt`. */
export function recordEventReceived(params: EventReceivedParams): void {
  logEvent({
    operation: "bridge.eventReceived",
    outcome: "success",
    pairId: params.pairId,
    eventId: params.eventId,
    receivedAt: params.receivedAt,
  });
}

export interface MalformedEnvelopeParams {
  reason: string;
  rawPairId?: string;
}

/** Records a malformed bridge envelope as a processing error (never silently accepted). */
export function recordMalformedEnvelope(params: MalformedEnvelopeParams): void {
  logEvent({
    operation: "bridge.malformedEnvelope",
    outcome: "rejected",
    reason: params.reason,
    pairId: params.rawPairId,
  });
}

export interface PairMismatchParams {
  configuredPairId: string;
  envelopePairId: string;
  eventId?: string;
}

/** Records an envelope whose `pairId` does not match the configured pair (never processed). */
export function recordPairMismatch(params: PairMismatchParams): void {
  logEvent({
    operation: "bridge.pairMismatch",
    outcome: "rejected",
    pairId: params.configuredPairId,
    envelopePairId: params.envelopePairId,
    eventId: params.eventId,
  });
}

export interface ReconnectScheduledParams {
  pairId: string;
  delayMs: number;
  attempt: number;
}

/** Records that a bounded-backoff reconnect attempt has been scheduled after a disconnect. */
export function recordReconnectScheduled(params: ReconnectScheduledParams): void {
  logEvent({
    operation: "bridge.reconnectScheduled",
    outcome: "pending",
    pairId: params.pairId,
    delayMs: params.delayMs,
    attempt: params.attempt,
  });
}

export interface WebhookResponseParams {
  pairId: string;
  status: number;
  outcome: "success" | "rejected" | "failure";
  eventId?: string;
  reasonCode?: string | null;
  correlationId?: string;
}

/** Records the bridge's response to one webhook producer request. */
export function recordWebhookResponse(params: WebhookResponseParams): void {
  logEvent({
    operation: "bridge.webhookResponse",
    outcome: params.outcome,
    pairId: params.pairId,
    status: params.status,
    eventId: params.eventId,
    reasonCode: params.reasonCode,
    correlationId: params.correlationId,
  });
}

export interface EnvelopeProcessingFailedParams {
  pairId: string;
  eventId: string;
  error: unknown;
}

/** Records that local processing of an accepted envelope threw an error. */
export function recordEnvelopeProcessingFailed(params: EnvelopeProcessingFailedParams): void {
  logEvent({
    operation: "bridge.envelopeProcessing",
    outcome: "failure",
    pairId: params.pairId,
    eventId: params.eventId,
    error: params.error,
  });
}
