/**
 * Inbound Webex event orchestration.
 *
 * Business flow source: docs/bring-your-own-custom-messaging-channel.md.
 * Implements US1 (create a task when none is open). US2 (append to an open task) and US3
 * (closure notice + fresh task) extend the routing decision in this same module.
 */

import type { Config } from "../config/index.ts";
import type { ConversationStore } from "../state/conversation-store.ts";
import type { WxccAccessTokenProvider } from "../integrations/wxcc/auth.ts";
import { getMessage, classifyMessageContent, sendMessage, END_OF_CHAT_NOTICE, type WebexMessage } from "../integrations/webex/messages.ts";
import { lookupPersonByEmail } from "../integrations/webex/people.ts";
import { createTask, appendTaskMessage } from "../integrations/wxcc/tasks.ts";
import {
  recordTaskCreationAccepted,
  recordTaskCreationFailed,
  recordMessageRejected,
  recordMessageHeld,
  recordDuplicateDecision,
  recordAppendAccepted,
  recordAppendFailed,
  recordNoticeSent,
  recordNoticeFailed,
} from "./task-lifecycle.ts";
import { logEvent } from "../observability/logger.ts";

/** Shape of the Webex Messaging webhook payload (`resource: "messages"`, `event: "created"`). */
export interface WebexWebhookPayload {
  resource?: unknown;
  event?: unknown;
  data?: {
    id?: unknown;
    roomId?: unknown;
    personEmail?: unknown;
  };
}

export interface InboundWebexDeps {
  config: Config;
  conversationStore: ConversationStore;
  wxccAuth: WxccAccessTokenProvider;
}

interface MessageReference {
  messageId: string;
  conversationId: string;
}

/** Validates the minimal webhook shape needed to route the event; returns `undefined` when malformed. */
function extractMessageReference(payload: unknown): MessageReference | undefined {
  if (payload === null || typeof payload !== "object") {
    return undefined;
  }
  const candidate = payload as WebexWebhookPayload;
  if (candidate.resource !== "messages" || candidate.event !== "created") {
    return undefined;
  }
  const data = candidate.data;
  if (!data || typeof data.id !== "string" || data.id.length === 0) {
    return undefined;
  }
  if (typeof data.roomId !== "string" || data.roomId.length === 0) {
    return undefined;
  }
  return { messageId: data.id, conversationId: data.roomId };
}

/**
 * Processes one inbound Webex webhook payload delivered through the hook-to-socket bridge.
 * `eventId` is the bridge's event identifier used for event-level idempotency (FR-016).
 */
