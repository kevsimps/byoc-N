/**
 * Inbound WxCC BYOC2 event processing.
 *
 * Official source: https://raw.githubusercontent.com/webex/webex-openapi-specs/main/public-spec/webex-contact-center.json
 * Guide: https://developer.webex.com/docs/api/guides/webhooks-cc
 * Contract record: specs/001-webex-wxcc-messaging/contracts/wxcc-events-byoc2.md
 *
 * Every event is validated against the official BYOC2 envelope, including the complete nested
 * lifecycle or task-message `data` shape for its event family, before any business field is
 * read (FR-008). Direction is classified from `data.direction` for task lifecycle events and
 * `data.messageDirection` for task-message events (FR-009). Inbound events mutate task state;
 * outbound lifecycle events are ignored, while valid outbound task messages are delivered to
 * Webex and never echoed back to WxCC (FR-010).
 *
 * Idempotency (FR-016, data-model.md "Idempotency"): inbound WxCC events are deduplicated using
 * the official BYOC2 event `id` field -- the stable identifier WxCC itself assigns to the event
 * -- rather than the hook-to-socket bridge's own envelope `eventId`. The bridge `eventId` is
 * retained on every structured log line purely for delivery-path correlation and is never used
 * as a deduplication key here.
 */

import { validateByoc2Event } from "../contracts/validator.ts";
import type { ConversationStore } from "../state/conversation-store.ts";
import { logEvent } from "../observability/logger.ts";
import { END_OF_CHAT_NOTICE, sendMessage } from "../integrations/webex/messages.ts";
import type { Config } from "../config/index.ts";
import { recordNoticeFailed, recordNoticeSent } from "./task-lifecycle.ts";

export interface WxccEventDeps {
  conversationStore: ConversationStore;
  config?: Config;
}

interface Byoc2EventEnvelope {
  /** Official BYOC2 event identifier, used for inbound event idempotency (FR-016). */
  id: string;
  type: string;
  data: {
    taskId: string;
    reason?: unknown;
    errorMessage?: unknown;
    channelParams?: { message?: { aliasId?: unknown } } | null;
    messageDirection?: string;
  };
}

/**
 * Resolves the conversation ID that currently references `taskId`. BYOC2 events carry the
 * WxCC task ID rather than the Webex conversation ID, so the in-memory store must be searched
 * by value. Returns `undefined` when no tracked conversation currently references that task.
 */
function findConversationIdForTask(store: ConversationStore, taskId: string): string | undefined {
  for (const conversationId of store.conversationIds()) {
    if (store.get(conversationId)?.taskId === taskId) {
      return conversationId;
    }
  }
  return undefined;
}

/**
 * Processes one inbound WxCC event delivered through the hook-to-socket bridge. `bridgeEventId`
 * is the hook-to-socket bridge's own envelope identifier, retained only for correlation in
 * structured logs; deduplication instead uses the official BYOC2 event `id` once the envelope
 * validates (FR-016, data-model.md "Idempotency"). Returns without effect for outbound events,
 * unresolvable tasks, or events that fail BYOC2 validation.
 */
