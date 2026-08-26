/**
 * Hook-to-socket bridge webhook producer.
 *
 * Governing source: docs/hook-to-socket-spec.md ("Webhook Producer Contract",
 * "Rejection and Recovery Rules").
 * Contract record: specs/001-webex-wxcc-messaging/contracts/hook-to-socket.md
 *
 * Endpoint: `POST {BRIDGE_HTTP_BASE_URL}/v1/pairs/{PAIR_ID}/webhook`
 *
 * Sends `application/json` payloads and validates both the HTTP status and `result` field
 * before treating an event as accepted. Documented rejection codes (`INVALID_PAIR_ID`,
 * `FORBIDDEN_NETWORK`, `PAIR_NOT_CONNECTED`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_CONTENT_TYPE`,
 * `FORWARDING_FAILED`) are surfaced to the caller rather than silently retried.
 */

import { BRIDGE_WEBHOOK_ACCEPTED_SCHEMA, validateAgainstSchema } from "../../contracts/validator.ts";
import { recordWebhookResponse } from "./observability.ts";

export class BridgeWebhookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BridgeWebhookError";
  }
}

export interface SendBridgeWebhookParams {
  httpBaseUrl: string;
  pairId: string;
  payload: unknown;
  timeoutMs: number;
  /** Local correlation ID logged alongside the bridge's own `eventId` for troubleshooting. */
  correlationId?: string;
  fetchImpl?: typeof fetch;
}

export interface BridgeWebhookAccepted {
  accepted: true;
  pairId: string;
  eventId: string;
}

export interface BridgeWebhookRejected {
  accepted: false;
  status: number;
  reasonCode: string | null;
}

export type BridgeWebhookResult = BridgeWebhookAccepted | BridgeWebhookRejected;

function buildWebhookUrl(httpBaseUrl: string, pairId: string): string {
  return `${httpBaseUrl}/v1/pairs/${encodeURIComponent(pairId)}/webhook`;
}

/**
 * Sends one event to the bridge webhook endpoint for the configured pair. Never throws for a
 * documented rejection response (400/403/404/413/415/500); throws {@link BridgeWebhookError}
 * only for transport-level failures (e.g. timeout, network error, unparsable response).
 */
export async function sendBridgeWebhookEvent(
  params: SendBridgeWebhookParams,
): Promise<BridgeWebhookResult> {
  const { httpBaseUrl, pairId, payload, timeoutMs, correlationId, fetchImpl = fetch } = params;
  const url = buildWebhookUrl(httpBaseUrl, pairId);

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (error) {
    throw new BridgeWebhookError(
      `Bridge webhook request failed for pair "${pairId}": ${(error as Error).message}`,
    );
  } finally {
    clearTimeout(timeoutHandle);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new BridgeWebhookError(
      `Bridge webhook response for pair "${pairId}" was not valid JSON (status ${response.status})`,
    );
  }

  if (response.status === 202) {
    const validation = validateAgainstSchema(body, BRIDGE_WEBHOOK_ACCEPTED_SCHEMA);
    if (!validation.valid) {
      throw new BridgeWebhookError(
        `Bridge webhook accepted response failed schema validation: ${validation.errors.join("; ")}`,
      );
    }
    const accepted = body as { pairId: string; eventId: string };
    recordWebhookResponse({
      pairId,
      status: response.status,
      outcome: "success",
      eventId: accepted.eventId,
      correlationId,
    });
    return { accepted: true, pairId: accepted.pairId, eventId: accepted.eventId };
  }

  const reasonCode = (body as { reasonCode?: string | null } | null)?.reasonCode ?? null;
  recordWebhookResponse({
    pairId,
    status: response.status,
    outcome: "rejected",
    reasonCode,
    correlationId,
  });
  return { accepted: false, status: response.status, reasonCode };
}
