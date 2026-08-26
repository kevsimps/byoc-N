/**
 * Structured JSON logging.
 *
 * Every record uses the canonical keys required by FR-017/FR-018:
 * `timestamp`, `operation`, `outcome`, plus `conversationId`, `messageId`, `taskId`, `eventId`,
 * and a redacted `error` when applicable. Secrets (tokens, credentials, refresh tokens) are
 * redacted recursively so they can never reach stdout, error output, or any log sink (FR-015).
 */

const SECRET_KEY_PATTERN = /token|secret|password|authorization|credential|refresh/i;
const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const REDACTED = "[REDACTED]";

export type LogOutcome =
  | "success"
  | "failure"
  | "rejected"
  | "duplicate"
  | "skipped"
  | "ignored"
  | "pending";

export interface LogEntry {
  operation: string;
  outcome: LogOutcome | string;
  conversationId?: string;
  messageId?: string;
  taskId?: string;
  eventId?: string;
  error?: unknown;
  [key: string]: unknown;
}

function redactString(text: string): string {
  return text.replace(BEARER_PATTERN, `Bearer ${REDACTED}`);
}

/** Recursively redacts secret-looking keys and Bearer tokens embedded in strings. */
export function redactValue(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === "string") {
    return redactString(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }
  if (value !== null && typeof value === "object") {
    const objectValue = value as Record<string, unknown>;
    if (seen.has(objectValue)) {
      return "[CIRCULAR]";
    }
    seen.add(objectValue);

    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(objectValue)) {
      result[key] = SECRET_KEY_PATTERN.test(key) ? REDACTED : redactValue(val, seen);
    }
    return result;
  }
  return value;
}

/** Produces a redaction-safe representation of an error for structured log `error` fields. */
export function redactError(error: unknown): unknown {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: redactString(error.message),
    };
  }
  return redactValue(error);
}

function pruneUndefined(record: Record<string, unknown>): Record<string, unknown> {
  const pruned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) {
      pruned[key] = value;
    }
  }
  return pruned;
}

/** Emits one structured JSON log line to stdout using the canonical field set. */
export function logEvent(entry: LogEntry): void {
  const { error, ...rest } = entry;
  const record: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    ...(redactValue(pruneUndefined(rest)) as Record<string, unknown>),
  };
  if (error !== undefined) {
    record.error = redactError(error);
  }
  process.stdout.write(`${JSON.stringify(record)}\n`);
}