export async function processInboundWebexEvent(
  deps: InboundWebexDeps,
  eventId: string,
  payload: unknown,
): Promise<void> {
  const reference = extractMessageReference(payload);
  if (!reference) {
    recordMessageRejected({ eventId, reason: "malformed Webex webhook payload" });
    return;
  }

  const { messageId, conversationId } = reference;

  if (deps.conversationStore.hasProcessedEvent(conversationId, eventId)) {
    recordDuplicateDecision({ conversationId, messageId, eventId, scope: "event" });
    return;
  }

  if (deps.conversationStore.hasProcessedMessage(conversationId, messageId)) {
    recordDuplicateDecision({ conversationId, messageId, eventId, scope: "message" });
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    return;
  }

  let message: WebexMessage;
  try {
    message = await getMessage({
      apiRootUrl: deps.config.webex.apiRootUrl,
      botToken: deps.config.webex.botToken,
      messageId,
    });
  } catch (error) {
    logEvent({
      operation: "webex.getMessage",
      outcome: "failure",
      conversationId,
      messageId,
      eventId,
      error,
    });
    recordMessageRejected({
      conversationId,
      messageId,
      eventId,
      reason: "message retrieval failed",
    });
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    return;
  }

  const classification = classifyMessageContent(message);
  if (classification !== "text") {
    recordMessageRejected({
      conversationId,
      messageId,
      eventId,
      reason: `rejected ${classification} payload`,
    });
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    deps.conversationStore.markMessageProcessed(conversationId, messageId);
    return;
  }

  if (message.personEmail.toLowerCase() === deps.config.webex.botEmail.toLowerCase()) {
    logEvent({
      operation: "messaging.selfMessage",
      outcome: "ignored",
      conversationId,
      messageId,
      eventId,
      reason: "message authored by configured Webex bot",
    });
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    deps.conversationStore.markMessageProcessed(conversationId, messageId);
    return;
  }

  const state = deps.conversationStore.getOrCreate(conversationId);

  if (state.status === "pending") {
    recordMessageHeld({
      conversationId,
      messageId,
      status: state.status,
      reason: "task creation awaiting lifecycle acknowledgement",
    });
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    return;
  }

  if (state.status === "failed" && !state.taskId) {
    recordMessageHeld({
      conversationId,
      messageId,
      status: state.status,
      reason: "previous task creation failed; awaiting explicit recovery",
    });
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    return;
  }

  // US2: an open task (or a `failed` state that preserved an existing task ID, e.g.
  // CONVERSATION_ALREADY_OPEN) receives the message as an append rather than a new task,
  // preventing a duplicate/competing task (spec.md Edge Cases).
  if ((state.status === "open" || state.status === "failed") && state.taskId) {
    const taskId = state.taskId;
    try {
      const accessToken = await deps.wxccAuth.getAccessToken();
      await appendTaskMessage({
        apiRootUrl: deps.config.wxcc.apiRootUrl,
        accessToken,
        taskId,
        messageId: message.id,
        messageText: message.text as string,
        messageTimestampMs: Date.parse(message.created),
      });
      recordAppendAccepted({ conversationId, taskId, messageId, eventId });
    } catch (error) {
      recordAppendFailed({ conversationId, taskId, messageId, eventId, error });
    }
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    deps.conversationStore.markMessageProcessed(conversationId, messageId);
    return;
  }

  // A directly closed state is retained for retrying the end-of-chat notice if an ended-event
  // delivery failed; once noticeSent, the next valid message creates a fresh task (FR-007).
  if (state.status === "closed") {
    try {
      await sendMessage({
        apiRootUrl: deps.config.webex.apiRootUrl,
        botToken: deps.config.webex.botToken,
        roomId: conversationId,
        text: END_OF_CHAT_NOTICE,
      });
      deps.conversationStore.transitionToNoticeSent(conversationId);
      recordNoticeSent({ conversationId, messageId, eventId });
    } catch (error) {
      recordNoticeFailed({ conversationId, messageId, eventId, error });
    }
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    deps.conversationStore.markMessageProcessed(conversationId, messageId);
    return;
  }

  // "No task open" path: create a new task (US1: unknown; US3: noticeSent after closure).
  if (state.status === "unknown" || state.status === "noticeSent") {
    let identity;
    try {
      identity = await lookupPersonByEmail({
        apiRootUrl: deps.config.webex.apiRootUrl,
        botToken: deps.config.webex.botToken,
        email: message.personEmail,
      });
    } catch (error) {
      logEvent({
        operation: "webex.lookupPerson",
        outcome: "failure",
        conversationId,
        messageId,
        eventId,
        error,
      });
      recordMessageRejected({
        conversationId,
        messageId,
        eventId,
        reason: "sender identity resolution failed",
      });
      deps.conversationStore.markEventProcessed(conversationId, eventId);
      return;
    }

    try {
      const accessToken = await deps.wxccAuth.getAccessToken();
      const taskId = await createTask({
        apiRootUrl: deps.config.wxcc.apiRootUrl,
        accessToken,
        channel: deps.config.wxcc.channel,
        businessAddress: deps.config.wxcc.businessAddress,
        originId: identity.personEmail,
        originName: identity.displayName,
        messageId: message.id,
        messageText: message.text as string,
        messageTimestampMs: Date.parse(message.created),
      });
      recordTaskCreationAccepted({
        conversationStore: deps.conversationStore,
        conversationId,
        taskId,
        messageId,
        eventId,
      });
    } catch (error) {
      recordTaskCreationFailed({ conversationId, messageId, eventId, error });
    }

    deps.conversationStore.markEventProcessed(conversationId, eventId);
    deps.conversationStore.markMessageProcessed(conversationId, messageId);
    return;
  }
}
