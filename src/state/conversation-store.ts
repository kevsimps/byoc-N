/**
 * In-memory conversation state store.
 *
 * Single-process `Map<WebexConversationId, ConversationState>` per
 * specs/001-webex-wxcc-messaging/data-model.md. Tracks the current WxCC task, lifecycle
 * status, closure-notice state, and bounded idempotency windows for event/message IDs.
 * State is intentionally volatile: restart recovery and multi-instance coordination are out
 * of scope for this lab (see plan.md Constraints).
 *
 * Lifecycle:
 *   unknown    -> pending     accepted create request awaiting lifecycle acknowledgement
 *   pending    -> open        inbound task:new
 *   pending    -> failed      inbound task:failed
 *   open       -> closed      inbound task:ended or equivalent closed lifecycle event
 *   closed     -> noticeSent  first valid post-closure message sends the fixed notice
 *   noticeSent -> pending     next valid message creates a new task
 */

import { checkAndMarkSeen, hasSeen } from "./idempotency.ts";

export type ConversationStatus = "unknown" | "pending" | "open" | "closed" | "noticeSent" | "failed";

export interface ConversationState {
  conversationId: string;
  taskId?: string;
  status: ConversationStatus;
  closureNoticeSent: boolean;
  processedEventIds: string[];
  processedMessageIds: string[];
  updatedAt: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function createInitialState(conversationId: string): ConversationState {
  return {
    conversationId,
    taskId: undefined,
    status: "unknown",
    closureNoticeSent: false,
    processedEventIds: [],
    processedMessageIds: [],
    updatedAt: nowIso(),
  };
}

export class ConversationStore {
  private readonly conversations = new Map<string, ConversationState>();

  /** Returns the state for `conversationId`, or `undefined` when no state has been recorded yet. */
  get(conversationId: string): ConversationState | undefined {
    return this.conversations.get(conversationId);
  }

  /** Returns the existing state for `conversationId`, creating an `unknown` state if absent. */
  getOrCreate(conversationId: string): ConversationState {
    const existing = this.conversations.get(conversationId);
    if (existing) {
      return existing;
    }
    const created = createInitialState(conversationId);
    this.conversations.set(conversationId, created);
    return created;
  }

  private persist(next: ConversationState): ConversationState {
    const stamped: ConversationState = { ...next, updatedAt: nowIso() };
    this.conversations.set(stamped.conversationId, stamped);
    return stamped;
  }

  /** Marks a create-task request as accepted but not yet lifecycle-confirmed. */
  transitionToPending(conversationId: string): ConversationState {
    const state = this.getOrCreate(conversationId);
    return this.persist({ ...state, status: "pending", closureNoticeSent: false });
  }

  /** Applies an inbound `task:new` acknowledgement, opening the task. */
  transitionToOpen(conversationId: string, taskId: string): ConversationState {
    const state = this.getOrCreate(conversationId);
    return this.persist({ ...state, status: "open", taskId });
  }

  /**
   * Applies an inbound `task:failed` acknowledgement. When the failure carries an existing
   * task identity (e.g. `CONVERSATION_ALREADY_OPEN`), that identity is preserved rather than
   * discarded, per spec.md Edge Cases.
   */
  transitionToFailed(conversationId: string, existingTaskId?: string): ConversationState {
    const state = this.getOrCreate(conversationId);
    return this.persist({
      ...state,
      status: "failed",
      taskId: existingTaskId ?? state.taskId,
    });
  }

  /** Applies an inbound `task:ended` (or equivalent closed lifecycle) event. */
  transitionToClosed(conversationId: string): ConversationState {
    const state = this.getOrCreate(conversationId);
    return this.persist({ ...state, status: "closed", closureNoticeSent: false });
  }

  /** Records that the fixed end-of-chat notice was sent for the first post-closure message. */
  transitionToNoticeSent(conversationId: string): ConversationState {
    const state = this.getOrCreate(conversationId);
    return this.persist({ ...state, status: "noticeSent", closureNoticeSent: true });
  }

  /** True when `eventId` has already been processed for `conversationId`. */
  hasProcessedEvent(conversationId: string, eventId: string): boolean {
    const state = this.getOrCreate(conversationId);
    return hasSeen(state.processedEventIds, eventId);
  }

  /** Records `eventId` as processed, applying the 1,000-ID FIFO eviction window. */
  markEventProcessed(conversationId: string, eventId: string): void {
    const state = this.getOrCreate(conversationId);
    const { ids } = checkAndMarkSeen(state.processedEventIds, eventId);
    this.persist({ ...state, processedEventIds: ids });
  }

  /** True when `messageId` has already mutated task state for `conversationId`. */
  hasProcessedMessage(conversationId: string, messageId: string): boolean {
    const state = this.getOrCreate(conversationId);
    return hasSeen(state.processedMessageIds, messageId);
  }

  /** Records `messageId` as processed, applying the 1,000-ID FIFO eviction window. */
  markMessageProcessed(conversationId: string, messageId: string): void {
    const state = this.getOrCreate(conversationId);
    const { ids } = checkAndMarkSeen(state.processedMessageIds, messageId);
    this.persist({ ...state, processedMessageIds: ids });
  }

  /**
   * Records the task ID returned by an accepted (`201`) create-task response without changing
   * `status`. The task remains provisional until the corresponding lifecycle event confirms or
   * fails it (see `transitionToOpen` / `transitionToFailed`).
   */
  recordProvisionalTaskId(conversationId: string, taskId: string): ConversationState {
    const state = this.getOrCreate(conversationId);
    return this.persist({ ...state, taskId });
  }

  /** Number of tracked conversations. Exposed for diagnostics/tests only. */
  size(): number {
    return this.conversations.size;
  }

  /** All tracked conversation IDs. Used to resolve a WxCC `taskId` back to its owning conversation. */
  conversationIds(): string[] {
    return [...this.conversations.keys()];
  }
}
