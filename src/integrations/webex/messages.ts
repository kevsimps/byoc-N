/**
 * Webex Messages API integration.
 *
 * Official OpenAPI source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 * Documentation: https://developer.webex.com/messaging/docs/api/v1/messages
 * Contract record: specs/001-webex-wxcc-messaging/contracts/webex-messaging.md
 *
 * `getMessage` retrieves the canonical inbound message body using its Webex message ID before
 * any task is created or appended (FR-002). Only fields needed for routing, identity,
 * idempotency, and logging are read (data-model.md WebexMessage); no other fields are sent to
 * WxCC (FR-021). `sendMessage` is used exclusively to deliver the fixed end-of-chat notice
 * (US3, FR-007).
 */

import { buildWebexAuthHeaders } from "./auth.ts";
import {
  WEBEX_MESSAGE_SCHEMA,
  WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA,
  validateAgainstSchema,
} from "../../contracts/validator.ts";

export interface WebexMessage {
  id: string;
  roomId: string;
  personEmail: string;
  text?: string;
  created: string;
}

export class WebexMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebexMessageError";
  }
}

export interface GetMessageParams {
  apiRootUrl: string;
  botToken: string;
  messageId: string;
  fetchImpl?: typeof fetch;
}

/**
 * `GET {apiRootUrl}/v1/messages/{messageId}`
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 */
export async function getMessage(params: GetMessageParams): Promise<WebexMessage> {
  const { apiRootUrl, botToken, messageId, fetchImpl = fetch } = params;
  const url = `${apiRootUrl}/v1/messages/${encodeURIComponent(messageId)}`;

  const response = await fetchImpl(url, {
    method: "GET",
    headers: { ...buildWebexAuthHeaders(botToken) },
  });

  if (!response.ok) {
    throw new WebexMessageError(
      `Webex GET /v1/messages/{messageId} failed with status ${response.status}`,
    );
  }

  const body: unknown = await response.json();
  const result = validateAgainstSchema(body, WEBEX_MESSAGE_SCHEMA);
  if (!result.valid) {
    throw new WebexMessageError(
      `Webex message response failed schema validation: ${result.errors.join("; ")}`,
    );
  }

  return body as WebexMessage;
}

export type MessageContentClassification = "text" | "empty" | "non-text";

/**
 * Classifies retrieved message content per FR-003: this lab supports text-only messaging, so
 * only a non-empty `text` field is accepted; a missing `text` field (e.g. attachment-only) is
 * `non-text` and a present-but-blank `text` field is `empty`.
 */
export function classifyMessageContent(message: WebexMessage): MessageContentClassification {
  if (typeof message.text !== "string") {
    return "non-text";
  }
  if (message.text.trim().length === 0) {
    return "empty";
  }
  return "text";
}

/** Fixed end-of-chat notice text, exactly as required by FR-007 and spec.md Clarifications. */
export const END_OF_CHAT_NOTICE =
  "This chat has ended. Send another message to start a new chat.";

export interface SendMessageParams {
  apiRootUrl: string;
  botToken: string;
  /** Webex room/conversation ID to address the notice to. */
  roomId: string;
  text: string;
  fetchImpl?: typeof fetch;
}

/** Fields read from the official `Message` response to the fixed end-of-chat notice send. */
export interface WebexSendMessageResponse {
  id: string;
  roomId: string;
  text: string;
}

/**
 * `POST {apiRootUrl}/v1/messages`
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-messaging.json
 * Uses only the official Message request fields needed to address the conversation (`roomId`)
 * and send fixed text (`text`); this lab sends text only, exclusively the fixed end-of-chat
 * notice (US3). The response is validated against the official `Message` response contract
 * (`WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA`) before it is trusted as a successful send (FR-019);
 * a `2xx` status alone is not treated as proof the notice was actually recorded by Webex.
 */
export async function sendMessage(params: SendMessageParams): Promise<WebexSendMessageResponse> {
  const { apiRootUrl, botToken, roomId, text, fetchImpl = fetch } = params;

  const response = await fetchImpl(`${apiRootUrl}/v1/messages`, {
    method: "POST",
    headers: {
      ...buildWebexAuthHeaders(botToken),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ roomId, text }),
  });

  if (!response.ok) {
    throw new WebexMessageError(`Webex POST /v1/messages failed with status ${response.status}`);
  }

  const body: unknown = await response.json();
  const result = validateAgainstSchema(body, WEBEX_SEND_MESSAGE_RESPONSE_SCHEMA);
  if (!result.valid) {
    throw new WebexMessageError(
      `Webex send-message response failed schema validation: ${result.errors.join("; ")}`,
    );
  }

  return body as WebexSendMessageResponse;
}
