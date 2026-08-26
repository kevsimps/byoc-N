/**
 * Bounded FIFO idempotency tracking.
 *
 * FR-016 requires stable event/message deduplication using the latest 1,000 event IDs and
 * latest 1,000 message IDs per conversation, evicted first-in-first-out. This module is a
 * pure, side-effect-free helper: callers (see `../state/conversation-store.ts`) own the actual
 * per-conversation arrays and persist the returned updated list.
 */

export const MAX_TRACKED_IDS_PER_CONVERSATION = 1000;

export interface SeenCheckResult {
  /** True when `id` was already present in `ids` before this call. */
  alreadySeen: boolean;
  /** The updated FIFO-bounded list, unchanged when `alreadySeen` is true. */
  ids: string[];
}

/**
 * Checks whether `id` is already tracked in `ids`. When it is not, appends it and evicts the
 * oldest entries beyond {@link MAX_TRACKED_IDS_PER_CONVERSATION} using FIFO order.
 */
export function checkAndMarkSeen(ids: readonly string[], id: string): SeenCheckResult {
  if (ids.includes(id)) {
    return { alreadySeen: true, ids: [...ids] };
  }

  const updated = [...ids, id];
  while (updated.length > MAX_TRACKED_IDS_PER_CONVERSATION) {
    updated.shift();
  }
  return { alreadySeen: false, ids: updated };
}

/** True when `id` is already tracked in `ids`, without mutating anything. */
export function hasSeen(ids: readonly string[], id: string): boolean {
  return ids.includes(id);
}