export async function processInboundWxccEvent(
  deps: WxccEventDeps,
  bridgeEventId: string,
  payload: unknown,
): Promise<void> {
  const validation = validateByoc2Event(payload);
  if (!validation.valid) {
    logEvent({
      operation: "wxcc.event.validate",
      outcome: "rejected",
      bridgeEventId,
      reason: validation.errors.join("; "),
    });
    return;
  }

  const record = payload as Byoc2EventEnvelope;
  const eventId = record.id;

  if (validation.direction === "OUTBOUND" && record.type !== "task-message:appended") {
    logEvent({
      operation: "wxcc.event.direction",
      outcome: "ignored",
      eventId,
      bridgeEventId,
      eventType: validation.eventType,
    });
    return;
  }

  const taskId = record.data.taskId;
  const conversationId = findConversationIdForTask(deps.conversationStore, taskId);

  if (!conversationId) {
    logEvent({
      operation: "wxcc.event.unknownTask",
      outcome: "skipped",
      eventId,
      bridgeEventId,
      taskId,
      eventType: validation.eventType,
    });
    return;
  }

  if (deps.conversationStore.hasProcessedEvent(conversationId, eventId)) {
    logEvent({
      operation: "messaging.inboundDuplicate",
      outcome: "duplicate",
      conversationId,
      eventId,
      bridgeEventId,
      taskId,
      scope: "event",
    });
    return;
  }

  if (validation.direction === "OUTBOUND" && record.type === "task-message:appended") {
    const text = (record.data.channelParams?.message as { text?: unknown } | undefined)?.text;
    if (!deps.config || typeof text !== "string" || text.trim().length === 0) {
      logEvent({
        operation: "webex.outboundMessage",
        outcome: "rejected",
        conversationId,
        taskId,
        eventId,
        bridgeEventId,
        reason: !deps.config ? "Webex configuration unavailable" : "missing non-empty text",
      });
    } else {
      try {
        await sendMessage({
          apiRootUrl: deps.config.webex.apiRootUrl,
          botToken: deps.config.webex.botToken,
          roomId: conversationId,
          text,
        });
        logEvent({
          operation: "webex.outboundMessage",
          outcome: "success",
          conversationId,
          taskId,
          eventId,
          bridgeEventId,
        });
      } catch (error) {
        logEvent({
          operation: "webex.outboundMessage",
          outcome: "failure",
          conversationId,
          taskId,
          eventId,
          bridgeEventId,
          error,
        });
      }
    }
    deps.conversationStore.markEventProcessed(conversationId, eventId);
    return;
  }

  switch (record.type) {
    case "task:new": {
      deps.conversationStore.transitionToOpen(conversationId, taskId);
      logEvent({
        operation: "wxcc.task.new",
        outcome: "success",
        conversationId,
        taskId,
        eventId,
        bridgeEventId,
      });
      break;
    }
    case "task:failed": {
      // The official BYOC2 schema has no structured field for a pre-existing open task ID on
      // CONVERSATION_ALREADY_OPEN; only free-text `errorMessage` prose mentions it. Rather than
      // parse unstructured text, the currently recorded taskId (if any) is preserved as-is,
      // satisfying "preserve the existing task identity when it is available" (spec.md Edge
      // Cases) without inventing a non-contract field.
      deps.conversationStore.transitionToFailed(conversationId);
      logEvent({
        operation: "wxcc.task.failed",
        outcome: "failure",
        conversationId,
        taskId,
        eventId,
        bridgeEventId,
        reason: record.data.reason,
        error: record.data.errorMessage,
      });
      break;
    }
    case "task:ended": {
      deps.conversationStore.transitionToClosed(conversationId);
      if (deps.config) {
        try {
          await sendMessage({
            apiRootUrl: deps.config.webex.apiRootUrl,
            botToken: deps.config.webex.botToken,
            roomId: conversationId,
            text: END_OF_CHAT_NOTICE,
          });
          deps.conversationStore.transitionToNoticeSent(conversationId);
          recordNoticeSent({ conversationId, messageId: eventId, eventId: bridgeEventId });
        } catch (error) {
          logEvent({
            operation: "webex.sendMessage",
            outcome: "failure",
            conversationId,
            taskId,
            eventId,
            bridgeEventId,
            error,
            reason: "end-of-chat notice",
          });
          recordNoticeFailed({ conversationId, messageId: eventId, eventId: bridgeEventId, error });
        }
      } else {
        recordNoticeFailed({
          conversationId,
          messageId: eventId,
          eventId: bridgeEventId,
          error: new Error("Webex configuration unavailable"),
        });
      }
      logEvent({
        operation: "wxcc.task.ended",
        outcome: "success",
        conversationId,
        taskId,
        eventId,
        bridgeEventId,
      });
      break;
    }
    case "task:connect":
    case "task:connected": {
      logEvent({
        operation: `wxcc.${record.type.replace(":", ".")}`,
        outcome: "success",
        conversationId,
        taskId,
        eventId,
        bridgeEventId,
      });
      break;
    }
    case "task-message:appended": {
      const aliasId = record.data.channelParams?.message?.aliasId;
      logEvent({
        operation: "wxcc.taskMessage.appended",
        outcome: "success",
        conversationId,
        taskId,
        eventId,
        bridgeEventId,
        messageId: typeof aliasId === "string" ? aliasId : undefined,
      });
      break;
    }
    case "task-message:append-failed": {
      logEvent({
        operation: "wxcc.taskMessage.appendFailed",
        outcome: "failure",
        conversationId,
        taskId,
        eventId,
        bridgeEventId,
        reason: record.data.reason,
        error: record.data.errorMessage,
      });
      break;
    }
    default: {
      logEvent({
        operation: "wxcc.event.unsupported",
        outcome: "skipped",
        conversationId,
        taskId,
        eventId,
        bridgeEventId,
        eventType: record.type,
      });
      return;
    }
  }

  deps.conversationStore.markEventProcessed(conversationId, eventId);
}
