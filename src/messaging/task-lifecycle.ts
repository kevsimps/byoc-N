/**
 * Task lifecycle state transitions and structured logging.
 *
 * Centralizes conversation-store mutations and canonical structured log emission (FR-017,
 * FR-018) for every task creation, append, closure, notice, and rejection decision across
 * US1-US3. Callers are `../messaging/inbound-webex.ts` (inbound orchestration) and
 * `../messaging/wxcc-events.ts` (inbound WxCC lifecycle/task-message acknowledgements).
 */

import type { ConversationStore } from "../state/conversation-store.ts";
import { logEvent } from "../observability/logger.ts";

export interface TaskCreationAcceptedParams {
  conversationStore: ConversationStore;
  conversationId: string;
  taskId: string;
  messageId: string;
  eventId?: string;
}

/** Records a `201`-accepted create-task response as provisional (pending lifecycle ack). */
export function recordTaskCreationAccepted(params: TaskCreationAcceptedParams): void {
  const { conversationStore, conversationId, taskId, messageId, eventId } = params;
  conversationStore.transitionToPending(conversationId);
  conversationStore.recordProvisionalTaskId(conversationId, taskId);
  logEvent({
    operation: "wxcc.createTask",
    outcome: "success",
    conversationId,
    messageId,
    taskId,
    eventId,
  });
}

export interface TaskCreationFailedParams {
  conversationId: string;
  messageId: string;
  eventId?: string;
  error: unknown;
}

/** Records a create-task request that could not be accepted (network, HTTP, or schema failure). */
export function recordTaskCreationFailed(params: TaskCreationFailedParams): void {
  logEvent({
    operation: "wxcc.createTask",
    outcome: "failure",
    conversationId: params.conversationId,
    messageId: params.messageId,
    eventId: params.eventId,
    error: params.error,
  });
}

export interface MessageRejectedParams {
  conversationId?: string;
  messageId?: string;
  eventId?: string;
  reason: string;
}

/** Records rejection of an empty, non-text, malformed, or schema-invalid inbound payload (FR-003, FR-008). */
export function recordMessageRejected(params: MessageRejectedParams): void {
  logEvent({
    operation: "messaging.inboundReject",
    outcome: "rejected",
    conversationId: params.conversationId,
    messageId: params.messageId,
    eventId: params.eventId,
    reason: params.reason,
  });
}

export interface MessageHeldParams {
  conversationId: string;
  messageId: string;
  status: string;
  reason: string;
}

/** Records that an inbound message was held rather than mutate a task in an unresolved (pending/failed) state. */
export function recordMessageHeld(params: MessageHeldParams): void {
  logEvent({
    operation: "messaging.inboundHold",
    outcome: "skipped",
    conversationId: params.conversationId,
    messageId: params.messageId,
    reason: `${params.reason} (status=${params.status})`,
  });
}

export interface DuplicateDecisionParams {
  conversationId: string;
  messageId?: string;
  eventId?: string;
  scope: "event" | "message";
}

/** Records a duplicate/replayed bridge event or Webex message ID that had no additional effect (FR-016, SC-002). */
export function recordDuplicateDecision(params: DuplicateDecisionParams): void {
  logEvent({
    operation: "messaging.inboundDuplicate",
    outcome: "duplicate",
    conversationId: params.conversationId,
    messageId: params.messageId,
    eventId: params.eventId,
    scope: params.scope,
  });
}

export interface AppendAcceptedParams {
  conversationId: string;
  taskId: string;
  messageId: string;
  eventId?: string;
}

/** Records a `202`-accepted append (task-message) request. Provisional until the corresponding `task-message:appended`/`task-message:append-failed` event (FR-022). */
export function recordAppendAccepted(params: AppendAcceptedParams): void {
  logEvent({
    operation: "wxcc.appendTaskMessage",
    outcome: "success",
    conversationId: params.conversationId,
    taskId: params.taskId,
    messageId: params.messageId,
    eventId: params.eventId,
  });
}

export interface AppendFailedParams {
  conversationId: string;
  taskId: string;
  messageId: string;
  eventId?: string;
  error: unknown;
}

/** Records an append (task-message) request that could not be accepted (network, HTTP, or schema failure). */
export function recordAppendFailed(params: AppendFailedParams): void {
  logEvent({
    operation: "wxcc.appendTaskMessage",
    outcome: "failure",
    conversationId: params.conversationId,
    taskId: params.taskId,
    messageId: params.messageId,
    eventId: params.eventId,
    error: params.error,
  });
}

export interface NoticeSentParams {
  conversationId: string;
  messageId: string;
  eventId?: string;
}

/** Records delivery of the fixed end-of-chat notice for the first post-closure message (FR-007, SC-006). */
export function recordNoticeSent(params: NoticeSentParams): void {
  logEvent({
    operation: "webex.sendMessage",
    outcome: "success",
    conversationId: params.conversationId,
    messageId: params.messageId,
    eventId: params.eventId,
    reason: "end-of-chat notice",
  });
}

export interface NoticeFailedParams {
  conversationId: string;
  messageId: string;
  eventId?: string;
  error: unknown;
}

/** Records a failure to deliver the fixed end-of-chat notice. */
export function recordNoticeFailed(params: NoticeFailedParams): void {
  logEvent({
    operation: "webex.sendMessage",
    outcome: "failure",
    conversationId: params.conversationId,
    messageId: params.messageId,
    eventId: params.eventId,
    error: params.error,
  });
}
